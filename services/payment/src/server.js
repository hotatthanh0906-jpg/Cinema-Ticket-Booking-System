import pino from 'pino';
import { env } from './config/env.js';
import { createApp } from './app.js';
import { db } from './db.js';
import { createWebhookDispatcher } from './modules/webhooks/webhook-dispatcher.js';

const logger = pino({ level: env.LOG_LEVEL });
const webhookDispatcher = createWebhookDispatcher({
  db,
  secret: env.WEBHOOK_HMAC_SECRET,
  coreWebhookUrl: env.CORE_WEBHOOK_URL,
  timeoutMs: env.WEBHOOK_TIMEOUT_MS,
  maxAttempts: env.WEBHOOK_MAX_ATTEMPTS,
  logger,
});

const app = createApp({ logger, webhookDispatcher });

const outboxTimer = env.WEBHOOK_HMAC_SECRET
  ? setInterval(() => {
      void webhookDispatcher.processPendingOutbox().catch((err) => {
        logger.error({ err: err?.message }, 'Webhook outbox retry tick failed');
      });
    }, 10000)
  : null;
outboxTimer?.unref?.();

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'Payment service listening');
});

async function shutdown(signal) {
  logger.info({ signal }, 'Shutting down Payment service');
  if (outboxTimer) {
    clearInterval(outboxTimer);
  }
  server.close(async () => {
    await db.destroy();
    process.exit(0);
  });
}

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
