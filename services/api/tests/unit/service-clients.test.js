import { Writable } from 'node:stream';
import pino from 'pino';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp as createApiApp } from '../../src/app.js';
import { createNotificationClient } from '../../src/integrations/notification-client.js';
import { createPaymentClient } from '../../src/integrations/payment-client.js';

describe('payment-client (timeout, X-Request-Id, auth headers)', () => {
  it('gửi đủ X-API-Key, Authorization Bearer, X-Request-Id và hỗ trợ cả simulatePayment/refundPayment', async () => {
    const calls = [];
    const fetchImpl = vi.fn(async (url, init) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ data: { paymentId: 'p-1', status: 'pending' } }), {
        status: 201,
      });
    });
    const tokenSigner = vi.fn(async ({ aud, scope }) => `jwt:${aud}:${scope}`);
    const client = createPaymentClient({
      baseUrl: 'http://payment.internal',
      getApiKey: () => 'pay-key-123',
      tokenSigner,
      fetchImpl,
    });

    await client.createPayment({
      bookingId: 'b-1',
      amount: 190000,
      requestId: 'req-trace-1',
    });
    expect(calls[0].url).toBe('http://payment.internal/v1/payments');
    expect(calls[0].init.headers['X-API-Key']).toBe('pay-key-123');
    expect(calls[0].init.headers['X-Request-Id']).toBe('req-trace-1');
    expect(calls[0].init.headers.Authorization).toBe('Bearer jwt:payment:payments:create');

    await client.simulatePayment('p-1', 'success', { requestId: 'req-trace-2' });
    expect(calls[1].init.headers.Authorization).toBe('Bearer jwt:payment:payments:simulate');
    expect(JSON.parse(calls[1].init.body)).toEqual({ outcome: 'success' });

    await client.refundPayment('p-1', 190000, { requestId: 'req-trace-3' });
    expect(calls[2].init.headers.Authorization).toBe('Bearer jwt:payment:payments:refund');
    expect(JSON.parse(calls[2].init.body)).toEqual({ amount: 190000 });
  });

  it('ngắt request khi quá timeout và ném lỗi trạng thái HTTP', async () => {
    const hangingFetch = vi.fn(
      (_url, init) =>
        new Promise((_resolve, reject) => {
          init.signal.addEventListener('abort', () => {
            reject(new DOMException('The operation was aborted', 'AbortError'));
          });
        }),
    );

    const client = createPaymentClient({
      baseUrl: 'http://payment.internal',
      getApiKey: () => 'pay-key',
      tokenSigner: async () => 'jwt',
      fetchImpl: hangingFetch,
      timeoutMs: 15,
    });

    await expect(client.getPayment('p-1')).rejects.toThrow(/aborted/i);

    const failingFetch = vi.fn(async () => new Response('Not found', { status: 404 }));
    const failClient = createPaymentClient({
      baseUrl: 'http://payment.internal',
      getApiKey: () => 'pay-key',
      tokenSigner: async () => 'jwt',
      fetchImpl: failingFetch,
    });
    await expect(failClient.getPayment('missing')).rejects.toMatchObject({ status: 404 });
  });
});

describe('notification-client (retry backoff, timeout, X-Request-Id)', () => {
  it('retry tối đa 3 lần với backoff tăng dần khi gặp 5xx và thành công ở lần thứ 3', async () => {
    const requestIds = [];
    const sleepCalls = [];
    let attempt = 0;

    const fetchImpl = vi.fn(async (_url, init) => {
      attempt += 1;
      requestIds.push(init.headers['X-Request-Id']);
      if (attempt < 3) {
        return new Response('Upstream error', { status: 503 });
      }
      return new Response(JSON.stringify({ data: { queued: true } }), { status: 202 });
    });

    const client = createNotificationClient({
      baseUrl: 'http://notification.internal',
      getApiKey: () => 'notif-key',
      tokenSigner: async ({ aud, scope }) => `jwt:${aud}:${scope}`,
      fetchImpl,
      maxRetries: 3,
      retryDelayMs: 100,
      jitterRatio: 0,
      sleepImpl: async (ms) => sleepCalls.push(ms),
    });

    const res = await client.sendEmailVerification({
      to: 'an@example.test',
      fullName: 'An',
      verifyUrl: 'http://localhost:8080/verify?t=1',
      requestId: 'req-keep-same',
    });

    expect(res).toEqual({ data: { queued: true } });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(requestIds).toEqual(['req-keep-same', 'req-keep-same', 'req-keep-same']);
    expect(sleepCalls).toEqual([100, 200]);
  });

  it('retry khi lỗi mạng/timeout và ném lỗi sau khi hết 3 lần', async () => {
    const sleepCalls = [];
    const fetchImpl = vi.fn().mockRejectedValue(new Error('ECONNRESET'));

    const client = createNotificationClient({
      baseUrl: 'http://notification.internal',
      getApiKey: () => 'notif-key',
      tokenSigner: async () => 'jwt',
      fetchImpl,
      maxRetries: 3,
      retryDelayMs: 50,
      jitterRatio: 0,
      sleepImpl: async (ms) => sleepCalls.push(ms),
    });

    await expect(
      client.sendPasswordReset({
        to: 'an@example.test',
        fullName: 'An',
        resetUrl: 'http://localhost:8080/reset?t=1',
      }),
    ).rejects.toThrow('ECONNRESET');

    expect(fetchImpl).toHaveBeenCalledTimes(4);
    expect(sleepCalls).toEqual([50, 100, 200]);
  });

  it('không retry khi gặp lỗi 4xx (ví dụ 401 hoặc 422)', async () => {
    const sleepCalls = [];
    const fetchImpl = vi.fn(async () => new Response('Unauthorized', { status: 401 }));

    const client = createNotificationClient({
      baseUrl: 'http://notification.internal',
      getApiKey: () => 'wrong-key',
      tokenSigner: async () => 'jwt',
      fetchImpl,
      maxRetries: 3,
      retryDelayMs: 50,
      sleepImpl: async (ms) => sleepCalls.push(ms),
    });

    await expect(
      client.sendBookingCancellation({
        to: 'an@example.test',
        booking: { code: 'ABCD1234' },
        refundAmount: 190000,
      }),
    ).rejects.toMatchObject({ status: 401 });

    expect(fetchImpl).toHaveBeenCalledTimes(1);
    expect(sleepCalls).toEqual([]);
  });
});

describe('Pino JSON logging & X-Request-Id redaction', () => {
  it('ghi log JSON kèm requestId và ẩn authorization, cookie, x-api-key', async () => {
    const lines = [];
    const stream = new Writable({
      write(chunk, _encoding, callback) {
        lines.push(chunk.toString('utf8'));
        callback();
      },
    });
    const logger = pino({ level: 'info' }, stream);

    const app = createApiApp({
      logger,
      dbCheck: vi.fn().mockResolvedValue(undefined),
    });

    const res = await request(app)
      .get('/health')
      .set('X-Request-Id', 'trace-log-123')
      .set('Authorization', 'Bearer secret-jwt-value')
      .set('Cookie', 'refresh_token=secret-cookie-value')
      .set('X-API-Key', 'secret-api-key-value');

    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBe('trace-log-123');

    const logOutput = lines.join('');
    expect(logOutput).toContain('trace-log-123');
    expect(logOutput).not.toContain('secret-jwt-value');
    expect(logOutput).not.toContain('secret-cookie-value');
    expect(logOutput).not.toContain('secret-api-key-value');
  });
});
