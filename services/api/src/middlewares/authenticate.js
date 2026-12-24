import { authenticatedUserSchema } from '@cinema/shared/auth';
import { AppError } from '../utils/app-error.js';
import { verifyAccessToken } from '../utils/access-token.js';

function invalidToken() {
  return new AppError('INVALID_TOKEN', 401, 'Token không hợp lệ');
}

function buildAuthenticate(
  { jwtConfig, repository, allowTemporaryLock = false, now = () => new Date() },
  optional,
) {
  if (
    !jwtConfig ||
    typeof repository?.findUserForAuth !== 'function' ||
    typeof now !== 'function' ||
    typeof allowTemporaryLock !== 'boolean'
  ) {
    throw new Error('Chưa cấu hình middleware authenticate hợp lệ');
  }
  return async function authenticate(req, _res, next) {
    // Never inherit a user/scope left by an upstream stub or earlier middleware.
    req.user = undefined;
    req.cinemaScope = undefined;
    try {
      const header = req.get('Authorization');
      if (header === undefined) {
        if (optional) return next();
        throw new AppError('UNAUTHENTICATED', 401, 'Vui lòng đăng nhập');
      }
      const match = typeof header === 'string' && /^Bearer +([^\s,]+)$/i.exec(header);
      if (!match) throw invalidToken();
      const claims = await verifyAccessToken(match[1], jwtConfig);
      const account = await repository.findUserForAuth(claims.id);
      const parsed = authenticatedUserSchema.safeParse(account);
      if (!parsed.success) throw invalidToken();
      const user = {
        id: parsed.data.id.toLowerCase(),
        role: parsed.data.role,
        cinemaId: parsed.data.cinemaId?.toLowerCase() ?? null,
      };
      if (user.id !== claims.id.toLowerCase()) throw invalidToken();
      const lockTime = account.lockedUntil == null ? null : new Date(account.lockedUntil).getTime();
      if (lockTime !== null && !Number.isFinite(lockTime)) throw invalidToken();
      if (
        account.status === 'locked' ||
        (!allowTemporaryLock && lockTime !== null && lockTime > now().getTime())
      ) {
        throw new AppError('ACCOUNT_LOCKED', 403, 'Tài khoản đang bị khóa');
      }
      if (account.status !== 'active' || account.emailVerifiedAt == null) {
        throw new AppError(
          'EMAIL_NOT_VERIFIED',
          403,
          'Vui lòng xác thực email trước khi đăng nhập',
        );
      }
      if (user.role !== claims.role || user.cinemaId !== (claims.cinemaId?.toLowerCase() ?? null))
        throw invalidToken();
      req.user = user;
      return next();
    } catch (error) {
      // DB failures stay server failures; only JWT verification maps JWT errors.
      return next(error);
    }
  };
}

export function createAuthenticate(options) {
  return buildAuthenticate(options, false);
}
export function createOptionalAuthenticate(options) {
  return buildAuthenticate(options, true);
}
