import { PASSWORD_RESET_TTL_SECONDS } from '@cinema/shared/auth';
import { AppError } from '../../utils/app-error.js';
import { generateOpaqueToken, hashOpaqueToken } from '../../utils/opaque-token.js';
import { hashPassword, verifyPassword } from '../../utils/password.js';
import { refreshTokenValueSchema } from './schema.js';

export function createPasswordService({
  repository,
  sendPasswordReset,
  webBaseUrl,
  logger,
  now = () => new Date(),
}) {
  if (typeof sendPasswordReset !== 'function')
    throw new Error('Chưa cấu hình gửi email đặt lại mật khẩu');
  const resetPage = new URL('/reset-password', webBaseUrl);
  function assertNotAdminLocked(user) {
    if (user.status === 'locked')
      throw new AppError('ACCOUNT_LOCKED', 403, 'Tài khoản đang bị khóa');
  }
  async function forgotPassword({ email }, { requestId } = {}) {
    const reset = await repository.transaction(async (trx) => {
      const user = await trx.findUserByEmailForUpdate(email);
      if (!user || user.status === 'locked') return null;
      const token = generateOpaqueToken();
      const expiresAt = new Date(now().getTime() + PASSWORD_RESET_TTL_SECONDS * 1000);
      await trx.insertResetToken({ userId: user.id, tokenHash: hashOpaqueToken(token), expiresAt });
      return { user, token };
    });
    if (!reset) return;
    const resetUrl = new URL(resetPage);
    resetUrl.searchParams.set('token', reset.token);
    try {
      await sendPasswordReset(
        { to: reset.user.email, fullName: reset.user.fullName, resetUrl: resetUrl.toString() },
        { requestId },
      );
    } catch {
      logger.warn(
        { requestId, event: 'password_reset_email_failed' },
        'Chưa gửi được email đặt lại mật khẩu',
      );
    }
  }
  async function applyPassword(trx, userId, newPassword, changedAt) {
    const passwordHash = await hashPassword(newPassword);
    await trx.updatePassword(userId, passwordHash, changedAt);
    await trx.markResetTokensUsed(userId, changedAt);
    await trx.revokeAllForUser(userId, changedAt);
  }
  async function resetPassword({ token, newPassword }) {
    const tokenHash = hashOpaqueToken(token);
    await repository.transaction(async (trx) => {
      const candidate = await trx.findUserTokenByHash(tokenHash);
      if (!candidate || candidate.purpose !== 'password_reset') {
        throw new AppError('INVALID_TOKEN', 401, 'Mã đặt lại mật khẩu không hợp lệ');
      }
      // Lock the user first, even for different reset tokens of the same user.
      const user = await trx.findUserForUpdate(candidate.userId);
      const current = await trx.findUserTokenByHashForUpdate(tokenHash);
      if (
        !user ||
        !current ||
        current.userId !== user.id ||
        current.purpose !== 'password_reset' ||
        current.usedAt != null
      ) {
        throw new AppError('INVALID_TOKEN', 401, 'Mã đặt lại mật khẩu không hợp lệ');
      }
      const checkedAt = now();
      if (new Date(current.expiresAt) <= checkedAt)
        throw new AppError('TOKEN_EXPIRED', 401, 'Mã đặt lại mật khẩu đã hết hạn');
      assertNotAdminLocked(user);
      await applyPassword(trx, user.id, newPassword, checkedAt);
    });
  }
  async function changePassword(userId, { currentPassword, newPassword }) {
    await repository.transaction(async (trx) => {
      const user = await trx.findUserForUpdate(userId);
      if (!user) throw new AppError('UNAUTHENTICATED', 401, 'Vui lòng đăng nhập');
      assertNotAdminLocked(user);
      if (user.status !== 'active' || user.emailVerifiedAt == null)
        throw new AppError(
          'EMAIL_NOT_VERIFIED',
          403,
          'Vui lòng xác thực email trước khi đăng nhập',
        );
      if (!(await verifyPassword(currentPassword, user.passwordHash)))
        throw new AppError('INVALID_CREDENTIALS', 401, 'Mật khẩu hiện tại không đúng');
      await applyPassword(trx, user.id, newPassword, now());
    });
  }
  async function logout(token) {
    if (!refreshTokenValueSchema.safeParse(token).success) return;
    const tokenHash = hashOpaqueToken(token);
    await repository.transaction(async (trx) => {
      const candidate = await trx.findRefreshByHash(tokenHash);
      if (!candidate) return;
      await trx.findUserForUpdate(candidate.userId);
      const current = await trx.findRefreshByHashForUpdate(tokenHash);
      if (current) await trx.revokeFamily(current.familyId, now());
    });
  }
  return { forgotPassword, resetPassword, changePassword, logout };
}
