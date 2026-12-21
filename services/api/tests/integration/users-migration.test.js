import { randomUUID } from 'node:crypto';
import knex from 'knex';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { up as upCinemas } from '../../migrations/001_cinemas.js';
import { down, up } from '../../migrations/002_users.js';

let db;
let trx;
let schema;

beforeAll(() => {
  const connection = process.env.TEST_DATABASE_URL;
  let databaseName;
  try {
    databaseName = new URL(connection).pathname;
  } catch {
    // Never include a potentially secret connection string in the error.
  }
  if (databaseName !== '/cinema_core_test') {
    throw new Error('Set TEST_DATABASE_URL to the cinema_core_test database.');
  }
  db = knex({ client: 'pg', connection });
});

beforeEach(async () => {
  trx = await db.transaction();
  schema = `users_test_${randomUUID().replaceAll('-', '')}`;
  await trx.schema.createSchema(schema);
  // Public provides citext; all test tables and their foreign keys live in our schema.
  await trx.raw('SET LOCAL search_path TO ??, public', [schema]);
  await upCinemas(trx);
  await up(trx);
});

afterEach(async () => {
  await trx?.rollback();
  trx = undefined;
});

afterAll(async () => {
  await db?.destroy();
});

function userData(overrides = {}) {
  return {
    email: `${randomUUID()}@example.test`,
    password_hash: 'test-only-password-hash',
    full_name: 'Người dùng kiểm thử',
    status: 'pending_verification',
    ...overrides,
  };
}

async function createUser(overrides) {
  const [user] = await trx('users').insert(userData(overrides)).returning('*');
  return user;
}

function tokenData(table, userId, overrides = {}) {
  return {
    user_id: userId,
    token_hash: `test-only-token-hash-${randomUUID()}`,
    expires_at: new Date('2030-01-01T00:00:00Z'),
    ...(table === 'user_tokens' ? { purpose: 'email_verification' } : { family_id: randomUUID() }),
    ...overrides,
  };
}

it('creates a customer with defaults and optional contact/session fields left null', async () => {
  const user = await createUser();
  expect(user).toMatchObject({
    role: 'customer',
    failed_login_count: 0,
    status: 'pending_verification',
    phone: null,
    cinema_id: null,
    locked_until: null,
    email_verified_at: null,
    created_at: expect.any(Date),
    updated_at: expect.any(Date),
  });
  expect(user.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
});

const requiredColumns = [
  ...[
    'id',
    'email',
    'password_hash',
    'full_name',
    'role',
    'status',
    'failed_login_count',
    'created_at',
    'updated_at',
  ].map((column) => ['users', column]),
  ...['id', 'user_id', 'purpose', 'token_hash', 'expires_at', 'created_at', 'updated_at'].map(
    (column) => ['user_tokens', column],
  ),
  ...['id', 'user_id', 'family_id', 'token_hash', 'expires_at', 'created_at', 'updated_at'].map(
    (column) => ['refresh_tokens', column],
  ),
];

it.each(requiredColumns)(
  'rejects explicit NULL for %s.%s even with defaults or CHECKs',
  async (table, column) => {
    let data;
    if (table === 'users') {
      data = userData({ [column]: null });
    } else {
      const user = await createUser();
      data = tokenData(table, user.id, { [column]: null });
    }
    await expect(trx(table).insert(data)).rejects.toMatchObject({ code: '23502', column });
  },
);

it('defaults an omitted account status to pending_verification', async () => {
  const data = userData();
  delete data.status;
  const [user] = await trx('users').insert(data).returning('*');
  expect(user).toMatchObject({
    status: 'pending_verification',
    email_verified_at: null,
  });
});

it.each(['customer', 'admin'])('allows %s without a cinema', async (role) => {
  const user = await createUser({ role });
  expect(user.cinema_id).toBeNull();
});

it.each(['staff', 'manager'])('allows %s with an existing cinema', async (role) => {
  const [cinema] = await trx('cinemas').insert({ name: 'Rạp kiểm thử' }).returning('id');
  const user = await createUser({ role, cinema_id: cinema.id });
  expect(user.cinema_id).toBe(cinema.id);
});

it.each(['staff', 'manager'])('rejects %s without a cinema', async (role) => {
  await expect(trx('users').insert(userData({ role }))).rejects.toMatchObject({
    code: '23514',
    constraint: 'users_role_cinema_check',
  });
});

it.each(['customer', 'admin'])('rejects a cinema assigned to %s', async (role) => {
  const [cinema] = await trx('cinemas').insert({ name: 'Rạp kiểm thử' }).returning('id');
  await expect(trx('users').insert(userData({ role, cinema_id: cinema.id }))).rejects.toMatchObject(
    {
      code: '23514',
      constraint: 'users_role_cinema_check',
    },
  );
});

it('rejects an unknown cinema', async () => {
  await expect(
    trx('users').insert(userData({ role: 'staff', cinema_id: randomUUID() })),
  ).rejects.toMatchObject({ code: '23503' });
});

it.each([
  ['role', 'guest', 'users_role_check'],
  ['status', 'unknown', 'users_status_check'],
])('rejects invalid %s values', async (column, value, constraint) => {
  await expect(trx('users').insert(userData({ [column]: value }))).rejects.toMatchObject({
    code: '23514',
    constraint,
  });
});

it.each(['pending_verification', 'active', 'locked'])(
  'accepts account status %s',
  async (status) => {
    expect((await createUser({ status })).status).toBe(status);
  },
);

it('rejects duplicate emails without regard to case', async () => {
  await createUser({ email: 'Student@Example.test' });
  await expect(
    trx('users').insert(userData({ email: 'student@example.test' })),
  ).rejects.toMatchObject({ code: '23505' });
});

it.each(['email_verification', 'password_reset'])('accepts token purpose %s', async (purpose) => {
  const user = await createUser();
  const [token] = await trx('user_tokens')
    .insert(tokenData('user_tokens', user.id, { purpose }))
    .returning('*');
  expect(token).toMatchObject({
    purpose,
    user_id: user.id,
    used_at: null,
    created_at: expect.any(Date),
    updated_at: expect.any(Date),
  });
});

it('rejects an unknown token purpose', async () => {
  const user = await createUser();
  await expect(
    trx('user_tokens').insert(tokenData('user_tokens', user.id, { purpose: 'unknown' })),
  ).rejects.toMatchObject({ code: '23514', constraint: 'user_tokens_purpose_check' });
});

it.each(['user_tokens', 'refresh_tokens'])(
  '%s rejects a missing referenced user',
  async (table) => {
    await expect(trx(table).insert(tokenData(table, randomUUID()))).rejects.toMatchObject({
      code: '23503',
    });
  },
);

it.each(['user_tokens', 'refresh_tokens'])('%s rejects duplicate token hashes', async (table) => {
  const user = await createUser();
  const data = tokenData(table, user.id);
  await trx(table).insert(data);
  await expect(trx(table).insert(data)).rejects.toMatchObject({ code: '23505' });
});

it('creates a refresh token with nullable revocation and request metadata', async () => {
  const user = await createUser();
  const [token] = await trx('refresh_tokens')
    .insert(tokenData('refresh_tokens', user.id))
    .returning('*');
  expect(token).toMatchObject({
    user_id: user.id,
    revoked_at: null,
    replaced_by: null,
    created_ip: null,
    user_agent: null,
    created_at: expect.any(Date),
    updated_at: expect.any(Date),
  });
});

it('deleting a user cascades to both token tables', async () => {
  const user = await createUser();
  await trx('user_tokens').insert(tokenData('user_tokens', user.id));
  await trx('refresh_tokens').insert(tokenData('refresh_tokens', user.id));
  await trx('users').where({ id: user.id }).delete();
  for (const table of ['user_tokens', 'refresh_tokens']) {
    expect(await trx(table).where({ user_id: user.id })).toEqual([]);
  }
});

it('rolls back the account tables in dependency order and allows migration up again', async () => {
  await createUser();
  await down(trx);
  for (const table of ['users', 'user_tokens', 'refresh_tokens']) {
    expect(await trx.schema.withSchema(schema).hasTable(table)).toBe(false);
  }
  expect(await trx.schema.withSchema(schema).hasTable('cinemas')).toBe(true);
  await up(trx);
  expect((await createUser()).role).toBe('customer');
});
