import crypto from 'node:crypto';
import { Router } from 'express';
import pino from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { signEd25519ServiceToken } from '@cinema/shared/service-auth';
import { createApp } from '../src/app.js';

describe('Notification service-to-server auth (X-API-Key + Ed25519)', () => {
  const silentLogger = pino({ level: 'silent' });
  const apiKey = 'notification-api-key-test-123';
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' });
  const publicKeyPem = publicKey.export({ type: 'spki', format: 'pem' });

  function buildProtectedApp() {
    const v1Router = Router();
    v1Router.post('/notifications/email-verification', (_req, res) => {
      res.status(202).json({ data: { queued: true } });
    });

    return createApp({
      logger: silentLogger,
      requireServiceAuth: true,
      serviceAuthConfig: {
        getApiKey: () => apiKey,
        getPublicKey: () => publicKeyPem,
        getAudience: () => 'notification',
      },
      v1Router,
    });
  }

  it('/health không cần xác thực vẫn trả về 200', async () => {
    const app = buildProtectedApp();
    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
  });

  it('trả về 401 khi sai X-API-Key hoặc sai aud', async () => {
    const app = buildProtectedApp();
    const validToken = await signEd25519ServiceToken({
      privateKeyPem,
      aud: 'notification',
      scope: 'notifications:send',
    });

    const badKeyRes = await request(app)
      .post('/v1/notifications/email-verification')
      .set('X-API-Key', 'wrong-key')
      .set('Authorization', `Bearer ${validToken}`)
      .send({});
    expect(badKeyRes.status).toBe(401);
    expect(badKeyRes.body.error.code).toBe('UNAUTHENTICATED');

    const wrongAudToken = await signEd25519ServiceToken({
      privateKeyPem,
      aud: 'payment',
      scope: 'notifications:send',
    });
    const badAudRes = await request(app)
      .post('/v1/notifications/email-verification')
      .set('X-API-Key', apiKey)
      .set('Authorization', `Bearer ${wrongAudToken}`)
      .send({});
    expect(badAudRes.status).toBe(401);
    expect(badAudRes.body.error.code).toBe('INVALID_TOKEN');

    const wrongScopeToken = await signEd25519ServiceToken({
      privateKeyPem,
      aud: 'notification',
      scope: 'payments:create',
    });
    const badScopeRes = await request(app)
      .post('/v1/notifications/email-verification')
      .set('X-API-Key', apiKey)
      .set('Authorization', `Bearer ${wrongScopeToken}`)
      .send({});
    expect(badScopeRes.status).toBe(401);
    expect(badScopeRes.body.error.code).toBe('INVALID_TOKEN');
  });

  it('trả về 202 khi đủ X-API-Key và token Ed25519 aud=notification', async () => {
    const app = buildProtectedApp();
    const validToken = await signEd25519ServiceToken({
      privateKeyPem,
      aud: 'notification',
      scope: 'notifications:send',
    });

    const res = await request(app)
      .post('/v1/notifications/email-verification')
      .set('X-API-Key', apiKey)
      .set('Authorization', `Bearer ${validToken}`)
      .send({});

    expect(res.status).toBe(202);
    expect(res.body).toEqual({ data: { queued: true } });
  });
});
