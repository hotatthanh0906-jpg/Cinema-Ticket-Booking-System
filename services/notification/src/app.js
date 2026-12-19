import crypto from 'node:crypto';
import express from 'express';
import pino from 'pino';
import pinoHttp from 'pino-http';

export function createApp({ logger = pino({ level: process.env.LOG_LEVEL || 'info' }) } = {}) {
  const app = express();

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

  app.get('/health', (_req, res) => {
    res.status(200).json({
      data: {
        status: 'ok',
        service: 'notification',
      },
    });
  });

  return app;
}
