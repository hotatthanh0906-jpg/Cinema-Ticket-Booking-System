import { randomUUID } from 'node:crypto';
import { AppError } from '../../utils/app-error.js';
import { signAccessToken } from '../../utils/access-token.js';
import { generateOpaqueToken, hashOpaqueToken } from '../../utils/opaque-token.js';
import { refreshTokenValueSchema } from './schema.js';

export function createRefreshTokenService({
  repository,
  jwtConfig,
  refreshTokenTtlDays,
  now = () => new Date(),
}) {
  function assertActiveUser(user, checkedAt) {
    if (!user) throw new AppError('INVALID_TOKEN', 401, 'Phiên đăng nhập không hợp lệ');
    if (
      user.status === 'locked' ||
      (user.lockedUntil != null && new Date(user.lockedUntil) > checkedAt)
    ) {
      throw new AppError('ACCOUNT_LOCKED', 403, 'Tài khoản đang bị khóa');
    }
    if (user.status !== 'active' || user.emailVerifiedAt == null) {
      throw new AppError('EMAIL_NOT_VERIFIED', 403, 'Vui lòng xác thực email trước khi đăng nhập');
    }
  }
  async function insertSession(trx, { userId, familyId, createdIp, userAgent }, issuedAt) {
    const token = generateOpaqueToken();
    const expiresAt = new Date(issuedAt.getTime() + refreshTokenTtlDays * 24 * 60 * 60 * 1000);
    const { id } = await trx.insert({
      userId,
      familyId,
      tokenHash: hashOpaqueToken(token),
      expiresAt,
      createdIp: createdIp ?? null,
      userAgent: userAgent ?? null,
    });
    return { id, token, expiresAt };
  }
  async function createRefreshSession(
    { userId, createdIp, userAgent },
    { expectedPasswordHash } = {},
  ) {
    return repository.transaction(async (trx) => {
      const user = await trx.findUserForUpdate(userId);
      const issuedAt = now();
      assertActiveUser(user, issuedAt);
      if (expectedPasswordHash !== undefined && user.passwordHash !== expectedPasswordHash) {
        throw new AppError('INVALID_CREDENTIALS', 401, 'Email hoặc mật khẩu không đúng');
      }
      const { token, expiresAt } = await insertSession(
        trx,
        { userId, familyId: randomUUID(), createdIp, userAgent },
        issuedAt,
      );
      return { token, expiresAt };
    });
  }
  async function refresh(token, { createdIp, userAgent } = {}) {
    if (token == null) throw new AppError('UNAUTHENTICATED', 401, 'Vui lòng đăng nhập');
    if (!refreshTokenValueSchema.safeParse(token).success)
      throw new AppError('INVALID_TOKEN', 401, 'Phiên đăng nhập không hợp lệ');
    const tokenHash = hashOpaqueToken(token);
    const result = await repository.transaction(async (trx) => {
      const candidate = await trx.findByHash(tokenHash);
      if (!candidate) throw new AppError('INVALID_TOKEN', 401, 'Phiên đăng nhập không hợp lệ');
      // Always lock user before token. This serializes descendants as well as the
      // same token, so family revocation cannot miss a concurrently rotated child.
      const user = await trx.findUserForUpdate(candidate.userId);
      const current = await trx.findByHashForUpdate(tokenHash);
      if (!current) throw new AppError('INVALID_TOKEN', 401, 'Phiên đăng nhập không hợp lệ');
      const checkedAt = now();
      if (current.revokedAt != null) {
        await trx.revokeFamily(current.familyId, checkedAt);
        // Returning an outcome commits revocation; throwing here would roll it back.
        return { reused: true };
      }
      if (new Date(current.expiresAt) <= checkedAt)
        throw new AppError('TOKEN_EXPIRED', 401, 'Phiên đăng nhập đã hết hạn');
      assertActiveUser(user, checkedAt);
      const accessToken = await signAccessToken(user, jwtConfig);
      const next = await insertSession(
        trx,
        { userId: user.id, familyId: current.familyId, createdIp, userAgent },
        checkedAt,
      );
      await trx.markReplaced({ id: current.id, replacedBy: next.id, revokedAt: checkedAt });
      return {
        accessToken,
        expiresIn: jwtConfig.accessTokenTtlSeconds,
        user: {
          id: user.id,
          email: user.email,
          fullName: user.fullName,
          role: user.role,
          cinemaId: user.cinemaId ?? null,
        },
        refreshSession: { token: next.token, expiresAt: next.expiresAt },
      };
    });
    if (result.reused)
      throw new AppError(
        'REFRESH_REUSED',
        401,
        'Phiên đăng nhập đã được sử dụng lại, vui lòng đăng nhập',
      );
    return result;
  }
  return { createRefreshSession, refresh };
}
