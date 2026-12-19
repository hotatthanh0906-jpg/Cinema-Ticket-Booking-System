import pino from 'pino';
import { env } from './config/env.js';
import { createApp } from './app.js';
import { db } from './db.js';

const logger = pino({ level: env.LOG_LEVEL });
const app = createApp({ logger });

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'Payment service listening');
});

async function shutdown(signal) {
  logger.info({ signal }, 'Shutting down Payment service');
  server.close(async () => {
    await db.destroy();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
