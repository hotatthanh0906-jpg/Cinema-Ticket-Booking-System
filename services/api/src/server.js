import pino from 'pino';
import { env } from './config/env.js';
import { createApp } from './app.js';
import { db } from './db.js';
import { startBookingExpiryJob } from './modules/booking/booking-expiry-job.js';
import { createBookingService } from './modules/booking/booking.service.js';
import { createSeatHoldService } from './modules/booking/seat-hold.service.js';
import { createSeatStatusService } from './modules/booking/seat-status.service.js';
import { getPriceMap } from './modules/catalog/pricing.service.js';
import { getShowtimeForSale } from './modules/catalog/showtime.service.js';

const logger = pino({ level: env.LOG_LEVEL });
const seatStatusService = createSeatStatusService({
  db,
  getShowtimeForSale,
  getPriceMap,
});
const seatHoldService = createSeatHoldService({
  db,
  getShowtimeForSale,
  getPriceMap,
});
// PR #44 (payment-client & notification-client) chưa merge vào main -> tạm để null.
const bookingService = createBookingService({
  db,
  getPriceMap,
  paymentClient: null,
  notificationClient: null,
  logger,
});
const app = createApp({ logger, seatStatusService, seatHoldService, bookingService });

const stopBookingExpiryJob = startBookingExpiryJob({
  db,
  retryPendingRefunds: () => bookingService.retryPendingRefunds(),
  logger,
});

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'API service listening');
});

async function shutdown(signal) {
  logger.info({ signal }, 'Shutting down API service');
  stopBookingExpiryJob();
  server.close(async () => {
    await db.destroy();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
