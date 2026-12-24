import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import {
  SERVICE_TOKEN_ISSUER,
  SERVICE_TOKEN_TTL_SECONDS,
  decodePemFromEnv,
  signEd25519ServiceToken,
  timingSafeCompare,
  verifyEd25519ServiceToken,
} from '../src/service-auth.js';

function generateEd25519Pair() {
  const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
  return {
    publicKeyPem: publicKey.export({ type: 'spki', format: 'pem' }),
    privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  };
}

describe('timingSafeCompare', () => {
  it('trả về true khi hai chuỗi khớp nhau và false khi sai hoặc khác độ dài', () => {
    expect(timingSafeCompare('secret-api-key-123', 'secret-api-key-123')).toBe(true);
    expect(timingSafeCompare('secret-api-key-124', 'secret-api-key-123')).toBe(false);
    expect(timingSafeCompare('short', 'secret-api-key-123')).toBe(false);
    expect(timingSafeCompare(undefined, 'secret-api-key-123')).toBe(false);
    expect(timingSafeCompare('secret', '')).toBe(false);
  });
});

describe('Ed25519 service token signing & verification', () => {
  const { publicKeyPem, privateKeyPem } = generateEd25519Pair();
  const otherPair = generateEd25519Pair();

  it('hỗ trợ decodePemFromEnv cho cả PEM gốc và base64 1 dòng', () => {
    const b64 = Buffer.from(publicKeyPem, 'utf8').toString('base64');
    expect(decodePemFromEnv(b64)).toContain('BEGIN PUBLIC KEY');
    expect(decodePemFromEnv(publicKeyPem)).toContain('BEGIN PUBLIC KEY');
    expect(() => decodePemFromEnv('not-a-pem')).toThrow();
  });

  it('ký và xác minh thành công token Ed25519 hạn 60 giây', async () => {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const token = await signEd25519ServiceToken({
      privateKeyPem: Buffer.from(privateKeyPem, 'utf8').toString('base64'),
      aud: 'payment',
      scope: 'payments:create',
      nowSeconds,
    });

    const result = await verifyEd25519ServiceToken({
      token,
      publicKeyPem: Buffer.from(publicKeyPem, 'utf8').toString('base64'),
      expectedAudience: 'payment',
      requiredScope: 'payments:create',
      currentDate: new Date(nowSeconds * 1000),
    });

    expect(result.valid).toBe(true);
    expect(result.payload.iss).toBe(SERVICE_TOKEN_ISSUER);
    expect(result.payload.aud).toBe('payment');
    expect(result.payload.scope).toBe('payments:create');
    expect(result.payload.exp - result.payload.iat).toBe(SERVICE_TOKEN_TTL_SECONDS);
    expect(result.payload.jti).toBeTruthy();
  });

  it('từ chối khi sai aud (audience)', async () => {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const token = await signEd25519ServiceToken({
      privateKeyPem,
      aud: 'notification',
      scope: 'payments:create',
      nowSeconds,
    });

    const result = await verifyEd25519ServiceToken({
      token,
      publicKeyPem,
      expectedAudience: 'payment',
      requiredScope: 'payments:create',
      currentDate: new Date(nowSeconds * 1000),
    });

    expect(result.valid).toBe(false);
  });

  it('từ chối khi token hết hạn (> 60 giây)', async () => {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const token = await signEd25519ServiceToken({
      privateKeyPem,
      aud: 'payment',
      scope: 'payments:create',
      nowSeconds,
    });

    const result = await verifyEd25519ServiceToken({
      token,
      publicKeyPem,
      expectedAudience: 'payment',
      requiredScope: 'payments:create',
      currentDate: new Date((nowSeconds + 61) * 1000),
    });

    expect(result.valid).toBe(false);
  });

  it('từ chối khi thiếu scope yêu cầu', async () => {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const token = await signEd25519ServiceToken({
      privateKeyPem,
      aud: 'payment',
      scope: 'payments:read',
      nowSeconds,
    });

    const result = await verifyEd25519ServiceToken({
      token,
      publicKeyPem,
      expectedAudience: 'payment',
      requiredScope: 'payments:refund',
      currentDate: new Date(nowSeconds * 1000),
    });

    expect(result).toEqual({ valid: false, reason: 'insufficient_scope' });
  });

  it('từ chối khi sai iss hoặc sai chữ ký (public key khác)', async () => {
    const nowSeconds = Math.floor(Date.now() / 1000);
    const wrongIssToken = await signEd25519ServiceToken({
      privateKeyPem,
      aud: 'payment',
      scope: 'payments:create',
      iss: 'evil-issuer',
      nowSeconds,
    });

    const wrongIssRes = await verifyEd25519ServiceToken({
      token: wrongIssToken,
      publicKeyPem,
      expectedAudience: 'payment',
      currentDate: new Date(nowSeconds * 1000),
    });
    expect(wrongIssRes.valid).toBe(false);

    const validToken = await signEd25519ServiceToken({
      privateKeyPem,
      aud: 'payment',
      scope: 'payments:create',
      nowSeconds,
    });
    const wrongKeyRes = await verifyEd25519ServiceToken({
      token: validToken,
      publicKeyPem: otherPair.publicKeyPem,
      expectedAudience: 'payment',
      currentDate: new Date(nowSeconds * 1000),
    });
    expect(wrongKeyRes.valid).toBe(false);
  });
});
