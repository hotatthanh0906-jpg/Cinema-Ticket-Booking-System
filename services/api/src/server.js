import pino from 'pino';
import { env } from './config/env.js';
import { createApp } from './app.js';
import { db } from './db.js';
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
const app = createApp({ logger, seatStatusService, seatHoldService });

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'API service listening');
});

async function shutdown(signal) {
  logger.info({ signal }, 'Shutting down API service');
  server.close(async () => {
    await db.destroy();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
