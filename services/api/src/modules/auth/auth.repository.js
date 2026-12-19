import { AppError } from '../../utils/app-error.js';

export function createAuthRepository(db) {
  function assertTransaction() {
    if (db.isTransaction !== true) {
      throw new Error('Thao tác này yêu cầu transaction');
    }
  }

  function findUserByEmail(email) {
    return db('users')
      .where({ email })
      .first();
  }

  function transaction(callback) {
    return db.transaction(async (trx) =>
      callback(createAuthRepository(trx)),
    );
  }

  function findUserByEmailForUpdate(email) {
    assertTransaction();

    return db('users')
      .where({ email })
      .forUpdate()
      .first();
  }

  function findUserTokenByHashForUpdate(tokenHash) {
    assertTransaction();

    return db('user_tokens')
      .where({ tokenHash })
      .forUpdate()
      .first();
  }

  async function createUserToken(data) {
    assertTransaction();

    await db('user_tokens').insert(data);
  }

  async function createUserWithVerificationToken({
    user,
    verificationToken,
  }) {
    return db.transaction(async (trx) => {
      const [createdUser] = await trx('users')
        .insert(user)
        .onConflict('email')
        .ignore()
        .returning('*');

      if (!createdUser) {
        throw new AppError(
          'EMAIL_TAKEN',
          409,
          'Email đã được sử dụng',
        );
      }

      const transactionRepository = createAuthRepository(trx);

      await transactionRepository.createUserToken({
        ...verificationToken,
        userId: createdUser.id,
      });

      return createdUser;
    });
  }

  async function markEmailVerified({
    userId,
    tokenId,
    verifiedAt,
  }) {
    assertTransaction();

    const updatedTokens = await db('user_tokens')
      .where({
        id: tokenId,
        userId,
        purpose: 'email_verification',
      })
      .whereNull('usedAt')
      .where('expiresAt', '>', verifiedAt)
      .update({ usedAt: verifiedAt })
      .returning('id');

    if (updatedTokens.length !== 1) {
      throw new AppError(
        'INVALID_TOKEN',
        401,
        'Mã xác thực không hợp lệ',
      );
    }

    const updatedUsers = await db('users')
      .where({ id: userId })
      .update({
        emailVerifiedAt: verifiedAt,
        status: db.raw(
          'CASE WHEN ?? = ? THEN ? ELSE ?? END',
          ['status', 'pending_verification', 'active', 'status'],
        ),
      })
      .returning('id');

    if (updatedUsers.length !== 1) {
      throw new AppError(
        'INVALID_TOKEN',
        401,
        'Mã xác thực không hợp lệ',
      );
    }
  }

  return {
    findUserByEmail,
    transaction,
    findUserByEmailForUpdate,
    findUserTokenByHashForUpdate,
    createUserToken,
    createUserWithVerificationToken,
    markEmailVerified,
  };
}