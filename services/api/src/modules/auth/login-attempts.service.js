import { ACCOUNT_LOCK_SECONDS, MAX_FAILED_LOGIN_ATTEMPTS } from '@cinema/shared/auth';
import { AppError } from '../../utils/app-error.js';

export function createLoginAttemptsService({ repository, now = () => new Date() }) {
  function isLocked(user, checkedAt) {
    return (
      user.status === 'locked' ||
      (user.lockedUntil != null && new Date(user.lockedUntil) > checkedAt)
    );
  }
  async function recordFailure(userId) {
    const result = await repository.transaction(async (trx) => {
      const user = await trx.findUserForUpdate(userId);
      if (!user) return { locked: false };
      const checkedAt = now();
      if (isLocked(user, checkedAt)) return { locked: true };
      const expiredLock = user.lockedUntil != null && new Date(user.lockedUntil) <= checkedAt;
      const failedLoginCount = (expiredLock ? 0 : user.failedLoginCount) + 1;
      const locked = failedLoginCount >= MAX_FAILED_LOGIN_ATTEMPTS;
      const lockedUntil = locked
        ? new Date(checkedAt.getTime() + ACCOUNT_LOCK_SECONDS * 1000)
        : null;
      await trx.updateLoginState(userId, { failedLoginCount, lockedUntil, updatedAt: checkedAt });
      if (locked) await trx.revokeAllForUser(userId, checkedAt);
      return { locked };
    });
    // Commit the counter, lock and revocation before reporting the business error.
    if (result.locked) throw new AppError('ACCOUNT_LOCKED', 403, 'Tài khoản đang bị khóa');
  }
  async function recordSuccess(userId) {
    return repository.transaction(async (trx) => {
      const user = await trx.findUserForUpdate(userId);
      if (!user) throw new AppError('INVALID_CREDENTIALS', 401, 'Email hoặc mật khẩu không đúng');
      const checkedAt = now();
      // A fifth failure may have committed while bcrypt checked an older snapshot.
      if (isLocked(user, checkedAt))
        throw new AppError('ACCOUNT_LOCKED', 403, 'Tài khoản đang bị khóa');
      return trx.updateLoginState(userId, {
        failedLoginCount: 0,
        lockedUntil: null,
        updatedAt: checkedAt,
      });
    });
  }
  return { recordFailure, recordSuccess };
}
