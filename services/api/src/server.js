import pino from 'pino';
import { env } from './config/env.js';
import { loadJwtConfig } from './config/jwt-config.js';
import { createApp } from './app.js';
import { db } from './db.js';
import { createAuthenticate } from './middlewares/authenticate.js';
import { createSeatHoldService } from './modules/booking/seat-hold.service.js';
import { createSeatStatusService } from './modules/booking/seat-status.service.js';
import { getPriceMap } from './modules/catalog/pricing.service.js';
import { getShowtimeForSale } from './modules/catalog/showtime.service.js';
import { createReportsRepository } from './modules/operations/reports.repository.js';
import { createReportsService } from './modules/operations/reports.service.js';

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
const reportsService = createReportsService({
  repository: createReportsRepository(db),
});
const authenticate = process.env.JWT_SECRET
  ? createAuthenticate({
      jwtConfig: loadJwtConfig(),
      repository: {
        findUserForAuth(id) {
          return db('users')
            .select('id', 'role', 'cinema_id', 'status', 'locked_until', 'email_verified_at')
            .where({ id })
            .first();
        },
      },
    })
  : undefined;
const app = createApp({
  logger,
  seatStatusService,
  seatHoldService,
  reportsService,
  authenticate,
});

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
