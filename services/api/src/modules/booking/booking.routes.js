import { Router } from 'express';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { allowGuestOrCustomer } from '../../middlewares/authorize.js';
import { validate } from '../../middlewares/validate.js';
import { AppError } from '../../utils/app-error.js';
import { defaultResolveActor } from './seat-status.routes.js';
import {
  createBookingSchema,
  createPaymentSchema,
  getBookingSchema,
  simulatePaymentSchema,
} from './booking.schema.js';

export const DEFAULT_BOOKING_RATE_LIMITS = Object.freeze({
  windowMs: 60_000,
  actorMax: 10,
  ipMax: 30,
});

const passthroughMiddleware = (_req, _res, next) => next();

function resolveBookingActor(req, resolveActor) {
  if (typeof req?.user?.id === 'string' && req.user.id.length > 0) {
    return {
      type: 'user',
      userId: req.user.id,
      role: req.user.role,
      cinemaId: req.user.cinemaId ?? null,
    };
  }
  return resolveActor(req);
}

function createRateLimitHandler(windowMs, message) {
  const retryAfterSeconds = String(Math.max(1, Math.ceil(windowMs / 1000)));
  return (req, res) => {
    res.set('Retry-After', retryAfterSeconds);
    res.status(429).json({
      error: {
        code: 'RATE_LIMITED',
        message,
        details: [],
        requestId: req.id,
      },
    });
  };
}

function buildRateLimiters(resolveActor, options = {}, message) {
  const windowMs = options.windowMs ?? DEFAULT_BOOKING_RATE_LIMITS.windowMs;
  const actorMax = options.actorMax ?? DEFAULT_BOOKING_RATE_LIMITS.actorMax;
  const ipMax = options.ipMax ?? DEFAULT_BOOKING_RATE_LIMITS.ipMax;
  const handler = createRateLimitHandler(windowMs, message);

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
      const actor = resolveBookingActor(req, resolveActor);
      if (actor?.type === 'user') return `user:${actor.userId}`;
      if (actor?.type === 'guest') return `guest:${actor.guestTokenHash}`;
      return `ip:${ipKeyGenerator(req.ip)}`;
    },
    handler,
  });

  return [ipLimiter, actorLimiter];
}

/**
 * Tạo router cho các endpoint đặt chỗ & thanh toán (tiền tố `/api/v1` do app gắn):
 * - `POST /bookings`
 * - `GET /bookings/:id`
 * - `POST /bookings/:id/payments`
 * - `POST /bookings/:id/payments/:paymentId/simulate`
 */
export function createBookingRouter({
  bookingService,
  resolveActor = defaultResolveActor,
  optionalAuthenticate = passthroughMiddleware,
  rateLimit: rateLimitOptions = {},
}) {
  const router = Router();
  const createBookingRateLimiters = buildRateLimiters(
    resolveActor,
    rateLimitOptions.createBooking ?? rateLimitOptions,
    'Bạn thao tác đặt vé quá nhanh. Vui lòng thử lại sau.',
  );
  const createPaymentRateLimiters = buildRateLimiters(
    resolveActor,
    rateLimitOptions.createPayment ?? rateLimitOptions,
    'Bạn thao tác thanh toán quá nhanh. Vui lòng thử lại sau.',
  );

  router.post(
    '/bookings',
    optionalAuthenticate,
    allowGuestOrCustomer,
    ...createBookingRateLimiters,
    validate(createBookingSchema),
    async (req, res) => {
      const { holdId, contact, combos } = res.locals.validated.body;
      const actor = resolveBookingActor(req, resolveActor);

      const { booking, created } = await bookingService.createBooking({
        holdId,
        contact,
        combos,
        actor,
      });

      res.set('Cache-Control', 'no-store');
      if (created) {
        res.set('Location', `/api/v1/bookings/${booking.id}`);
        res.status(201).json({ data: booking });
      } else {
        res.status(200).json({ data: booking });
      }
    },
  );

  router.get(
    '/bookings/:id',
    optionalAuthenticate,
    validate(getBookingSchema),
    async (req, res) => {
      const { id } = res.locals.validated.params;
      const actor = resolveBookingActor(req, resolveActor);

      if (actor?.type === 'user' && actor.role === 'staff') {
        throw new AppError('FORBIDDEN', 403, 'Bạn không có quyền xem thông tin đặt chỗ này.');
      }

      const cinemaScope =
        actor?.type === 'user' && actor.role === 'manager' ? actor.cinemaId : null;
      const booking = await bookingService.getBookingById({ bookingId: id, actor, cinemaScope });

      res.set('Cache-Control', 'no-store');
      res.status(200).json({ data: booking });
    },
  );

  router.post(
    '/bookings/:id/payments',
    optionalAuthenticate,
    allowGuestOrCustomer,
    ...createPaymentRateLimiters,
    validate(createPaymentSchema),
    async (req, res) => {
      const { id } = res.locals.validated.params;
      const actor = resolveBookingActor(req, resolveActor);

      const { payment, created } = await bookingService.createPayment({
        bookingId: id,
        actor,
        requestId: req.id,
      });

      res.set('Cache-Control', 'no-store');
      res.status(created ? 201 : 200).json({ data: payment });
    },
  );

  router.post(
    '/bookings/:id/payments/:paymentId/simulate',
    optionalAuthenticate,
    allowGuestOrCustomer,
    validate(simulatePaymentSchema),
    async (req, res) => {
      const { id, paymentId } = res.locals.validated.params;
      const { outcome } = res.locals.validated.body;
      const actor = resolveBookingActor(req, resolveActor);

      const data = await bookingService.simulatePayment({
        bookingId: id,
        paymentId,
        outcome,
        actor,
        requestId: req.id,
      });

      res.set('Cache-Control', 'no-store');
      res.status(202).json({ data });
    },
  );

  return router;
}
