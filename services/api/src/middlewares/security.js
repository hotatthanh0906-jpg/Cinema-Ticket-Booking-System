import express, { Router } from 'express';
import cors from 'cors';
import helmet from 'helmet';
import { createGlobalRateLimit } from './rate-limit.js';

export function createSecurityHeaders() {
  return helmet();
}

export function createDocsCsp({ production = process.env.NODE_ENV === 'production' } = {}) {
  // Swagger uses same-origin scripts, inline styles and data images, supported by
  // Helmet's defaults. Only local HTTP docs need the HTTPS upgrade disabled.
  return helmet.contentSecurityPolicy({
    directives: { upgradeInsecureRequests: production ? [] : null },
  });
}

export function createApiSecurity({ allowedOrigins }) {
  const origins = new Set(allowedOrigins);
  const router = Router();
  router.use(
    cors({
      origin(origin, callback) {
        callback(null, origin === undefined || origins.has(origin));
      },
      credentials: true,
      methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Authorization', 'Content-Type', 'X-Guest-Token', 'X-Request-Id'],
      exposedHeaders: ['X-Request-Id', 'Retry-After', 'RateLimit', 'RateLimit-Policy'],
    }),
  );
  router.use(createGlobalRateLimit());
  router.use(express.json({ limit: '100kb' }));
  return router;
}
