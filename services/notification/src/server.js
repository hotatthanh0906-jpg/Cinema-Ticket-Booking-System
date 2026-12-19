import pino from 'pino';
import { env } from './config/env.js';
import { createApp } from './app.js';

const logger = pino({ level: env.LOG_LEVEL });
const app = createApp({ logger });

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'Notification service listening');
});

function shutdown(signal) {
  logger.info({ signal }, 'Shutting down Notification service');
  server.close(() => {
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
