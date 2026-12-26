import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { verifyEd25519ServiceToken } from '@cinema/shared/service-auth';
import { createServiceTokenSigner } from '../../src/integrations/service-token.js';

describe('Core service-token integration', () => {
  it('ký được JWT Ed25519 hợp lệ với iss=cinema-core, aud, scope và hạn 60 giây', async () => {
    const { publicKey, privateKey } = crypto.generateKeyPairSync('ed25519');
    const privatePemB64 = Buffer.from(
      privateKey.export({ type: 'pkcs8', format: 'pem' }),
      'utf8',
    ).toString('base64');
    const publicPemB64 = Buffer.from(
      publicKey.export({ type: 'spki', format: 'pem' }),
      'utf8',
    ).toString('base64');

    const signServiceToken = createServiceTokenSigner({
      getPrivateKey: () => privatePemB64,
    });

    const token = await signServiceToken({ aud: 'payment', scope: 'payments:create' });
    const verified = await verifyEd25519ServiceToken({
      token,
      publicKeyPem: publicPemB64,
      expectedAudience: 'payment',
      requiredScope: 'payments:create',
    });

    expect(verified.valid).toBe(true);
    expect(verified.payload.exp - verified.payload.iat).toBe(60);
  });

  it('ném lỗi rõ ràng khi chưa cấu hình SERVICE_TOKEN_PRIVATE_KEY', async () => {
    const signServiceToken = createServiceTokenSigner({ getPrivateKey: () => '' });
    await expect(signServiceToken({ aud: 'payment', scope: 'payments:create' })).rejects.toThrow(
      /SERVICE_TOKEN_PRIVATE_KEY/,
    );
  });
});
