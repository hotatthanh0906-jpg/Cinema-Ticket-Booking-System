import { createRefreshTokenRepository } from './refresh-token.repository.js';

export function createPasswordRepository(db) {
  const refreshRepository = createRefreshTokenRepository(db);
  function assertTransaction() {
    if (db.isTransaction !== true) throw new Error('Thao tác này yêu cầu transaction');
  }
  function transaction(callback) {
    return db.transaction((trx) => callback(createPasswordRepository(trx)));
  }
  function findUserByEmailForUpdate(email) {
    assertTransaction();
    return db('users').where({ email }).forUpdate().first();
  }
  function findUserTokenByHash(tokenHash) {
    assertTransaction();
    return db('user_tokens').where({ tokenHash }).first();
  }
  function findUserTokenByHashForUpdate(tokenHash) {
    assertTransaction();
    return db('user_tokens').where({ tokenHash }).forUpdate().first();
  }
  async function insertResetToken(data) {
    assertTransaction();
    await db('user_tokens').insert({ ...data, purpose: 'password_reset' });
  }
  async function updateLoginState(userId, { failedLoginCount, lockedUntil, updatedAt }) {
    assertTransaction();
    const [user] = await db('users')
      .where({ id: userId })
      .update({ failedLoginCount, lockedUntil, updatedAt })
      .returning('*');
    return user;
  }
  async function updatePassword(userId, passwordHash, changedAt) {
    assertTransaction();
    await db('users')
      .where({ id: userId })
      .update({ passwordHash, failedLoginCount: 0, lockedUntil: null, updatedAt: changedAt });
  }
  function markResetTokensUsed(userId, usedAt) {
    assertTransaction();
    return db('user_tokens')
      .where({ userId, purpose: 'password_reset' })
      .whereNull('usedAt')
      .update({ usedAt, updatedAt: usedAt });
  }
  return {
    transaction,
    findUserByEmailForUpdate,
    findUserTokenByHash,
    findUserTokenByHashForUpdate,
    insertResetToken,
    updateLoginState,
    updatePassword,
    markResetTokensUsed,
    findUserForUpdate: refreshRepository.findUserForUpdate,
    findRefreshByHash: refreshRepository.findByHash,
    findRefreshByHashForUpdate: refreshRepository.findByHashForUpdate,
    revokeFamily: refreshRepository.revokeFamily,
    revokeAllForUser: refreshRepository.revokeAllForUser,
  };
}
