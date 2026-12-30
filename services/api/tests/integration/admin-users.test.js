import { randomUUID } from 'node:crypto';
import knex from 'knex';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import pino from 'pino';
import { createKnexConfig } from '@cinema/shared/knex-config';
import { createCatalogTestDb } from '../helpers/catalog-test-db.js';
import { JWT_CONFIG } from '../helpers/refresh-fixture.js';
import { up as upCinemas } from '../../migrations/001_cinemas.js';
import { up as upUsers } from '../../migrations/002_users.js';
import { createUsersRepository } from '../../src/modules/users/users.repository.js';
import { createUsersService } from '../../src/modules/users/users.service.js';
import { createAuthorizationRepository } from '../../src/modules/auth/authorization.repository.js';
import { createAuthenticate } from '../../src/middlewares/authenticate.js';
import { signAccessToken } from '../../src/utils/access-token.js';
import { hashOpaqueToken } from '../../src/utils/opaque-token.js';
import { verifyPassword } from '../../src/utils/password.js';
import { createApp } from '../../src/app.js';
import { createServerApp } from '../../src/create-server-app.js';

const schema = `admin_users_${randomUUID().replaceAll('-', '')}`;
let bootstrap, db, service, app, cinemas, admin, admin2;
beforeAll(async () => {
  bootstrap = createCatalogTestDb();
  await bootstrap.schema.createSchema(schema);
  db = knex(
    createKnexConfig({
      connectionString: process.env.TEST_DATABASE_URL,
      dbSchema: schema,
      poolMax: 5,
    }),
  );
  await db.transaction(async (trx) => {
    await trx.raw('SET LOCAL search_path TO ??, public', [schema]);
    await upCinemas(trx);
    await upUsers(trx);
  });
  service = createUsersService({ repository: createUsersRepository(db) });
  app = createApp({
    db,
    logger: pino({ level: 'silent' }),
    usersService: service,
    authenticate: createAuthenticate({
      jwtConfig: JWT_CONFIG,
      repository: createAuthorizationRepository(db),
    }),
  });
});
afterAll(async () => {
  await db?.destroy();
  if (/^admin_users_[a-f0-9]{32}$/.test(schema)) await bootstrap?.schema.dropSchema(schema, true);
  await bootstrap?.destroy();
});
async function user(input = {}) {
  const [row] = await db('users')
    .insert({
      email: `${randomUUID()}@example.test`,
      fullName: 'Người dùng',
      passwordHash: 'test-only-hash',
      role: 'customer',
      status: 'active',
      emailVerifiedAt: new Date(),
      ...input,
    })
    .returning('*');
  return row;
}
beforeEach(async () => {
  cinemas = await db('cinemas')
    .insert([
      { name: 'Rạp A', address: 'A', city: 'HCM' },
      { name: 'Rạp B', address: 'B', city: 'HCM' },
    ])
    .returning('*');
  admin = await user({ role: 'admin', fullName: 'Admin A' });
  admin2 = await user({ role: 'admin', fullName: 'Admin B' });
});
afterEach(async () => {
  await db('refresh_tokens').delete();
  await db('user_tokens').delete();
  await db('users').delete();
  await db('cinemas').delete();
});
async function call(method, path = '', actor = admin, body) {
  const req = request(app)[method](`/api/v1/users${path}`);
  if (actor) req.auth(await signAccessToken(actor, JWT_CONFIG), { type: 'bearer' });
  return body === undefined ? req : req.send(body);
}
const createInput = () => ({
  email: 'newstaff@example.test',
  fullName: 'Nhân viên mới',
  password: 'TestPass123',
  role: 'staff',
  cinemaId: cinemas[0].id,
});

it('factory dùng bởi server.js mount users thật và giữ xác thực/phân quyền', async () => {
  const { app: serverApp } = createServerApp({
    db,
    logger: pino({ level: 'silent' }),
    jwtConfig: JWT_CONFIG,
  });
  const token = await signAccessToken(admin, JWT_CONFIG);
  const list = await request(serverApp).get('/api/v1/users').auth(token, { type: 'bearer' });
  expect(list.status).toBe(200);
  expect(list.body.meta.total).toBe(2);
  expect(list.headers['cache-control']).toBe('no-store');
  const profile = await request(serverApp).get('/api/v1/users/me').auth(token, { type: 'bearer' });
  expect(profile.status).toBe(200);
  expect(profile.body.data.id).toBe(admin.id);
  expect((await request(serverApp).get('/api/v1/users')).status).toBe(401);
  const customer = await user();
  const denied = await request(serverApp)
    .get('/api/v1/users')
    .auth(await signAccessToken(customer, JWT_CONFIG), { type: 'bearer' });
  expect(denied.status).toBe(403);
});

it('GET qua mountRoutes trả DTO/phân trang/no-store và CORS', async () => {
  const res = await call('get', '?pageSize=1&sort=email:asc');
  expect(res.status).toBe(200);
  expect(res.body.meta).toEqual({ page: 1, pageSize: 1, total: 2, totalPages: 2 });
  expect(Object.keys(res.body.data[0]).sort()).toEqual([
    'cinemaId',
    'createdAt',
    'email',
    'emailVerifiedAt',
    'fullName',
    'id',
    'role',
    'status',
  ]);
  expect(res.headers['cache-control']).toBe('no-store');
  expect(res.headers.ratelimit).toBeDefined();
});
it.each(['customer', 'staff', 'manager'])(
  '%s không gọi được các endpoint admin nhưng vẫn đọc /me',
  async (role) => {
    const actor = await user({ role, cinemaId: role === 'customer' ? null : cinemas[0].id });
    for (const [method, path, body] of [
      ['get', '', undefined],
      ['post', '', createInput()],
      ['patch', `/${admin2.id}`, { status: 'locked' }],
      ['delete', `/${admin2.id}`, undefined],
    ]) {
      const res = await call(method, path, actor, body);
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('FORBIDDEN');
    }
    expect((await call('get', '/me', actor)).status).toBe(200);
  },
);
it('guest bị 401', async () => {
  expect((await call('get', '', null)).status).toBe(401);
});
it('tạo staff active, password băm, có Location và không lộ hash', async () => {
  const input = createInput();
  const res = await call('post', '', admin, input);
  expect(res.status).toBe(201);
  expect(res.headers.location).toBe(`/api/v1/users/${res.body.data.id}`);
  expect(res.body.data).toMatchObject({
    email: input.email,
    role: 'staff',
    status: 'active',
    cinemaId: input.cinemaId,
  });
  const stored = await db('users').where({ id: res.body.data.id }).first();
  expect(await verifyPassword(input.password, stored.passwordHash)).toBe(true);
  expect(stored.emailVerifiedAt).toBeTruthy();
  expect(res.body.data.passwordHash).toBeUndefined();
});
it('tạo manager và role–cinema được kiểm tra', async () => {
  expect((await call('post', '', admin, { ...createInput(), role: 'manager' })).status).toBe(201);
  for (const patch of [{ role: 'admin' }, { cinemaId: randomUUID() }, { cinemaId: undefined }]) {
    const res = await call('post', '', admin, { ...createInput(), ...patch });
    expect(res.status).toBe(422);
  }
});
it('email trùng đồng thời chỉ có một create thành công', async () => {
  const responses = await Promise.all([
    call('post', '', admin, createInput()),
    call('post', '', admin2, { ...createInput(), email: 'NEWSTAFF@EXAMPLE.TEST' }),
  ]);
  expect(responses.map((res) => res.status).sort()).toEqual([201, 409]);
  expect(responses.find((res) => res.status === 409).body.error.code).toBe('EMAIL_TAKEN');
});
it('role customer sang staff thiếu rạp bị 422; có rạp thành công', async () => {
  const target = await user();
  const missing = await call('patch', `/${target.id}`, admin, { role: 'staff' });
  expect(missing.status).toBe(422);
  expect(missing.body.error.details[0].field).toBe('cinemaId');
  const ok = await call('patch', `/${target.id}`, admin, {
    role: 'staff',
    cinemaId: cinemas[0].id,
  });
  expect(ok.status).toBe(200);
  expect(ok.body.data.cinemaId).toBe(cinemas[0].id);
});
it('đổi staff–manager giữ rạp; chuyển customer tự xóa rạp', async () => {
  const target = await user({ role: 'staff', cinemaId: cinemas[0].id });
  expect(
    (await call('patch', `/${target.id}`, admin, { role: 'manager' })).body.data.cinemaId,
  ).toBe(cinemas[0].id);
  const res = await call('patch', `/${target.id}`, admin, { role: 'customer' });
  expect(res.status).toBe(200);
  expect(res.body.data.cinemaId).toBeNull();
});
it('customer/admin không được gắn rạp; rạp không tồn tại bị 422', async () => {
  for (const target of [await user(), admin2])
    expect((await call('patch', `/${target.id}`, admin, { cinemaId: cinemas[0].id })).status).toBe(
      422,
    );
  const target = await user({ role: 'manager', cinemaId: cinemas[0].id });
  expect((await call('patch', `/${target.id}`, admin, { cinemaId: randomUUID() })).status).toBe(
    422,
  );
});
it('khóa thu hồi toàn bộ refresh trong cùng transaction và giữ thời điểm thu hồi cũ', async () => {
  const target = await user();
  const previous = new Date(Date.now() - 60_000);
  await db('refresh_tokens').insert(
    [null, previous].map((revokedAt) => ({
      userId: target.id,
      familyId: randomUUID(),
      tokenHash: hashOpaqueToken(randomUUID()),
      expiresAt: new Date(Date.now() + 60_000),
      revokedAt,
    })),
  );
  const res = await call('patch', `/${target.id}`, admin, { status: 'locked' });
  expect(res.status).toBe(200);
  const tokens = await db('refresh_tokens').where({ userId: target.id });
  expect(tokens.every((token) => token.revokedAt)).toBe(true);
  expect(tokens.some((token) => new Date(token.revokedAt).getTime() === previous.getTime())).toBe(
    true,
  );
});
it('pending có thể khóa nhưng không thể mở active để bỏ xác thực', async () => {
  const target = await user({ status: 'pending_verification', emailVerifiedAt: null });
  expect((await call('patch', `/${target.id}`, admin, { status: 'active' })).status).toBe(409);
  expect((await call('patch', `/${target.id}`, admin, { status: 'locked' })).status).toBe(200);
  expect((await call('patch', `/${target.id}`, admin, { status: 'active' })).status).toBe(409);
  expect((await db('users').where({ id: target.id }).first()).emailVerifiedAt).toBeNull();
  const unlocked = await call('patch', `/${target.id}`, admin, { status: 'pending_verification' });
  expect(unlocked.status).toBe(200);
  expect(unlocked.body.data).toMatchObject({
    status: 'pending_verification',
    emailVerifiedAt: null,
  });
});
it.each(['active', 'locked'])('user đã xác thực ở %s không thể về pending', async (status) => {
  const target = await user({ status });
  const res = await call('patch', `/${target.id}`, admin, { status: 'pending_verification' });
  expect(res.status).toBe(409);
  expect((await db('users').where({ id: target.id }).first()).status).toBe(status);
});
it('mở khóa chưa xác thực xóa khóa tạm, không cho tự ghi emailVerifiedAt', async () => {
  const target = await user({
    status: 'locked',
    emailVerifiedAt: null,
    failedLoginCount: 5,
    lockedUntil: new Date(Date.now() + 60_000),
  });
  expect(
    (
      await call('patch', `/${target.id}`, admin, {
        emailVerifiedAt: new Date().toISOString(),
        status: 'active',
      })
    ).status,
  ).toBe(422);
  expect(
    (await call('patch', `/${target.id}`, admin, { status: 'pending_verification' })).status,
  ).toBe(200);
  expect(await db('users').where({ id: target.id }).first()).toMatchObject({
    status: 'pending_verification',
    emailVerifiedAt: null,
    failedLoginCount: 0,
    lockedUntil: null,
  });
});
it('mở khóa đã xác thực xóa bộ đếm/khóa tạm', async () => {
  const target = await user({
    status: 'locked',
    failedLoginCount: 5,
    lockedUntil: new Date(Date.now() + 60_000),
  });
  expect((await call('patch', `/${target.id}`, admin, { status: 'active' })).status).toBe(200);
  expect(await db('users').where({ id: target.id }).first()).toMatchObject({
    failedLoginCount: 0,
    lockedUntil: null,
  });
});
it('không tự khóa hoặc tự hạ quyền', async () => {
  for (const input of [{ status: 'locked' }, { role: 'customer' }]) {
    const res = await call('patch', `/${admin.id}`, admin, input);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_STATE');
  }
});
it('hai admin đồng thời khóa nhau vẫn giữ một admin active, không deadlock', async () => {
  const res = await Promise.all([
    call('patch', `/${admin2.id}`, admin, { status: 'locked' }),
    call('patch', `/${admin.id}`, admin2, { status: 'locked' }),
  ]);
  expect(res.filter((r) => r.status === 200)).toHaveLength(1);
  expect(res.every((r) => [200, 403].includes(r.status))).toBe(true);
  expect(
    Number(
      (await db('users').where({ role: 'admin', status: 'active' }).count({ total: '*' }).first())
        .total,
    ),
  ).toBe(1);
});
it('hai admin đồng thời hạ quyền nhau vẫn giữ một admin', async () => {
  const res = await Promise.all([
    call('patch', `/${admin2.id}`, admin, { role: 'customer' }),
    call('patch', `/${admin.id}`, admin2, { role: 'customer' }),
  ]);
  expect(res.filter((r) => r.status === 200)).toHaveLength(1);
  expect(res.every((r) => [200, 401, 403].includes(r.status))).toBe(true);
  expect(
    Number(
      (await db('users').where({ role: 'admin', status: 'active' }).count({ total: '*' }).first())
        .total,
    ),
  ).toBe(1);
});
it('q coi %, _, backslash là ký tự thường và lọc role/status', async () => {
  const target = await user({ fullName: 'Tìm %_\\ đúng', status: 'locked' });
  const res = await call('get', `?q=${encodeURIComponent('%_\\')}&role=customer&status=locked`);
  expect(res.status).toBe(200);
  expect(res.body.data.map((row) => row.id)).toEqual([target.id]);
  const injection = await call('get', `?q=${encodeURIComponent("' OR 1=1 --")}`);
  expect(injection.body.meta.total).toBe(0);
});
it.each(['?sort=passwordHash:desc', '?pageSize=101', '?page=0'])(
  'query %s bị 422',
  async (query) => {
    expect((await call('get', query)).status).toBe(422);
  },
);
it('PATCH user không tồn tại trả 404', async () => {
  const res = await call('patch', `/${randomUUID()}`, admin, { status: 'locked' });
  expect(res.status).toBe(404);
});

it('lỗi thu hồi phiên rollback cả việc khóa user', async () => {
  const target = await user();
  await db('refresh_tokens').insert({
    userId: target.id,
    familyId: randomUUID(),
    tokenHash: hashOpaqueToken(randomUUID()),
    expiresAt: new Date(Date.now() + 60_000),
  });
  const repository = createUsersRepository(db);
  const broken = createUsersService({
    repository: {
      ...repository,
      transaction(callback) {
        return repository.transaction((trx) =>
          callback({
            ...trx,
            revokeAllForUser: async () => {
              throw new Error('test-only-storage-failure');
            },
          }),
        );
      },
    },
  });
  await expect(broken.updateUser(admin.id, target.id, { status: 'locked' })).rejects.toThrow(
    'test-only-storage-failure',
  );
  expect((await db('users').where({ id: target.id }).first()).status).toBe('active');
  expect((await db('refresh_tokens').where({ userId: target.id }).first()).revokedAt).toBeNull();
});
