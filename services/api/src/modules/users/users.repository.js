const PROFILE_COLUMNS = ['id', 'email', 'fullName', 'phone', 'role', 'cinemaId'];

export function createUsersRepository(db) {
  function findProfile(userId) {
    return db('users').select(PROFILE_COLUMNS).where({ id: userId }).first();
  }

  async function updateProfile(userId, input) {
    const changes = { updatedAt: db.fn.now() };
    if (Object.hasOwn(input, 'fullName')) changes.fullName = input.fullName;
    // A supplied empty phone parses to undefined; omission must preserve the old value.
    if (Object.hasOwn(input, 'phone')) changes.phone = input.phone ?? null;
    const [profile] = await db('users')
      .where({ id: userId })
      .update(changes)
      .returning(PROFILE_COLUMNS);
    return profile;
  }

  return { findProfile, updateProfile };
}
