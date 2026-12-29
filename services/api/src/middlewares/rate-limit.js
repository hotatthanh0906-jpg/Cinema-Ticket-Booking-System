import { rateLimit } from 'express-rate-limit';
import { AppError } from '../utils/app-error.js';

export function createRateLimit({ windowMs, limit }) {
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
    // Each factory call owns its store; never share counters between applications.
    handler(_req, res, next) {
      res.set('Cache-Control', 'no-store');
      next(new AppError('RATE_LIMITED', 429, 'Quá nhiều yêu cầu. Vui lòng thử lại sau.'));
    },
  });
}

export function createLoginRateLimit() {
  return createRateLimit({ windowMs: 15 * 60 * 1000, limit: 10 });
}

export function createForgotPasswordRateLimit() {
  return createRateLimit({ windowMs: 15 * 60 * 1000, limit: 5 });
}

export function createGlobalRateLimit() {
  return createRateLimit({ windowMs: 60 * 1000, limit: 300 });
}
