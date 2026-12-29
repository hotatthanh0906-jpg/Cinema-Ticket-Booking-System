import { loadJwtConfig } from '../config/jwt-config.js';
import { loadSecurityConfig } from '../config/security-config.js';
import { db as defaultDb } from '../db.js';
import { createAuthenticate } from '../middlewares/authenticate.js';
import { authorize } from '../middlewares/authorize.js';
import { scopeToCinema } from '../middlewares/scope-to-cinema.js';
import { createApiSecurity } from '../middlewares/security.js';
import { validate } from '../middlewares/validate.js';
import { createAuthRouter } from '../modules/auth/auth.routes.js';
import { createUsersRouter } from '../modules/users/users.routes.js';
import { createAuthorizationRepository } from '../modules/auth/authorization.repository.js';
import { createBookingRouter } from '../modules/booking/booking.routes.js';
import { createSeatHoldRouter } from '../modules/booking/seat-hold.routes.js';
import { createSeatStatusRouter } from '../modules/booking/seat-status.routes.js';
import { createCatalogRouter } from '../modules/catalog/routes.js';
import { createCheckInController } from '../modules/operations/check-in.controller.js';
import { createCheckInRepository } from '../modules/operations/check-in.repository.js';
import { createOperationsRoutes } from '../modules/operations/check-in.routes.js';
import { createCheckInService } from '../modules/operations/check-in.service.js';
import { createReportsController } from '../modules/operations/reports.controller.js';
import { createReportsRepository } from '../modules/operations/reports.repository.js';
import { createReportsRouter } from '../modules/operations/reports.routes.js';
import { createReportsService } from '../modules/operations/reports.service.js';
import { createPaymentWebhookController } from '../modules/webhooks/payment.controller.js';
import { createWebhookRepository } from '../modules/webhooks/payment.repository.js';
import { createWebhookRoutes } from '../modules/webhooks/payment.routes.js';
import { AppError } from '../utils/app-error.js';

function createLazyAuthenticate(db) {
  const repository = createAuthorizationRepository(db);
  let authenticate;

  return function lazyAuthenticate(req, res, next) {
    req.user = undefined;
    req.cinemaScope = undefined;

    try {
      authenticate ??= createAuthenticate({
        jwtConfig: loadJwtConfig(),
        repository,
      });
    } catch (error) {
      return next(error);
    }

    return authenticate(req, res, next);
  };
}

/**
 * Gắn toàn bộ router của Core API và handler 404 chuẩn REST.
 *
 * Trạng thái mount các module:
 * - `/internal/webhooks`: luôn mount (mặc định dùng repository thật nếu không truyền).
 * - `/api/v1/auth`: mount khi có `authRouter`, `auth`, hoặc cặp `{ authService, setRefreshCookie }`.
 * - `/api/v1/showtimes/:id/seats`: mount khi có `seatStatusRouter` hoặc `seatStatusService`.
 * - `/api/v1/showtimes/:showtimeId/holds`, `/api/v1/holds/:holdId`: mount khi có
 *   `seatHoldRouter` hoặc `seatHoldService`.
 * - `/api/v1` (Catalog): luôn mount mặc định qua `createCatalogRouter` (cho phép ghi đè
 *   `catalogRouter` hoặc `authenticate`).
 * - Router ghế mặc định dùng X-Guest-Token khi không có danh tính người dùng.
 */
export function mountRoutes(app, deps = {}) {
  const db = deps.db ?? defaultDb;
  const webhookRouter =
    deps.webhookRouter ??
    createWebhookRoutes(
      createPaymentWebhookController({
        webhookRepository: deps.webhookRepository || createWebhookRepository(),
        bookingService: deps.bookingService,
        getSecret: () => deps.webhookSecret ?? process.env.WEBHOOK_HMAC_SECRET ?? '',
      }),
    );
  app.use('/internal/webhooks', webhookRouter);

  // Apply CORS, rate limits and JSON parsing before every public API route;
  // webhook routes above retain their raw request bodies.
  const allowedOrigins = deps.allowedOrigins ?? loadSecurityConfig().allowedOrigins;
  const apiRouter = createApiSecurity({ allowedOrigins });

  if (deps.authRouter) {
    apiRouter.use('/auth', deps.authRouter);
  } else if (deps.auth) {
    apiRouter.use('/auth', createAuthRouter({ ...deps.auth, allowedOrigins }));
  } else if (deps.authService && deps.setRefreshCookie) {
    apiRouter.use(
      '/auth',
      createAuthRouter({
        authService: deps.authService,
        setRefreshCookie: deps.setRefreshCookie,
        clearRefreshCookie: deps.clearRefreshCookie,
        refreshService: deps.refreshService,
        allowedOrigins,
        passwordService: deps.passwordService,
        authenticate: deps.authenticate,
      }),
    );
  }

  const resolvedAuthenticate =
    deps.authenticate === undefined ? createLazyAuthenticate(db) : deps.authenticate;

  if (deps.usersRouter) {
    apiRouter.use('/users', deps.usersRouter);
  } else if (deps.usersService) {
    apiRouter.use(
      '/users',
      createUsersRouter({
        service: deps.usersService,
        authenticate: deps.authenticate ?? deps.auth?.authenticate ?? resolvedAuthenticate,
      }),
    );
  }

  if (deps.seatStatusRouter) {
    apiRouter.use(deps.seatStatusRouter);
  } else if (deps.seatStatusService) {
    apiRouter.use(
      createSeatStatusRouter({
        seatStatusService: deps.seatStatusService,
        resolveActor: deps.resolveActor,
        optionalAuthenticate: deps.optionalAuthenticate,
      }),
    );
  }

  if (deps.seatHoldRouter) {
    apiRouter.use(deps.seatHoldRouter);
  } else if (deps.seatHoldService) {
    apiRouter.use(
      createSeatHoldRouter({
        seatHoldService: deps.seatHoldService,
        resolveActor: deps.resolveActor,
        optionalAuthenticate: deps.optionalAuthenticate,
        rateLimit: deps.holdRateLimit,
      }),
    );
  }

  if (deps.bookingRouter) {
    apiRouter.use(deps.bookingRouter);
  } else if (deps.bookingService) {
    apiRouter.use(
      createBookingRouter({
        bookingService: deps.bookingService,
        resolveActor: deps.resolveActor,
        optionalAuthenticate: deps.optionalAuthenticate,
        authenticate: resolvedAuthenticate,
        rateLimit: deps.bookingRateLimit,
        lookupRateLimit: deps.lookupRateLimit,
      }),
    );
  }

  if (deps.operationsRouter) {
    apiRouter.use(deps.operationsRouter);
  } else {
    const resolvedCheckInService =
      deps.checkInService ?? createCheckInService({ repository: createCheckInRepository(db) });
    const checkInController = createCheckInController(resolvedCheckInService);
    apiRouter.use(
      createOperationsRoutes({
        authenticate: resolvedAuthenticate,
        checkInController,
        checkInRateLimiter: deps.checkInRateLimiter,
      }),
    );
  }

  if (deps.reportsRouter) {
    apiRouter.use(deps.reportsRouter);
  } else {
    const resolvedReportsService =
      deps.reportsService ?? createReportsService({ repository: createReportsRepository(db) });
    apiRouter.use(
      createReportsRouter({
        authenticate: resolvedAuthenticate,
        reportsController: createReportsController(resolvedReportsService),
      }),
    );
  }

  const catalogRouter =
    deps.catalogRouter ??
    createCatalogRouter({
      db,
      AppError,
      authenticate: resolvedAuthenticate,
      authorize,
      scopeToCinema,
      validate,
    });
  apiRouter.use(catalogRouter);

  app.use('/api/v1', apiRouter);

  app.use((_req, _res, next) => {
    next(new AppError('NOT_FOUND', 404, 'Không tìm thấy đường dẫn yêu cầu.'));
  });
}
