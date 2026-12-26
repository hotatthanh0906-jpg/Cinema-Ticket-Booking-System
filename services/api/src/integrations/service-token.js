import { signEd25519ServiceToken } from '@cinema/shared/service-auth';

/**
 * Tạo signer cho token dịch vụ Ed25519 (dùng để inject khi test hoặc cấu hình tùy chỉnh).
 */
export function createServiceTokenSigner({
  getPrivateKey = () => process.env.SERVICE_TOKEN_PRIVATE_KEY || '',
} = {}) {
  return async function signServiceToken({ aud, scope, ttlSeconds, nowSeconds }) {
    const privateKeyPem = getPrivateKey();
    if (!privateKeyPem) {
      throw new Error('SERVICE_TOKEN_PRIVATE_KEY chưa được cấu hình');
    }

    return signEd25519ServiceToken({
      privateKeyPem,
      aud,
      scope,
      ttlSeconds,
      nowSeconds,
    });
  };
}

/**
 * Ký JWT Ed25519 hạn 60 giây cho lời gọi từ Core tới Payment / Notification.
 * Chữ ký chuẩn theo docs/ai/interfaces.md: `signServiceToken({ aud, scope })`.
 */
export const signServiceToken = createServiceTokenSigner();
