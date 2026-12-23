export function createRefreshTokenRepository(db) {
  function assertTransaction() {
    if (db.isTransaction !== true) throw new Error('Thao tác này yêu cầu transaction');
  }
  function transaction(callback) {
    return db.transaction((trx) => callback(createRefreshTokenRepository(trx)));
  }
  function findByHash(tokenHash) {
    assertTransaction();
    return db('refresh_tokens').where({ tokenHash }).first();
  }
  function findByHashForUpdate(tokenHash) {
    assertTransaction();
    return db('refresh_tokens').where({ tokenHash }).forUpdate().first();
  }
  function findUserForUpdate(userId) {
    assertTransaction();
    return db('users').where({ id: userId }).forUpdate().first();
  }
  async function insert(data) {
    assertTransaction();
    const [token] = await db('refresh_tokens').insert(data).returning(['id']);
    return token;
  }
  async function markReplaced({ id, replacedBy, revokedAt }) {
    assertTransaction();
    await db('refresh_tokens')
      .where({ id })
      .update({ revokedAt, replacedBy, updatedAt: revokedAt });
  }
  function revoke(query, revokedAt) {
    assertTransaction();
    return query.update({
      revokedAt: db.raw('COALESCE(??, ?)', ['revokedAt', revokedAt]),
      updatedAt: revokedAt,
    });
  }
  async function revokeFamily(familyId, revokedAt) {
    assertTransaction();
    const owner = await db('refresh_tokens').where({ familyId }).select('userId').first();
    if (owner) await findUserForUpdate(owner.userId);
    return revoke(db('refresh_tokens').where({ familyId }), revokedAt);
  }
  async function revokeAllForUser(userId, revokedAt) {
    // Use the same user lock as rotation so a new session cannot escape revocation.
    await findUserForUpdate(userId);
    return revoke(db('refresh_tokens').where({ userId }), revokedAt);
  }
  return {
    transaction,
    findByHash,
    findByHashForUpdate,
    findUserForUpdate,
    insert,
    markReplaced,
    revokeFamily,
    revokeAllForUser,
  };
}
