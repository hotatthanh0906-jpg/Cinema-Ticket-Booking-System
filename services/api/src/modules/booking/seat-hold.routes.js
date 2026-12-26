import { Router } from 'express';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { validate } from '../../middlewares/validate.js';
import { AppError } from '../../utils/app-error.js';
import { defaultResolveActor } from './seat-status.routes.js';
import { createHoldRequestSchema, releaseHoldParamsSchema } from './seat-hold.schema.js';

export const DEFAULT_HOLD_RATE_LIMITS = Object.freeze({
  windowMs: 60_000,
  actorMax: 10,
  ipMax: 30,
});

function createRateLimitHandler(windowMs) {
  const retryAfterSeconds = String(Math.max(1, Math.ceil(windowMs / 1000)));
  return (req, res) => {
    res.set('Retry-After', retryAfterSeconds);
    res.status(429).json({
      error: {
        code: 'RATE_LIMITED',
        message: 'Bạn thao tác giữ ghế quá nhanh. Vui lòng thử lại sau.',
        details: [],
        requestId: req.id,
      },
    });
  };
}

function buildHoldRateLimiters(resolveActor, options = {}) {
  const windowMs = options.windowMs ?? DEFAULT_HOLD_RATE_LIMITS.windowMs;
  const actorMax = options.actorMax ?? DEFAULT_HOLD_RATE_LIMITS.actorMax;
  const ipMax = options.ipMax ?? DEFAULT_HOLD_RATE_LIMITS.ipMax;
  const handler = createRateLimitHandler(windowMs);

  const ipLimiter = rateLimit({
    windowMs,
    limit: ipMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    handler,
  });

  const actorLimiter = rateLimit({
    windowMs,
    limit: actorMax,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => {
      const actor = resolveActor(req);
      if (actor?.type === 'user') return `user:${actor.userId}`;
      if (actor?.type === 'guest') return `guest:${actor.guestTokenHash}`;
      return `ip:${ipKeyGenerator(req.ip)}`;
    },
    handler,
  });

  return [ipLimiter, actorLimiter];
}

const passthroughMiddleware = (_req, _res, next) => next();

/**
 * Tạo router cho các endpoint giữ/nhả ghế (tiền tố `/api/v1` do app gắn):
 * - `POST /showtimes/:showtimeId/holds`
 * - `DELETE /holds/:holdId`
 */
export function createSeatHoldRouter({
  seatHoldService,
  resolveActor = defaultResolveActor,
  optionalAuthenticate = passthroughMiddleware,
  rateLimit: rateLimitOptions,
}) {
  const router = Router();
  const holdRateLimiters = buildHoldRateLimiters(resolveActor, rateLimitOptions);

  router.post(
    '/showtimes/:showtimeId/holds',
    optionalAuthenticate,
    ...holdRateLimiters,
    validate(createHoldRequestSchema),
    async (req, res) => {
      const { showtimeId } = res.locals.validated.params;
      const { seatIds } = res.locals.validated.body;
      const actor = resolveActor(req);

      const data = await seatHoldService.createHold({ showtimeId, seatIds, actor });

      res.set('Cache-Control', 'no-store');
      res.status(201).json({ data });
    },
  );

  router.delete(
    '/holds/:holdId',
    optionalAuthenticate,
    validate(releaseHoldParamsSchema),
    async (req, res) => {
      const { holdId } = res.locals.validated.params;
      const actor = resolveActor(req);

      if (!actor) {
        throw new AppError(
          'UNAUTHENTICATED',
          401,
          'Bạn cần đăng nhập hoặc cung cấp X-Guest-Token để nhả ghế.',
        );
      }

      await seatHoldService.releaseHold({ holdId, actor });
      res.status(204).end();
    },
  );

  return router;
}
