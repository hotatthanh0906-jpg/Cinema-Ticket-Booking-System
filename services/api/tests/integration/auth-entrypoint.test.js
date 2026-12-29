import { randomUUID } from 'node:crypto';
import knex from 'knex';
import pino from 'pino';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createKnexConfig } from '@cinema/shared/knex-config';
import { createAuthDependencies } from '../../src/create-auth-dependencies.js';
import { createServerApp } from '../../src/create-server-app.js';
import { loadRefreshConfig } from '../../src/config/refresh-config.js';
import { hashPassword, verifyPassword } from '../../src/utils/password.js';
import { hashOpaqueToken } from '../../src/utils/opaque-token.js';
import { up as upCinemas } from '../../migrations/001_cinemas.js';
import { up as upUsers } from '../../migrations/002_users.js';
import { createCatalogTestDb } from '../helpers/catalog-test-db.js';
import { JWT_CONFIG } from '../helpers/refresh-fixture.js';

const ORIGIN = 'https://cinema.example.test';
const PASSWORD = 'EntryPass123';
const NEW_PASSWORD = 'Newentry123';
const schema = `auth_entry_${randomUUID().replaceAll('-', '')}`;
const logger = pino({ level: 'silent' });
const notificationClient = { sendEmailVerification: vi.fn(), sendPasswordReset: vi.fn() };
let bootstrap, db, passwordHash, auth, app;

beforeAll(async () => {
  bootstrap = createCatalogTestDb();
  await bootstrap.schema.createSchema(schema);
  db = knex(
    createKnexConfig({ connectionString: process.env.TEST_DATABASE_URL, dbSchema: schema }),
  );
  await db.transaction(async (trx) => {
    await trx.raw('SET LOCAL search_path TO ??, public', [schema]);
    await upCinemas(trx);
    await upUsers(trx);
  });
  passwordHash = await hashPassword(PASSWORD);
  auth = await createAuthDependencies({
    db,
    logger,
    jwtConfig: JWT_CONFIG,
    notificationClient,
    webBaseUrl: ORIGIN,
    refreshConfig: loadRefreshConfig({
      REFRESH_TOKEN_TTL_DAYS: '7',
      COOKIE_SECURE: 'false',
      ALLOWED_ORIGINS: ORIGIN,
    }),
  });
});
beforeEach(() => {
  vi.clearAllMocks();
  notificationClient.sendEmailVerification.mockResolvedValue(null);
  notificationClient.sendPasswordReset.mockResolvedValue(null);
  // Same composition as server.js; no auth router/service/middleware is mocked.
  ({ app } = createServerApp({
    db,
    logger,
    jwtConfig: JWT_CONFIG,
    auth,
    allowedOrigins: [ORIGIN],
  }));
});
afterEach(async () => {
  await db?.('users').delete();
});
afterAll(async () => {
  await db?.destroy();
  if (/^auth_entry_[a-f0-9]{32}$/.test(schema)) await bootstrap?.schema.dropSchema(schema, true);
  await bootstrap?.destroy();
});
async function user(role = 'customer') {
  const [row] = await db('users')
    .insert({
      email: `${randomUUID()}@example.test`,
      fullName: 'Người thử',
      passwordHash,
      role,
      status: 'active',
      emailVerifiedAt: new Date(),
    })
    .returning('*');
  return row;
}
function post(path) {
  return request(app).post(`/api/v1/auth/${path}`);
}
async function login(account, password = PASSWORD) {
  return post('login').send({ email: account.email, password });
}
function cookie(response) {
  const value = response.headers['set-cookie']?.find((item) => item.startsWith('refresh_token='));
  expect(value).toBeDefined();
  return value.split(';')[0];
}

it.each(['customer', 'admin'])(
  '%s đăng nhập → users/me → refresh → logout qua composition thật',
  async (role) => {
    const account = await user(role);
    const loggedIn = await login(account);
    expect(loggedIn.status).toBe(200);
    expect(loggedIn.body.data).toMatchObject({ expiresIn: 900, user: { id: account.id, role } });
    expect(loggedIn.body.data).not.toHaveProperty('refreshSession');
    expect(loggedIn.headers['set-cookie'][0]).toContain('HttpOnly');
    expect(loggedIn.headers['set-cookie'][0]).toContain('SameSite=Strict');
    expect(loggedIn.headers['set-cookie'][0]).toContain('Path=/api/v1/auth');
    const accessToken = loggedIn.body.data.accessToken;
    const me = await request(app).get('/api/v1/users/me').auth(accessToken, { type: 'bearer' });
    expect(me.status).toBe(200);
    expect(me.body.data.id).toBe(account.id);
    const adminList = await request(app).get('/api/v1/users').auth(accessToken, { type: 'bearer' });
    expect(adminList.status).toBe(role === 'admin' ? 200 : 403);
    const firstCookie = cookie(loggedIn);
    expect(
      (await post('refresh').set('Origin', 'https://other.example.test').set('Cookie', firstCookie))
        .status,
    ).toBe(403);
    const refreshed = await post('refresh').set('Origin', ORIGIN).set('Cookie', firstCookie);
    expect(refreshed.status).toBe(200);
    const secondCookie = cookie(refreshed);
    expect(secondCookie).not.toBe(firstCookie);
    expect(
      await db('refresh_tokens').where({ userId: account.id }).whereNotNull('revokedAt'),
    ).toHaveLength(1);
    expect((await post('logout').set('Origin', ORIGIN).set('Cookie', secondCookie)).status).toBe(
      204,
    );
    expect(
      await db('refresh_tokens').where({ userId: account.id }).whereNull('revokedAt'),
    ).toHaveLength(0);
    expect((await post('refresh').set('Origin', ORIGIN).set('Cookie', secondCookie)).status).toBe(
      401,
    );
  },
);

it('đủ 9 auth endpoint được mount, trả validation/auth/origin thay vì 404', async () => {
  for (const route of [
    'register',
    'verify-email',
    'resend-verification',
    'login',
    'forgot-password',
    'reset-password',
  ]) {
    expect((await post(route).send({})).status).toBe(422);
  }
  expect((await post('change-password').send({})).status).toBe(401);
  expect((await post('refresh').set('Origin', ORIGIN)).status).toBe(401);
  expect((await post('logout').set('Origin', ORIGIN)).status).toBe(204);
});

it('dummy hash cho email không tồn tại và hook khóa/thu hồi phiên đều hoạt động', async () => {
  const account = await user();
  expect((await login({ email: 'missing@example.test' })).body.error.code).toBe(
    'INVALID_CREDENTIALS',
  );
  expect((await login(account)).status).toBe(200);
  for (let attempt = 0; attempt < 5; attempt += 1) {
    const failed = await login(account, 'WrongPass123');
    expect(failed.status).toBe(401);
    expect(failed.body.error.code).toBe('INVALID_CREDENTIALS');
  }
  const stored = await db('users').where({ id: account.id }).first();
  expect(stored.failedLoginCount).toBe(5);
  expect(new Date(stored.lockedUntil).getTime()).toBeGreaterThan(Date.now());
  expect(
    await db('refresh_tokens').where({ userId: account.id }).whereNull('revokedAt'),
  ).toHaveLength(0);
  expect((await login(account)).body.error.code).toBe('ACCOUNT_LOCKED');
});

it('register/resend/verify nối Notification client và chuyển tiếp requestId', async () => {
  const input = { email: 'register@example.test', fullName: 'Người đăng ký', password: PASSWORD };
  const registered = await post('register').set('X-Request-Id', 'entry-register').send(input);
  expect(registered.status).toBe(201);
  expect(notificationClient.sendEmailVerification).toHaveBeenCalledWith(
    expect.objectContaining({
      to: input.email,
      fullName: input.fullName,
      requestId: 'entry-register',
    }),
  );
  const message = notificationClient.sendEmailVerification.mock.calls[0][0];
  const link = new URL(message.verifyUrl);
  expect(link.origin).toBe(ORIGIN);
  expect(link.pathname).toBe('/verify-email');
  const token = link.searchParams.get('token');
  expect(
    (await db('user_tokens').where({ userId: registered.body.data.id }).first()).tokenHash,
  ).toBe(hashOpaqueToken(token));
  await post('resend-verification')
    .set('X-Request-Id', 'entry-resend')
    .send({ email: input.email })
    .expect(204);
  expect(notificationClient.sendEmailVerification.mock.calls[1][0].requestId).toBe('entry-resend');
  await post('verify-email').send({ token }).expect(204);
  expect((await login(input)).status).toBe(200);
});

it('forgot/reset nối Notification client, cập nhật mật khẩu và thu hồi phiên', async () => {
  const account = await user();
  await login(account);
  await post('forgot-password')
    .set('X-Request-Id', 'entry-forgot')
    .send({ email: account.email })
    .expect(204);
  const message = notificationClient.sendPasswordReset.mock.calls[0][0];
  expect(message).toMatchObject({ to: account.email, requestId: 'entry-forgot' });
  const resetUrl = new URL(message.resetUrl);
  expect(resetUrl.origin).toBe(ORIGIN);
  const token = resetUrl.searchParams.get('token');
  await post('reset-password').send({ token, newPassword: NEW_PASSWORD }).expect(204);
  expect(
    await db('refresh_tokens').where({ userId: account.id }).whereNull('revokedAt'),
  ).toHaveLength(0);
  expect((await login(account)).status).toBe(401);
  expect((await login(account, NEW_PASSWORD)).status).toBe(200);
});

it('change-password cho phép khôi phục khóa tạm nhưng guard thông thường vẫn chặn', async () => {
  const account = await user();
  const loggedIn = await login(account);
  const token = loggedIn.body.data.accessToken;
  await db('users')
    .where({ id: account.id })
    .update({ failedLoginCount: 5, lockedUntil: new Date(Date.now() + 600000) });
  expect((await request(app).get('/api/v1/users/me').auth(token, { type: 'bearer' })).status).toBe(
    403,
  );
  await post('change-password')
    .auth(token, { type: 'bearer' })
    .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD })
    .expect(204);
  const stored = await db('users').where({ id: account.id }).first();
  expect(stored.failedLoginCount).toBe(0);
  expect(stored.lockedUntil).toBeNull();
  expect(await verifyPassword(NEW_PASSWORD, stored.passwordHash)).toBe(true);
  expect(
    await db('refresh_tokens').where({ userId: account.id }).whereNull('revokedAt'),
  ).toHaveLength(0);
});

it('change-password vẫn từ chối khóa quản trị', async () => {
  const account = await user();
  const token = (await login(account)).body.data.accessToken;
  await db('users').where({ id: account.id }).update({ status: 'locked' });
  const denied = await post('change-password')
    .auth(token, { type: 'bearer' })
    .send({ currentPassword: PASSWORD, newPassword: NEW_PASSWORD });
  expect(denied.status).toBe(403);
  expect(denied.body.error.code).toBe('ACCOUNT_LOCKED');
});
