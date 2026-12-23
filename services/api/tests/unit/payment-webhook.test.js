import crypto from 'node:crypto';
import pino from 'pino';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { signWebhookPayload } from '@cinema/shared/webhooks';
import { createApp } from '../../src/app.js';

describe('POST /internal/webhooks/payment', () => {
  const silentLogger = pino({ level: 'silent' });
  const secret = 'core-webhook-hmac-secret-test-key';

  function buildTestApp() {
    const seenIds = new Set();
    const webhookRepository = {
      async recordEventIfNew({ eventId }) {
        if (seenIds.has(eventId)) {
          return false;
        }
        seenIds.add(eventId);
        return true;
      },
    };
    const bookingService = {
      confirmPayment: vi.fn().mockResolvedValue(undefined),
      markPaymentFailed: vi.fn().mockResolvedValue(undefined),
      markRefunded: vi.fn().mockResolvedValue(undefined),
    };

    const app = createApp({
      logger: silentLogger,
      dbCheck: vi.fn().mockResolvedValue(undefined),
      webhookRepository,
      bookingService,
      webhookSecret: secret,
    });

    return { app, bookingService };
  }

  function makePayload(overrides = {}) {
    return {
      eventId: crypto.randomUUID(),
      type: 'payment.succeeded',
      paymentId: crypto.randomUUID(),
      bookingId: crypto.randomUUID(),
      amount: 253000,
      currency: 'VND',
      occurredAt: '2026-12-20T12:33:00Z',
      ...overrides,
    };
  }

  it('xác minh hợp lệ, gọi confirmPayment và bỏ qua khi trùng X-Webhook-Id (idempotent)', async () => {
    const { app, bookingService } = buildTestApp();
    const payload = makePayload({ type: 'payment.succeeded' });
    const rawBody = JSON.stringify(payload);
    const ts = Math.floor(Date.now() / 1000);
    const sig = signWebhookPayload({ rawBody, timestamp: ts, secret });

    const firstRes = await request(app)
      .post('/internal/webhooks/payment')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Id', payload.eventId)
      .set('X-Webhook-Timestamp', String(ts))
      .set('X-Webhook-Signature', sig)
      .send(rawBody);

    expect(firstRes.status).toBe(200);
    expect(firstRes.body).toEqual({ data: { received: true, duplicate: false } });
    expect(bookingService.confirmPayment).toHaveBeenCalledTimes(1);
    expect(bookingService.confirmPayment).toHaveBeenCalledWith({
      bookingId: payload.bookingId,
      paymentId: payload.paymentId,
      amount: payload.amount,
    });

    // Gửi lại đúng sự kiện đó -> trả 200 duplicate: true và KHÔNG gọi lại confirmPayment
    const secondRes = await request(app)
      .post('/internal/webhooks/payment')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Id', payload.eventId)
      .set('X-Webhook-Timestamp', String(ts))
      .set('X-Webhook-Signature', sig)
      .send(rawBody);

    expect(secondRes.status).toBe(200);
    expect(secondRes.body).toEqual({ data: { received: true, duplicate: true } });
    expect(bookingService.confirmPayment).toHaveBeenCalledTimes(1);
  });

  it('gọi đúng markPaymentFailed và markRefunded theo loại sự kiện', async () => {
    const { app, bookingService } = buildTestApp();
    const ts = Math.floor(Date.now() / 1000);

    for (const [type, fn] of [
      ['payment.failed', bookingService.markPaymentFailed],
      ['payment.refunded', bookingService.markRefunded],
    ]) {
      const payload = makePayload({ type });
      const rawBody = JSON.stringify(payload);
      const sig = signWebhookPayload({ rawBody, timestamp: ts, secret });

      const res = await request(app)
        .post('/internal/webhooks/payment')
        .set('Content-Type', 'application/json')
        .set('X-Webhook-Id', payload.eventId)
        .set('X-Webhook-Timestamp', String(ts))
        .set('X-Webhook-Signature', sig)
        .send(rawBody);

      expect(res.status).toBe(200);
      expect(fn).toHaveBeenCalledTimes(1);
    }
  });

  it('trả về 401 INVALID_SIGNATURE khi sai chữ ký HMAC', async () => {
    const { app, bookingService } = buildTestApp();
    const payload = makePayload();
    const rawBody = JSON.stringify(payload);
    const ts = Math.floor(Date.now() / 1000);

    const res = await request(app)
      .post('/internal/webhooks/payment')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Id', payload.eventId)
      .set('X-Webhook-Timestamp', String(ts))
      .set('X-Webhook-Signature', `sha256=${'a'.repeat(64)}`)
      .send(rawBody);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_SIGNATURE');
    expect(res.body.error.requestId).toBeTruthy();
    expect(bookingService.confirmPayment).not.toHaveBeenCalled();
  });

  it('trả về 401 INVALID_SIGNATURE khi timestamp cũ hơn 5 phút (300 giây)', async () => {
    const { app, bookingService } = buildTestApp();
    const payload = makePayload();
    const rawBody = JSON.stringify(payload);
    const expiredTs = Math.floor(Date.now() / 1000) - 301;
    const sig = signWebhookPayload({ rawBody, timestamp: expiredTs, secret });

    const res = await request(app)
      .post('/internal/webhooks/payment')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Id', payload.eventId)
      .set('X-Webhook-Timestamp', String(expiredTs))
      .set('X-Webhook-Signature', sig)
      .send(rawBody);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_SIGNATURE');
    expect(bookingService.confirmPayment).not.toHaveBeenCalled();
  });

  it('trả về 422 VALIDATION_ERROR khi X-Webhook-Id không khớp eventId trong payload', async () => {
    const { app } = buildTestApp();
    const payload = makePayload();
    const rawBody = JSON.stringify(payload);
    const ts = Math.floor(Date.now() / 1000);
    const sig = signWebhookPayload({ rawBody, timestamp: ts, secret });

    const res = await request(app)
      .post('/internal/webhooks/payment')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Id', crypto.randomUUID())
      .set('X-Webhook-Timestamp', String(ts))
      .set('X-Webhook-Signature', sig)
      .send(rawBody);

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
  });
});
