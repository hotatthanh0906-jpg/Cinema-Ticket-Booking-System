import crypto from 'node:crypto';
import express from 'express';
import helmet from 'helmet';
import pino from 'pino';
import pinoHttp from 'pino-http';
import { errorHandler } from './middlewares/error-handler.js';
import { createServiceAuthMiddleware } from './middlewares/service-auth.js';
import { createNotificationController } from './modules/notifications/controller.js';
import { createNotificationRoutes } from './modules/notifications/routes.js';
import { createNotificationService } from './modules/notifications/service.js';
import { AppError } from './utils/app-error.js';

export function createApp({
  logger = pino({ level: process.env.LOG_LEVEL || 'info' }),
  requireServiceAuth = true,
  serviceAuthConfig,
  notificationService,
  v1Router,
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
        paths: ['req.headers.authorization', 'req.headers.cookie', 'req.headers["x-api-key"]'],
        censor: '[REDACTED]',
      },
    }),
  );

  app.get('/health', (_req, res) => {
    res.status(200).json({
      data: {
        status: 'ok',
        service: 'notification',
      },
    });
  });

  const authGuard = requireServiceAuth
    ? createServiceAuthMiddleware(serviceAuthConfig)
    : () => (_req, _res, next) => next();

  const resolvedNotificationService = notificationService || createNotificationService({ logger });
  const resolvedV1Router =
    v1Router || createNotificationRoutes(createNotificationController(resolvedNotificationService));

  app.use('/v1', authGuard(v1Router ? undefined : 'notifications:send'), resolvedV1Router);

  app.use((_req, _res, next) => {
    next(new AppError('NOT_FOUND', 404, 'Không tìm thấy tài nguyên'));
  });

  app.use(errorHandler);

  return app;
}
