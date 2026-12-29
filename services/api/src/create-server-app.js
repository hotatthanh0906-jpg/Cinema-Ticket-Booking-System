import { createApp } from './app.js';
import { loadJwtConfig } from './config/jwt-config.js';
import { notificationClient as defaultNotificationClient } from './integrations/notification-client.js';
import { paymentClient as defaultPaymentClient } from './integrations/payment-client.js';
import { createAuthenticate, createOptionalAuthenticate } from './middlewares/authenticate.js';
import { createAuthorizationRepository } from './modules/auth/authorization.repository.js';
import { createBookingService } from './modules/booking/booking.service.js';
import { createSeatHoldService } from './modules/booking/seat-hold.service.js';
import { createSeatStatusService } from './modules/booking/seat-status.service.js';
import { createUsersRepository } from './modules/users/users.repository.js';
import { createUsersService } from './modules/users/users.service.js';
import { getPriceMap as defaultGetPriceMap } from './modules/catalog/pricing.service.js';
import { getShowtimeForSale as defaultGetShowtimeForSale } from './modules/catalog/showtime.service.js';

/**
 * Lắp Express app giống hệt `server.js` để test tích hợp chạy qua đúng chuỗi middleware thật
 * (đặc biệt là `optionalAuthenticate` cho booking, giữ ghế và trạng thái ghế)
 * và mặc định dùng `paymentClient`, `notificationClient` thật.
 */
export function createServerApp({
  db,
  logger,
  jwtConfig = loadJwtConfig(process.env),
  getShowtimeForSale = defaultGetShowtimeForSale,
  getPriceMap = defaultGetPriceMap,
  paymentClient = defaultPaymentClient,
  notificationClient = defaultNotificationClient,
  auth,
  now,
  ...appOptions
}) {
  const authorizationRepository = createAuthorizationRepository(db);
  const authenticate = createAuthenticate({
    jwtConfig,
    repository: authorizationRepository,
    ...(now ? { now } : {}),
  });
  const optionalAuthenticate = createOptionalAuthenticate({
    jwtConfig,
    repository: authorizationRepository,
    ...(now ? { now } : {}),
  });

  const seatStatusService = createSeatStatusService({
    db,
    getShowtimeForSale,
    getPriceMap,
    ...(now ? { now } : {}),
  });
  const seatHoldService = createSeatHoldService({
    db,
    getShowtimeForSale,
    getPriceMap,
    ...(now ? { now } : {}),
  });
  const bookingService = createBookingService({
    db,
    getPriceMap,
    paymentClient,
    notificationClient,
    logger,
    ...(now ? { now } : {}),
  });

  const usersService = createUsersService({
    repository: createUsersRepository(db),
    ...(now ? { now } : {}),
  });

  const app = createApp({
    db,
    logger,
    authenticate,
    optionalAuthenticate,
    seatStatusService,
    seatHoldService,
    bookingService,
    usersService,
    auth,
    ...appOptions,
  });

  return {
    app,
    bookingService,
    seatHoldService,
    seatStatusService,
    authenticate,
    optionalAuthenticate,
  };
}
