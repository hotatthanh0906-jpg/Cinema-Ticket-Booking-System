import { Router } from 'express';
import { rateLimit, ipKeyGenerator } from 'express-rate-limit';
import { allowGuestOrCustomer, authorize } from '../../middlewares/authorize.js';
import { scopeToCinema } from '../../middlewares/scope-to-cinema.js';
import { validate } from '../../middlewares/validate.js';
import { AppError } from '../../utils/app-error.js';
import { defaultResolveActor } from './seat-status.routes.js';
import {
  cancelBookingParamsSchema,
  createBookingSchema,
  createPaymentSchema,
  getBookingSchema,
  guestCancelSchema,
  guestLookupSchema,
  listAdminBookingsQuerySchema,
  listMyBookingsQuerySchema,
  simulatePaymentSchema,
  staffCancelBookingSchema,
} from './booking.schema.js';

export const DEFAULT_BOOKING_RATE_LIMITS = Object.freeze({
  windowMs: 60_000,
  actorMax: 10,
  ipMax: 30,
});

export const DEFAULT_GUEST_LOOKUP_RATE_LIMIT = Object.freeze({
  windowMs: 60_000,
  limit: 5,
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
    res.set('Cache-Control', 'no-store');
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

function buildGuestLookupRateLimiter(options = {}) {
  const windowMs = options.windowMs ?? DEFAULT_GUEST_LOOKUP_RATE_LIMIT.windowMs;
  const limit = options.limit ?? DEFAULT_GUEST_LOOKUP_RATE_LIMIT.limit;
  return rateLimit({
    windowMs,
    limit,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => `ip:${ipKeyGenerator(req.ip)}`,
    handler: createRateLimitHandler(
      windowMs,
      'Bạn tra cứu hoặc hủy vé quá nhanh. Vui lòng thử lại sau 1 phút.',
    ),
  });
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
 * Tạo router cho các endpoint đặt chỗ, thanh toán, tra cứu & hủy vé (tiền tố `/api/v1` do app gắn):
 * - `POST /bookings`
 * - `GET /bookings`
 * - `GET /bookings/:id`
 * - `POST /bookings/:id/cancel`
 * - `POST /bookings/:id/payments`
 * - `POST /bookings/:id/payments/:paymentId/simulate`
 * - `POST /guest/bookings/lookup`
 * - `POST /guest/bookings/cancel`
 * - `GET /me/bookings`
 * - `GET /me/bookings/:id`
 * - `POST /me/bookings/:id/cancel`
 */
export function createBookingRouter({
  bookingService,
  resolveActor = defaultResolveActor,
  optionalAuthenticate = passthroughMiddleware,
  authenticate = (_req, _res, next) =>
    next(new AppError('INTERNAL_ERROR', 500, 'Chưa cấu hình xác thực cho đặt chỗ.')),
  rateLimit: rateLimitOptions = {},
  lookupRateLimit: lookupRateLimitOptions = {},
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
  const guestLookupLimiter = buildGuestLookupRateLimiter(lookupRateLimitOptions);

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

  router.post(
    '/guest/bookings/lookup',
    guestLookupLimiter,
    validate(guestLookupSchema),
    async (_req, res) => {
      const { code, email } = res.locals.validated.body;
      const booking = await bookingService.lookupGuestBooking({ code, email });

      res.set('Cache-Control', 'no-store');
      res.status(200).json({ data: booking });
    },
  );

  router.post(
    '/guest/bookings/cancel',
    guestLookupLimiter,
    validate(guestCancelSchema),
    async (req, res) => {
      const { code, email } = res.locals.validated.body;
      const booking = await bookingService.cancelBooking({
        code,
        email,
        requestId: req.id,
      });

      res.set('Cache-Control', 'no-store');
      res.status(200).json({ data: booking });
    },
  );

  router.get(
    '/me/bookings',
    authenticate,
    authorize('customer'),
    validate(listMyBookingsQuerySchema),
    async (req, res) => {
      const { page, pageSize, sort } = res.locals.validated.query;
      const result = await bookingService.listMyBookings({
        userId: req.user.id,
        page,
        pageSize,
        sort,
      });

      res.set('Cache-Control', 'no-store');
      res.status(200).json(result);
    },
  );

  router.get(
    '/me/bookings/:id',
    authenticate,
    authorize('customer'),
    validate(getBookingSchema),
    async (req, res) => {
      const { id } = res.locals.validated.params;
      const booking = await bookingService.getMyBookingById({
        bookingId: id,
        userId: req.user.id,
      });

      res.set('Cache-Control', 'no-store');
      res.status(200).json({ data: booking });
    },
  );

  router.post(
    '/me/bookings/:id/cancel',
    authenticate,
    authorize('customer'),
    validate(cancelBookingParamsSchema),
    async (req, res) => {
      const { id } = res.locals.validated.params;
      const booking = await bookingService.cancelBooking({
        bookingId: id,
        actor: {
          type: 'user',
          userId: req.user.id,
          role: req.user.role,
          cinemaId: req.user.cinemaId ?? null,
        },
        requestId: req.id,
      });

      res.set('Cache-Control', 'no-store');
      res.status(200).json({ data: booking });
    },
  );

  router.get(
    '/bookings',
    authenticate,
    authorize('manager', 'admin'),
    scopeToCinema,
    validate(listAdminBookingsQuerySchema),
    async (req, res) => {
      const filters = res.locals.validated.query;
      const result = await bookingService.listAdminBookings({
        actor: {
          type: 'user',
          userId: req.user.id,
          role: req.user.role,
          cinemaId: req.user.cinemaId ?? null,
        },
        cinemaScope: req.cinemaScope,
        filters,
      });

      res.set('Cache-Control', 'no-store');
      res.status(200).json(result);
    },
  );

  router.post(
    '/bookings/:id/cancel',
    authenticate,
    authorize('manager', 'admin'),
    scopeToCinema,
    validate(staffCancelBookingSchema),
    async (req, res) => {
      const { id } = res.locals.validated.params;
      const expectedStatus = res.locals.validated.body?.expectedStatus ?? null;
      const booking = await bookingService.cancelBooking({
        bookingId: id,
        actor: {
          type: 'user',
          userId: req.user.id,
          role: req.user.role,
          cinemaId: req.user.cinemaId ?? null,
        },
        cinemaScope: req.cinemaScope,
        expectedStatus,
        requestId: req.id,
      });

      res.set('Cache-Control', 'no-store');
      res.status(200).json({ data: booking });
    },
  );

  return router;
}
