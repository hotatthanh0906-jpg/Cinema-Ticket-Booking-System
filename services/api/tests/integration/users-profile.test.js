import { randomUUID } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { createCatalogTestDb } from '../helpers/catalog-test-db.js';
import { JWT_CONFIG } from '../helpers/refresh-fixture.js';
import { up as upCinemas } from '../../migrations/001_cinemas.js';
import { up as upUsers } from '../../migrations/002_users.js';
import { createUsersRepository } from '../../src/modules/users/users.repository.js';
import { createUsersService } from '../../src/modules/users/users.service.js';
import { createUsersRouter } from '../../src/modules/users/users.routes.js';
import { createAuthorizationRepository } from '../../src/modules/auth/authorization.repository.js';
import { createAuthenticate } from '../../src/middlewares/authenticate.js';
import { signAccessToken } from '../../src/utils/access-token.js';
import { requestId } from '../../src/middlewares/request-id.js';
import { errorHandler } from '../../src/middlewares/error-handler.js';

let db, trx, app, actor, other, token;
beforeAll(() => {
  db = createCatalogTestDb();
});
afterAll(async () => {
  await db?.destroy();
});
beforeEach(async () => {
  trx = await db.transaction();
  const schema = `profile_${randomUUID().replaceAll('-', '')}`;
  await trx.schema.createSchema(schema);
  await trx.raw('SET LOCAL search_path TO ??, public', [schema]);
  await upCinemas(trx);
  await upUsers(trx);
  [actor, other] = await trx('users')
    .insert(
      ['an', 'binh'].map((name) => ({
        email: `${name}@example.test`,
        fullName: name,
        phone: '+84912345678',
        passwordHash: 'test-only-hash',
        role: 'customer',
        status: 'active',
        emailVerifiedAt: new Date(),
      })),
    )
    .returning('*');
  token = await signAccessToken(actor, JWT_CONFIG);
  const service = createUsersService({ repository: createUsersRepository(trx) });
  const authenticate = createAuthenticate({
    jwtConfig: JWT_CONFIG,
    repository: createAuthorizationRepository(trx),
  });
  app = express();
  app.use(requestId, express.json({ limit: '100kb' }));
  app.use('/api/v1/users', createUsersRouter({ service, authenticate }));
  app.use(errorHandler);
});
afterEach(async () => {
  await trx?.rollback();
});

it('GET trả đúng sáu trường, không trả hash hoặc bộ đếm; có no-store', async () => {
  const res = await request(app).get('/api/v1/users/me').auth(token, { type: 'bearer' });
  expect(res.status).toBe(200);
  expect(Object.keys(res.body.data).sort()).toEqual([
    'cinemaId',
    'email',
    'fullName',
    'id',
    'phone',
    'role',
  ]);
  expect(res.body.data.id).toBe(actor.id);
  expect(res.headers['cache-control']).toBe('no-store');
});
it('PATCH cập nhật họ tên, chuẩn hóa phone và giữ tài khoản khác nguyên vẹn', async () => {
  const res = await request(app)
    .patch('/api/v1/users/me')
    .auth(token, { type: 'bearer' })
    .send({ fullName: ' Nguyễn An ', phone: '0987654321' });
  expect(res.status).toBe(200);
  expect(res.body.data).toMatchObject({ fullName: 'Nguyễn An', phone: '+84987654321' });
  expect((await trx('users').where({ id: other.id }).first()).fullName).toBe(other.fullName);
  expect(res.headers['cache-control']).toBe('no-store');
});
it('bỏ phone giữ nguyên; chuỗi rỗng xóa thành NULL', async () => {
  const renamed = await request(app)
    .patch('/api/v1/users/me')
    .auth(token, { type: 'bearer' })
    .send({ fullName: 'An mới' });
  expect(renamed.body.data.phone).toBe(actor.phone);
  const cleared = await request(app)
    .patch('/api/v1/users/me')
    .auth(token, { type: 'bearer' })
    .send({ phone: '' });
  expect(cleared.status).toBe(200);
  expect(cleared.body.data.phone).toBeNull();
  expect((await trx('users').where({ id: actor.id }).first()).phone).toBeNull();
});
it.each([
  {},
  { phone: null },
  { phone: 'invalid' },
  { fullName: '' },
  { id: 'someone' },
  { role: 'admin' },
  { email: 'new@example.test' },
  { status: 'locked' },
  { fullName: 'valid', cinemaId: randomUUID() },
])('PATCH từ chối %j', async (input) => {
  const res = await request(app)
    .patch('/api/v1/users/me')
    .auth(token, { type: 'bearer' })
    .send(input);
  expect(res.status).toBe(422);
  expect(res.body.error.code).toBe('VALIDATION_ERROR');
  expect((await trx('users').where({ id: actor.id }).first()).fullName).toBe(actor.fullName);
});
it.each(['get', 'patch'])('%s thiếu/sai token bị 401', async (method) => {
  for (const authorization of [null, 'Bearer invalid']) {
    const call = request(app)[method]('/api/v1/users/me');
    if (authorization) call.set('Authorization', authorization);
    const res = await call;
    expect(res.status).toBe(401);
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
    expect(res.headers['cache-control']).toBe('no-store');
  }
});
it.each([
  { status: 'locked' },
  { lockedUntil: new Date(Date.now() + 600000) },
  { status: 'pending_verification', emailVerifiedAt: null },
])('chặn tài khoản %j', async (changes) => {
  await trx('users').where({ id: actor.id }).update(changes);
  const res = await request(app).get('/api/v1/users/me').auth(token, { type: 'bearer' });
  expect(res.status).toBe(403);
});
it.each(['customer', 'staff', 'manager', 'admin'])(
  '%s được đọc và cập nhật hồ sơ của chính mình',
  async (role) => {
    const [{ id: cinemaId }] = await trx('cinemas')
      .insert({ name: `cinema-${randomUUID()}` })
      .returning('id');
    const scope = ['staff', 'manager'].includes(role) ? cinemaId : null;
    await trx('users').where({ id: actor.id }).update({ role, cinemaId: scope });
    const roleToken = await signAccessToken({ ...actor, role, cinemaId: scope }, JWT_CONFIG);
    const res = await request(app).get('/api/v1/users/me').auth(roleToken, { type: 'bearer' });
    expect(res.status).toBe(200);
    expect(res.body.data.role).toBe(role);
    expect(
      (
        await request(app)
          .patch('/api/v1/users/me')
          .auth(roleToken, { type: 'bearer' })
          .send({ fullName: 'Tên mới' })
      ).status,
    ).toBe(200);
  },
);
it('middleware không gán user không thể gọi service', async () => {
  const instance = express();
  instance.use(requestId);
  instance.use(
    '/api/v1/users',
    createUsersRouter({ service: {}, authenticate: (_req, _res, next) => next() }),
  );
  instance.use(errorHandler);
  expect((await request(instance).get('/api/v1/users/me')).status).toBe(401);
});
