import { loadSecurityConfig } from '../config/security-config.js';
import { createApiSecurity } from '../middlewares/security.js';
import { createAuthRouter } from '../modules/auth/auth.routes.js';
import { createBookingRouter } from '../modules/booking/booking.routes.js';
import { createSeatHoldRouter } from '../modules/booking/seat-hold.routes.js';
import { createSeatStatusRouter } from '../modules/booking/seat-status.routes.js';
import { createPaymentWebhookController } from '../modules/webhooks/payment.controller.js';
import { createWebhookRepository } from '../modules/webhooks/payment.repository.js';
import { createWebhookRoutes } from '../modules/webhooks/payment.routes.js';
import { AppError } from '../utils/app-error.js';

/**
 * Gắn toàn bộ router của Core API và handler 404 chuẩn REST.
 *
 * Trạng thái mount các module:
 * - `/internal/webhooks`: luôn mount (mặc định dùng repository thật nếu không truyền).
 * - `/api/v1/auth`: mount khi có `authRouter` hoặc cặp `{ authService, setRefreshCookie }`.
 * - `/api/v1/showtimes/:id/seats`: mount khi có `seatStatusRouter` hoặc `seatStatusService`.
 * - `/api/v1/showtimes/:showtimeId/holds`, `/api/v1/holds/:holdId`: mount khi có
 *   `seatHoldRouter` hoặc `seatHoldService`.
 * - Lưu ý: middleware `optional-auth` (PR #34) chưa vào `main`, nên hiện tại hai route ghế
 *   chỉ chạy luồng khách (`X-Guest-Token`). Không mount Catalog ở đây (Duy Anh tự nối).
 */
export function mountRoutes(app, deps = {}) {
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
        rateLimit: deps.bookingRateLimit,
      }),
    );
  }

  app.use('/api/v1', apiRouter);

  app.use((_req, _res, next) => {
    next(new AppError('NOT_FOUND', 404, 'Không tìm thấy đường dẫn yêu cầu.'));
  });
}
