import express, { Router } from 'express';
import { createAuthRouter } from '../modules/auth/auth.routes.js';
import { createSeatStatusRouter } from '../modules/booking/seat-status.routes.js';
import { createPaymentWebhookController } from '../modules/webhooks/payment.controller.js';
import { createWebhookRepository } from '../modules/webhooks/payment.repository.js';
import { createWebhookRoutes } from '../modules/webhooks/payment.routes.js';
import { AppError } from '../utils/app-error.js';

/**
 * Gắn toàn bộ router của Core API và handler 404 chuẩn REST.
 *
 * Trạng thái mount các module trên `main`:
 * - `/internal/webhooks`: luôn mount (mặc định dùng repository thật nếu không truyền).
 * - `/api/v1/auth`: mount khi có `authRouter` hoặc cặp `{ authService, setRefreshCookie }`
 *   (chưa tự khởi tạo mặc định vì còn thiếu factory `authService` và email sender hoàn chỉnh).
 * - `/api/v1/showtimes/:id/seats`: mount khi có `seatStatusRouter` hoặc `seatStatusService`
 *   (chưa tự khởi tạo mặc định vì phụ thuộc `getShowtimeForSale` từ nhánh 2.4).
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

  const apiRouter = Router();
  // Đặt express.json ở /api/v1 (sau /internal/webhooks) để không phá raw body HMAC của webhook.
  apiRouter.use(express.json({ limit: '100kb' }));

  if (deps.authRouter) {
    apiRouter.use('/auth', deps.authRouter);
  } else if (deps.authService && deps.setRefreshCookie) {
    apiRouter.use(
      '/auth',
      createAuthRouter({
        authService: deps.authService,
        setRefreshCookie: deps.setRefreshCookie,
        clearRefreshCookie: deps.clearRefreshCookie,
        refreshService: deps.refreshService,
        allowedOrigins: deps.allowedOrigins,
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
      }),
    );
  }

  app.use('/api/v1', apiRouter);

  app.use((_req, _res, next) => {
    next(new AppError('NOT_FOUND', 404, 'Không tìm thấy đường dẫn yêu cầu.'));
  });
}
