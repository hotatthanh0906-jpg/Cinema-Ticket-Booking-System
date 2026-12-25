import crypto from 'node:crypto';
import express from 'express';
import pino from 'pino';
import pinoHttp from 'pino-http';
import swaggerUi from 'swagger-ui-express';
import { checkDbHealth, db as defaultDb } from './db.js';
import { loadJwtConfig } from './config/jwt-config.js';
import { openApiDocument } from './docs/openapi.js';
import { createAuthenticate } from './middlewares/authenticate.js';
import { createMovieShareRouter } from './modules/catalog/movie-share.routes.js';
import { errorHandler } from './middlewares/error-handler.js';
import { createCheckInController } from './modules/operations/check-in.controller.js';
import { createCheckInRepository } from './modules/operations/check-in.repository.js';
import { createOperationsRoutes } from './modules/operations/check-in.routes.js';
import { createCheckInService } from './modules/operations/check-in.service.js';
import { createPaymentWebhookController } from './modules/webhooks/payment.controller.js';
import { createWebhookRepository } from './modules/webhooks/payment.repository.js';
import { createWebhookRoutes } from './modules/webhooks/payment.routes.js';

function resolveDefaultWebBaseUrl() {
  const configured = process.env.WEB_BASE_URL?.trim();
  if (configured) return configured;
  return process.env.NODE_ENV === 'production' ? undefined : 'http://localhost:8080';
}

function createDefaultAuthenticate(db) {
  const jwtConfig = loadJwtConfig();
  return createAuthenticate({
    jwtConfig,
    repository: {
      findUserForAuth(id) {
        return db('users')
          .select('id', 'role', 'cinema_id', 'status', 'locked_until', 'email_verified_at')
          .where({ id })
          .first();
      },
    },
  });
}

export function createApp({
  db = defaultDb,
  webBaseUrl = resolveDefaultWebBaseUrl(),
  logger = pino({ level: process.env.LOG_LEVEL || 'info' }),
  dbCheck = checkDbHealth,
  trustProxy = Number.parseInt(
    process.env.TRUST_PROXY ?? (process.env.NODE_ENV === 'production' ? '2' : '0'),
    10,
  ),
  webhookRepository,
  bookingService,
  webhookSecret,
  authenticate,
  checkInService,
} = {}) {
  const app = express();
  app.set('trust proxy', Number.isNaN(trustProxy) ? 0 : trustProxy);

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
      redact: {
        paths: ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-api-key"]'],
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
          service: 'api',
          database: 'up',
        },
      });
    } catch (err) {
      req.log?.error({ err }, 'Health check database failure');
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

  app.get('/openapi.json', (_req, res) => {
    res.status(200).json(openApiDocument);
  });

  app.use('/docs', swaggerUi.serve, swaggerUi.setup(openApiDocument));

  app.use('/share/movies', createMovieShareRouter({ db, webBaseUrl }));

  const resolvedWebhookRepository = webhookRepository || createWebhookRepository();
  const paymentWebhookController = createPaymentWebhookController({
    webhookRepository: resolvedWebhookRepository,
    bookingService,
    getSecret: () => webhookSecret ?? process.env.WEBHOOK_HMAC_SECRET ?? '',
  });
  app.use('/internal/webhooks', createWebhookRoutes(paymentWebhookController));

  const apiRouter = express.Router();
  apiRouter.use(express.json({ limit: '100kb' }));

  const resolvedAuthenticate =
    authenticate || (process.env.JWT_SECRET ? createDefaultAuthenticate(db) : null);

  if (resolvedAuthenticate) {
    const resolvedCheckInService =
      checkInService || createCheckInService({ repository: createCheckInRepository(db) });
    const checkInController = createCheckInController(resolvedCheckInService);
    apiRouter.use(
      createOperationsRoutes({
        authenticate: resolvedAuthenticate,
        checkInController,
      }),
    );
  }

  app.use('/api/v1', apiRouter);

  app.use(errorHandler);

  return app;
}
