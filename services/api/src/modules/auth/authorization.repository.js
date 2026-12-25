export function createAuthorizationRepository(db) {
  function findUserForAuth(userId) {
    return db('users')
      .select(['id', 'role', 'cinemaId', 'status', 'lockedUntil', 'emailVerifiedAt'])
      .where({ id: userId })
      .first();
  }
  return { findUserForAuth };
}
