import crypto from 'node:crypto';
import express from 'express';
import helmet from 'helmet';
import pino from 'pino';
import pinoHttp from 'pino-http';
import { checkDbHealth } from './db.js';
import { errorHandler } from './middlewares/error-handler.js';
import { createServiceAuthMiddleware } from './middlewares/service-auth.js';
import { createPaymentController } from './modules/payments/controller.js';
import { createPaymentRepository } from './modules/payments/repository.js';
import { createPaymentRoutes } from './modules/payments/routes.js';
import { createPaymentService } from './modules/payments/service.js';
import { createWebhookDispatcher } from './modules/webhooks/webhook-dispatcher.js';
import { AppError } from './utils/app-error.js';

export function createApp({
  logger = pino({ level: process.env.LOG_LEVEL || 'info' }),
  dbCheck = checkDbHealth,
  paymentService,
  webhookDispatcher,
  requireServiceAuth = true,
  serviceAuthConfig,
} = {}) {
  const app = express();

  app.use(helmet());
  app.use(express.json({ limit: '100kb' }));

  app.use((req, res, next) => {
    const incomingId = req.header('X-Request-Id');
    const requestId = incomingId && incomingId.trim() ? incomingId.trim() : crypto.randomUUID();
    req.id = requestId;
    res.setHeader('X-Request-Id', requestId);
    next();
  });

  app.use(
    pinoHttp({
      logger,
      genReqId: (req) => req.id,
      customAttributeKeys: {
        reqId: 'requestId',
      },
      redact: {
        paths: [
          'req.headers.authorization',
          'req.headers.cookie',
          'req.headers["x-api-key"]',
          'req.headers["x-webhook-signature"]',
        ],
        censor: '[REDACTED]',
      },
    }),
  );

  app.get('/health', async (req, res) => {
    try {
      await dbCheck();
      res.status(200).json({
        data: {
          status: 'ok',
          service: 'payment',
          database: 'up',
        },
      });
    } catch (err) {
      req.log?.error({ err }, 'Payment health check database failure');
      res.status(503).json({
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Dịch vụ tạm thời không khả dụng',
          details: [],
          requestId: req.id,
        },
      });
    }
  });

  const resolvedDispatcher =
    webhookDispatcher ||
    createWebhookDispatcher({
      logger,
      secret: process.env.WEBHOOK_HMAC_SECRET || '',
      coreWebhookUrl:
        process.env.CORE_WEBHOOK_URL || 'http://localhost:3001/internal/webhooks/payment',
    });

  const resolvedPaymentService =
    paymentService ||
    createPaymentService({
      repository: createPaymentRepository(),
      onOutboxCreated: (event) => {
        if (!process.env.WEBHOOK_HMAC_SECRET) {
          return;
        }
        void resolvedDispatcher.deliverEvent(event).catch((err) => {
          logger?.error(
            { err: err?.message, eventId: event.eventId },
            'Async webhook dispatch error',
          );
        });
      },
    });
  const paymentController = createPaymentController(resolvedPaymentService);

  const authGuard = requireServiceAuth
    ? createServiceAuthMiddleware(serviceAuthConfig)
    : () => (_req, _res, next) => next();

  if (requireServiceAuth && !serviceAuthConfig) {
    const missing = [];
    if (!process.env.PAYMENT_API_KEY) missing.push('PAYMENT_API_KEY');
    if (!process.env.SERVICE_TOKEN_PUBLIC_KEY) missing.push('SERVICE_TOKEN_PUBLIC_KEY');
    if (missing.length > 0) {
      logger.warn(
        { missing },
        'Payment service auth env not configured; /v1/payments/* will reject',
      );
    }
  }

  app.use(
    '/v1/payments',
    createPaymentRoutes(paymentController, { requireServiceAuth: authGuard }),
  );

  app.use((_req, _res, next) => {
    next(new AppError('NOT_FOUND', 404, 'Không tìm thấy tài nguyên'));
  });

  app.use(errorHandler);

  return app;
}
