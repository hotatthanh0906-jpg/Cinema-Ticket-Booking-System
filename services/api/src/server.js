import { env } from './config/env.js';
import { loadJwtConfig } from './config/jwt-config.js';
import { createServerApp } from './create-server-app.js';
import { createAuthDependencies } from './create-auth-dependencies.js';
import { db } from './db.js';
import { startBookingExpiryJob } from './modules/booking/booking-expiry-job.js';
import { createLogger } from './utils/logger.js';

const logger = createLogger({ level: env.LOG_LEVEL });
const jwtConfig = loadJwtConfig(process.env);
const auth = await createAuthDependencies({ db, logger, jwtConfig });

const { app, bookingService } = createServerApp({
  db,
  logger,
  jwtConfig,
  auth,
});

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
