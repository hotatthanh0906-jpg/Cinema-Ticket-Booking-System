import crypto from 'node:crypto';
import { signWebhookPayload } from '@cinema/shared/webhooks';
import { db as defaultDb } from '../../db.js';

export function createWebhookDispatcher({
  db = defaultDb,
  secret = process.env.WEBHOOK_HMAC_SECRET || '',
  coreWebhookUrl = process.env.CORE_WEBHOOK_URL ||
    'http://localhost:3001/internal/webhooks/payment',
  fetchImpl = fetch,
  timeoutMs = 5000,
  maxAttempts = 5,
  logger,
} = {}) {
  async function markDelivered(eventId, nextAttempts) {
    await db('webhook_outbox').where({ eventId }).update({
      attempts: nextAttempts,
      deliveredAt: db.fn.now(),
      updatedAt: db.fn.now(),
    });
  }

  async function markFailedAttempt(eventId, nextAttempts) {
    const delaySeconds = Math.min(60, 2 ** nextAttempts);
    const nextAttemptAt =
      nextAttempts >= maxAttempts ? null : new Date(Date.now() + delaySeconds * 1000).toISOString();

    await db('webhook_outbox').where({ eventId }).update({
      attempts: nextAttempts,
      nextAttemptAt,
      updatedAt: db.fn.now(),
    });
  }

  async function deliverEvent(event, { requestId, currentAttempts = 0 } = {}) {
    if (!secret) {
      logger?.warn(
        { eventId: event.eventId },
        'Skipping webhook delivery: WEBHOOK_HMAC_SECRET not set',
      );
      return { delivered: false, skipped: true };
    }

    const rawBody = JSON.stringify(event);
    const timestamp = Math.floor(Date.now() / 1000);
    const signature = signWebhookPayload({ rawBody, timestamp, secret });
    const nextAttempts = currentAttempts + 1;

    try {
      const response = await fetchImpl(coreWebhookUrl, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'X-Webhook-Id': event.eventId,
          'X-Webhook-Timestamp': String(timestamp),
          'X-Webhook-Signature': signature,
          'X-Request-Id': requestId || crypto.randomUUID(),
        },
        body: rawBody,
        signal: AbortSignal.timeout(timeoutMs),
      });

      if (response.ok) {
        await markDelivered(event.eventId, nextAttempts);
        return { delivered: true, attempts: nextAttempts, status: response.status };
      }

      logger?.warn(
        { eventId: event.eventId, status: response.status, attempts: nextAttempts },
        'Core webhook returned non-2xx status',
      );
      await markFailedAttempt(event.eventId, nextAttempts);
      return {
        delivered: false,
        attempts: nextAttempts,
        status: response.status,
        exhausted: nextAttempts >= maxAttempts,
      };
    } catch (err) {
      logger?.warn(
        { err: err?.message, eventId: event.eventId, attempts: nextAttempts },
        'Core webhook delivery failed',
      );
      await markFailedAttempt(event.eventId, nextAttempts);
      return {
        delivered: false,
        attempts: nextAttempts,
        error: err?.message,
        exhausted: nextAttempts >= maxAttempts,
      };
    }
  }

  async function processPendingOutbox({ limit = 20 } = {}) {
    const rows = await db('webhook_outbox')
      .select('*')
      .whereNull('deliveredAt')
      .where('attempts', '<', maxAttempts)
      .whereNotNull('nextAttemptAt')
      .where('nextAttemptAt', '<=', db.fn.now())
      .orderBy('createdAt', 'asc')
      .limit(limit);

    const results = [];
    for (const row of rows) {
      const event = typeof row.payload === 'string' ? JSON.parse(row.payload) : row.payload;
      const result = await deliverEvent(event, { currentAttempts: row.attempts });
      results.push({ eventId: row.eventId, ...result });
    }
    return results;
  }

  return {
    deliverEvent,
    processPendingOutbox,
  };
}
