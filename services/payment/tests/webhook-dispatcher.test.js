import crypto from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { verifyWebhookSignature } from '@cinema/shared/webhooks';
import { createWebhookDispatcher } from '../src/modules/webhooks/webhook-dispatcher.js';

function createMockOutboxDb(initialRows = []) {
  const rows = initialRows.map((r) => ({ ...r }));

  function makeQuery() {
    let filterEventId = null;
    let onlyUndelivered = false;
    let maxAttemptsFilter = null;

    const query = {
      select() {
        return query;
      },
      where(cond, op, val) {
        if (typeof cond === 'object' && cond.eventId) {
          filterEventId = cond.eventId;
        } else if (cond === 'attempts' && op === '<') {
          maxAttemptsFilter = val;
        }
        return query;
      },
      whereNull(col) {
        if (col === 'deliveredAt') {
          onlyUndelivered = true;
        }
        return query;
      },
      whereNotNull() {
        return query;
      },
      orderBy() {
        return query;
      },
      limit(n) {
        const filtered = rows.filter((r) => {
          if (onlyUndelivered && r.deliveredAt !== null) return false;
          if (maxAttemptsFilter !== null && r.attempts >= maxAttemptsFilter) return false;
          return true;
        });
        return Promise.resolve(filtered.slice(0, n));
      },
      update(patch) {
        for (const r of rows) {
          if (r.eventId === filterEventId) {
            Object.assign(r, patch);
          }
        }
        return Promise.resolve(1);
      },
    };
    return query;
  }

  const db = () => makeQuery();
  db.fn = { now: () => new Date().toISOString() };
  db._rows = rows;
  return db;
}

describe('Payment webhook dispatcher & outbox retry', () => {
  const secret = 'payment-webhook-hmac-secret-test';
  const coreWebhookUrl = 'http://api.local/internal/webhooks/payment';
  const sampleEvent = {
    eventId: crypto.randomUUID(),
    type: 'payment.succeeded',
    paymentId: crypto.randomUUID(),
    bookingId: crypto.randomUUID(),
    amount: 253000,
    currency: 'VND',
    occurredAt: new Date().toISOString(),
  };

  it('ký HMAC trên raw body, gửi đủ header và đánh dấu delivered_at khi Core trả 200', async () => {
    const db = createMockOutboxDb([
      {
        eventId: sampleEvent.eventId,
        type: sampleEvent.type,
        payload: sampleEvent,
        attempts: 0,
        nextAttemptAt: new Date().toISOString(),
        deliveredAt: null,
      },
    ]);

    const fetchMock = vi.fn(async (_url, options) => {
      const check = verifyWebhookSignature({
        rawBody: options.body,
        timestampHeader: options.headers['X-Webhook-Timestamp'],
        signatureHeader: options.headers['X-Webhook-Signature'],
        secret,
      });
      expect(check.valid).toBe(true);
      expect(options.headers['X-Webhook-Id']).toBe(sampleEvent.eventId);
      expect(options.headers['X-Request-Id']).toBe('req-dispatch-1');
      return new Response(JSON.stringify({ data: { received: true } }), { status: 200 });
    });

    const dispatcher = createWebhookDispatcher({
      db,
      secret,
      coreWebhookUrl,
      fetchImpl: fetchMock,
    });

    const result = await dispatcher.deliverEvent(sampleEvent, { requestId: 'req-dispatch-1' });
    expect(result).toEqual({ delivered: true, attempts: 1, status: 200 });
    expect(db._rows[0].attempts).toBe(1);
    expect(db._rows[0].deliveredAt).toBeTruthy();
  });

  it('lên lịch retry khi Core trả 500 và dừng khi đủ 5 lần', async () => {
    const db = createMockOutboxDb([
      {
        eventId: sampleEvent.eventId,
        type: sampleEvent.type,
        payload: sampleEvent,
        attempts: 0,
        nextAttemptAt: new Date().toISOString(),
        deliveredAt: null,
      },
    ]);

    const fetchMock = vi.fn(async () => new Response('Server error', { status: 500 }));
    const dispatcher = createWebhookDispatcher({
      db,
      secret,
      coreWebhookUrl,
      fetchImpl: fetchMock,
      maxAttempts: 5,
    });

    for (let i = 1; i <= 5; i++) {
      const results = await dispatcher.processPendingOutbox();
      expect(results).toHaveLength(1);
      expect(results[0].delivered).toBe(false);
      expect(results[0].attempts).toBe(i);
      expect(results[0].exhausted).toBe(i === 5);
    }

    // Lần thứ 6 không retry nữa vì đã đạt maxAttempts = 5
    const afterMax = await dispatcher.processPendingOutbox();
    expect(afterMax).toHaveLength(0);
    expect(fetchMock).toHaveBeenCalledTimes(5);
  });

  it('xử lý an toàn khi fetch ném lỗi mạng hoặc timeout', async () => {
    const db = createMockOutboxDb([
      {
        eventId: sampleEvent.eventId,
        type: sampleEvent.type,
        payload: sampleEvent,
        attempts: 0,
        nextAttemptAt: new Date().toISOString(),
        deliveredAt: null,
      },
    ]);

    const fetchMock = vi.fn().mockRejectedValue(new Error('ETIMEDOUT'));
    const dispatcher = createWebhookDispatcher({
      db,
      secret,
      coreWebhookUrl,
      fetchImpl: fetchMock,
    });

    const result = await dispatcher.deliverEvent(sampleEvent);
    expect(result.delivered).toBe(false);
    expect(result.error).toBe('ETIMEDOUT');
    expect(db._rows[0].deliveredAt).toBeNull();
    expect(db._rows[0].nextAttemptAt).toBeTruthy();
  });
});
