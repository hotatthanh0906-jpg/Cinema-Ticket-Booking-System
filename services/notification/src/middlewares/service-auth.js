import { timingSafeCompare, verifyEd25519ServiceToken } from '@cinema/shared/service-auth';
import { AppError } from '../utils/app-error.js';

function extractBearerToken(authHeader) {
  if (typeof authHeader !== 'string') {
    return null;
  }
  const match = authHeader.match(/^Bearer\s+(.+)$/i);
  return match ? match[1].trim() : null;
}

/**
 * Middleware xác thực lời gọi server-to-server từ Core tới Notification:
 * kiểm tra X-API-Key bằng `timingSafeEqual` và JWT Ed25519 (chữ ký, iss, aud, exp, scope).
 */
export function createServiceAuthMiddleware({
  getApiKey = () => process.env.NOTIFICATION_API_KEY || '',
  getPublicKey = () => process.env.SERVICE_TOKEN_PUBLIC_KEY || '',
  getAudience = () => process.env.SERVICE_TOKEN_AUDIENCE || 'notification',
} = {}) {
  return function requireServiceAuth(requiredScope) {
    return async function serviceAuthMiddleware(req, _res, next) {
      const providedApiKey = req.header('X-API-Key');
      if (!timingSafeCompare(providedApiKey, getApiKey())) {
        return next(new AppError('UNAUTHENTICATED', 401, 'API key dịch vụ không hợp lệ'));
      }

      const token = extractBearerToken(req.header('Authorization'));
      const verification = await verifyEd25519ServiceToken({
        token,
        publicKeyPem: getPublicKey(),
        expectedAudience: getAudience(),
        requiredScope,
      });

      if (!verification.valid) {
        return next(
          new AppError('INVALID_TOKEN', 401, 'Token dịch vụ không hợp lệ hoặc thiếu quyền'),
        );
      }

      req.serviceAuth = verification.payload;
      return next();
    };
  };
}
