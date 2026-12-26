import crypto from 'node:crypto';
import pino from 'pino';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { signEd25519ServiceToken } from '@cinema/shared/service-auth';
import { createApp } from '../src/app.js';

describe('Payment service-to-server auth (X-API-Key + Ed25519)', () => {
  const silentLogger = pino({ level: 'silent' });
  const apiKey = 'payment-api-key-test-123456';
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' });

  function buildProtectedApp() {
    const paymentService = {
      createPayment: vi.fn().mockResolvedValue({
        paymentId: crypto.randomUUID(),
        bookingId: '11111111-1111-4111-8111-111111111111',
        amount: 95000,
        currency: 'VND',
        status: 'pending',
        failureReason: null,
      }),
      getPaymentById: vi.fn(),
      simulatePayment: vi.fn(),
      refundPayment: vi.fn(),
    };

    return createApp({
      logger: silentLogger,
      dbCheck: vi.fn().mockResolvedValue(undefined),
      paymentService,
      requireServiceAuth: true,
      serviceAuthConfig: {
        getApiKey: () => apiKey,
        getPublicKey: () => publicKeyPem,
        getAudience: () => 'payment',
      },
    });
  }

  it('/health không cần xác thực vẫn trả về 200', async () => {
    const app = buildProtectedApp();
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
  });

  it('trả về 401 khi thiếu hoặc sai X-API-Key', async () => {
    const app = buildProtectedApp();
    const token = await signEd25519ServiceToken({
      privateKeyPem,
      aud: 'payment',
      scope: 'payments:create',
    });

    const missingKey = await request(app)
      .post('/v1/payments')
      .set('Authorization', `Bearer ${token}`)
      .send({ bookingId: '11111111-1111-4111-8111-111111111111', amount: 95000 });
    expect(missingKey.status).toBe(401);
    expect(missingKey.body.error.code).toBe('UNAUTHENTICATED');

    const wrongKey = await request(app)
      .post('/v1/payments')
      .set('X-API-Key', 'wrong-key')
      .set('Authorization', `Bearer ${token}`)
      .send({ bookingId: '11111111-1111-4111-8111-111111111111', amount: 95000 });
    expect(wrongKey.status).toBe(401);
    expect(wrongKey.body.error.code).toBe('UNAUTHENTICATED');
  });

  it('trả về 401 INVALID_TOKEN khi token sai aud (notification thay vì payment)', async () => {
    const app = buildProtectedApp();
    const wrongAudToken = await signEd25519ServiceToken({
      privateKeyPem,
      aud: 'notification',
      scope: 'payments:create',
    });

    const res = await request(app)
      .post('/v1/payments')
      .set('X-API-Key', apiKey)
      .set('Authorization', `Bearer ${wrongAudToken}`)
      .send({ bookingId: '11111111-1111-4111-8111-111111111111', amount: 95000 });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_TOKEN');
  });

  it('trả về 401 INVALID_TOKEN khi token sai scope', async () => {
    const app = buildProtectedApp();
    const wrongScopeToken = await signEd25519ServiceToken({
      privateKeyPem,
      aud: 'payment',
      scope: 'payments:read',
    });

    const res = await request(app)
      .post('/v1/payments')
      .set('X-API-Key', apiKey)
      .set('Authorization', `Bearer ${wrongScopeToken}`)
      .send({ bookingId: '11111111-1111-4111-8111-111111111111', amount: 95000 });

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('INVALID_TOKEN');
  });

  it('cho phép đi qua và trả 201 khi đủ X-API-Key và token Ed25519 hợp lệ', async () => {
    const app = buildProtectedApp();
    const validToken = await signEd25519ServiceToken({
      privateKeyPem,
      aud: 'payment',
      scope: 'payments:create',
    });

    const res = await request(app)
      .post('/v1/payments')
      .set('X-API-Key', apiKey)
      .set('Authorization', `Bearer ${validToken}`)
      .send({ bookingId: '11111111-1111-4111-8111-111111111111', amount: 95000 });

    expect(res.status).toBe(201);
    expect(res.body.data.status).toBe('pending');
  });
});
