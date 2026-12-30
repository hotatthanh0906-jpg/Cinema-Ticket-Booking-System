import { createRefreshTokenRepository } from '../auth/refresh-token.repository.js';

const PROFILE_COLUMNS = ['id', 'email', 'fullName', 'phone', 'role', 'cinemaId'];
const ADMIN_COLUMNS = [
  'id',
  'email',
  'fullName',
  'role',
  'cinemaId',
  'status',
  'emailVerifiedAt',
  'createdAt',
];
const SORT_COLUMNS = { createdAt: 'createdAt', fullName: 'fullName', email: 'email' };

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

  function assertTransaction() {
    if (db.isTransaction !== true) throw new Error('Thao tác này yêu cầu transaction');
  }
  function transaction(callback) {
    return db.transaction((trx) => callback(createUsersRepository(trx)));
  }
  async function listUsers({ q, role, status, page, pageSize, sort }) {
    const query = db('users');
    if (role) query.where({ role });
    if (status) query.where({ status });
    if (q) {
      const pattern = `%${q.replace(/[\\%_]/g, '\\$&')}%`;
      query.where((builder) =>
        builder.whereILike('email', pattern).orWhereILike('fullName', pattern),
      );
    }
    const [column, direction] = sort.split(':');
    if (!Object.hasOwn(SORT_COLUMNS, column) || !['asc', 'desc'].includes(direction))
      throw new Error('Sort không hợp lệ');
    const count = await query.clone().count({ total: 'id' }).first();
    const data = await query
      .clone()
      .select(ADMIN_COLUMNS)
      .orderBy(SORT_COLUMNS[column], direction)
      .orderBy('id')
      .limit(pageSize)
      .offset((page - 1) * pageSize);
    return { data, total: Number(count.total) };
  }
  async function lockActiveAdmins() {
    assertTransaction();
    // Serialize admin membership changes before row locks so concurrent promotions
    // cannot change the active-admin set midway through the last-admin check.
    await db.raw('SELECT pg_advisory_xact_lock(?, ?)', [1735289200, 6501]);
    return db('users')
      .select(['id', 'role', 'status', 'emailVerifiedAt', 'lockedUntil'])
      .where({ role: 'admin', status: 'active' })
      .orderBy('id')
      .forUpdate();
  }
  function findUserForUpdate(userId) {
    assertTransaction();
    return db('users')
      .select([...ADMIN_COLUMNS, 'lockedUntil'])
      .where({ id: userId })
      .forUpdate()
      .first();
  }
  function findCinema(cinemaId) {
    assertTransaction();
    return db('cinemas').select('id').where({ id: cinemaId }).first();
  }
  async function insertUser(input) {
    assertTransaction();
    const [user] = await db('users').insert(input).returning(ADMIN_COLUMNS);
    return user;
  }
  async function updateUser(userId, input) {
    assertTransaction();
    const [user] = await db('users').where({ id: userId }).update(input).returning(ADMIN_COLUMNS);
    return user;
  }
  function revokeAllForUser(userId, revokedAt) {
    assertTransaction();
    return createRefreshTokenRepository(db).revokeAllForUser(userId, revokedAt);
  }
  function deleteUser(userId) {
    assertTransaction();
    // Foreign keys protect business history, including concurrent new references.
    // Only the account's verification/reset and refresh tokens cascade.
    return db('users').where({ id: userId }).delete();
  }
  return {
    findProfile,
    updateProfile,
    transaction,
    listUsers,
    lockActiveAdmins,
    findUserForUpdate,
    findCinema,
    insertUser,
    updateUser,
    revokeAllForUser,
    deleteUser,
  };
}
