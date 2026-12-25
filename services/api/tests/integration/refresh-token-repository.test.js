import { randomUUID } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import knex from 'knex';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { createKnexConfig } from '@cinema/shared/knex-config';
import { refreshResponseSchema } from '@cinema/shared/auth';
import { up as upCinemas } from '../../migrations/001_cinemas.js';
import { up as upUsers } from '../../migrations/002_users.js';
import { createRefreshTokenRepository } from '../../src/modules/auth/refresh-token.repository.js';
import { createRefreshTokenService } from '../../src/modules/auth/refresh-token.service.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { createAuthRouter } from '../../src/modules/auth/auth.routes.js';
import { createRefreshCookie } from '../../src/utils/refresh-cookie.js';
import { hashOpaqueToken } from '../../src/utils/opaque-token.js';
import { hashPassword } from '../../src/utils/password.js';
import { verifyAccessToken } from '../../src/utils/access-token.js';
import { requestId } from '../../src/middlewares/request-id.js';
import { errorHandler } from '../../src/middlewares/error-handler.js';
import { JWT_CONFIG, NOW, ORIGIN } from '../helpers/refresh-fixture.js';

const schema = `refresh_repo_test_${randomUUID().replaceAll('-', '')}`;
let bootstrap;
let db;
let repository;
let service;
let schemaCreated = false;

beforeAll(async () => {
  const connection = process.env.TEST_DATABASE_URL;
  let databaseName;
  try {
    databaseName = new URL(connection).pathname;
  } catch {
    /* Never expose a connection URL in failures. */
  }
  if (databaseName !== '/cinema_core_test')
    throw new Error('Set TEST_DATABASE_URL to the cinema_core_test database.');
  bootstrap = knex({ client: 'pg', connection });
  await bootstrap.schema.createSchema(schema);
  schemaCreated = true;
  db = knex(createKnexConfig({ connectionString: connection, dbSchema: schema, poolMax: 5 }));
  await db.transaction(async (trx) => {
    await trx.raw('SET LOCAL search_path TO ??, public', [schema]);
    await upCinemas(trx);
    await upUsers(trx);
  });
  repository = createRefreshTokenRepository(db);
  service = createRefreshTokenService({
    repository,
    jwtConfig: JWT_CONFIG,
    refreshTokenTtlDays: 7,
    now: () => NOW,
  });
});

afterEach(async () => {
  if (db) {
    await db('refresh_tokens').delete();
    await db('users').delete();
    await db('cinemas').delete();
  }
});
afterAll(async () => {
  await db?.destroy();
  try {
    if (schemaCreated) {
      if (!/^refresh_repo_test_[0-9a-f]{32}$/.test(schema))
        throw new Error('Unexpected refresh test schema.');
      await bootstrap.schema.dropSchema(schema, true);
    }
  } finally {
    await bootstrap?.destroy();
  }
});

async function createUser(overrides = {}) {
  const [user] = await db('users')
    .insert({
      email: `${randomUUID()}@example.test`,
      fullName: 'Người dùng kiểm thử',
      passwordHash: 'test-only-password-hash',
      status: 'active',
      role: 'customer',
      emailVerifiedAt: NOW,
      ...overrides,
    })
    .returning('*');
  return user;
}
async function session(user) {
  return service.createRefreshSession({
    userId: user.id,
    createdIp: '127.0.0.1',
    userAgent: 'original-agent',
  });
}
function getToken(token) {
  return db('refresh_tokens')
    .where({ tokenHash: hashOpaqueToken(token) })
    .first();
}

it('lưu hash, metadata và hạn dùng, mỗi lần login tạo một họ riêng', async () => {
  const user = await createUser();
  const a = await session(user);
  const b = await session(user);
  const first = await getToken(a.token);
  const second = await getToken(b.token);
  expect(first).toMatchObject({
    userId: user.id,
    createdIp: '127.0.0.1',
    userAgent: 'original-agent',
    expiresAt: new Date('2030-01-08T00:00:00Z'),
    revokedAt: null,
    replacedBy: null,
  });
  expect(first.familyId).not.toBe(second.familyId);
  expect(JSON.stringify(first)).not.toContain(a.token);
  expect(first.tokenHash).toHaveLength(64);
});

it('xoay vòng thật: giữ family, thay metadata và nối replaced_by', async () => {
  const original = await session(await createUser());
  const before = await getToken(original.token);
  const result = await service.refresh(original.token, {
    createdIp: '127.0.0.2',
    userAgent: 'rotated-agent',
  });
  const next = await getToken(result.refreshSession.token);
  expect(next).toMatchObject({
    familyId: before.familyId,
    userId: before.userId,
    createdIp: '127.0.0.2',
    userAgent: 'rotated-agent',
    revokedAt: null,
  });
  expect(await getToken(original.token)).toMatchObject({ revokedAt: NOW, replacedBy: next.id });
  expect(await db('refresh_tokens').where({ familyId: before.familyId })).toHaveLength(2);
});

it('reuse commit thu hồi toàn bộ họ, giữ nguyên thời điểm thu hồi cũ và không đụng họ khác', async () => {
  const user = await createUser();
  const original = await session(user);
  const independent = await session(user);
  const rotated = await service.refresh(original.token);
  const olderRevocation = new Date('2029-12-31T23:59:00Z');
  await db('refresh_tokens')
    .where({ tokenHash: hashOpaqueToken(original.token) })
    .update({ revokedAt: olderRevocation, expiresAt: NOW });
  await expect(service.refresh(original.token)).rejects.toMatchObject({
    code: 'REFRESH_REUSED',
    status: 401,
  });
  expect((await getToken(original.token)).revokedAt).toEqual(olderRevocation);
  expect((await getToken(rotated.refreshSession.token)).revokedAt).toEqual(NOW);
  expect((await getToken(independent.token)).revokedAt).toBeNull();
  await expect(service.refresh(rotated.refreshSession.token)).rejects.toMatchObject({
    code: 'REFRESH_REUSED',
  });
});

it('hai request đồng thời chỉ xoay vòng một lần, request sau thu hồi cả token vừa tạo', async () => {
  const original = await session(await createUser());
  const attempts = await Promise.allSettled([
    service.refresh(original.token),
    service.refresh(original.token),
  ]);
  const passed = attempts.filter((result) => result.status === 'fulfilled');
  const failed = attempts.filter((result) => result.status === 'rejected');
  expect(passed).toHaveLength(1);
  expect(failed).toHaveLength(1);
  expect(failed[0].reason).toMatchObject({ code: 'REFRESH_REUSED', status: 401 });
  const rows = await db('refresh_tokens');
  expect(rows).toHaveLength(2);
  expect(rows.every((row) => row.revokedAt != null)).toBe(true);
});

it('reuse token tổ tiên đồng thời xoay vòng token con không để phiên mới thoát thu hồi', async () => {
  const original = await session(await createUser());
  const child = await service.refresh(original.token);
  const attempts = await Promise.allSettled([
    service.refresh(child.refreshSession.token),
    service.refresh(original.token),
  ]);
  expect(attempts[1]).toMatchObject({ status: 'rejected', reason: { code: 'REFRESH_REUSED' } });
  const rows = await db('refresh_tokens');
  expect(rows.every((row) => row.revokedAt != null)).toBe(true);
  expect(rows.length).toBeGreaterThanOrEqual(2);
});

it('lỗi sau INSERT token mới rollback cả phiên mới lẫn thay đổi token cũ', async () => {
  const original = await session(await createUser());
  const before = await getToken(original.token);
  const failingRepository = {
    transaction: (callback) =>
      db.transaction((trx) =>
        callback({
          ...createRefreshTokenRepository(trx),
          markReplaced: async () => {
            throw new Error('test-only-update-failure');
          },
        }),
      ),
  };
  const failingService = createRefreshTokenService({
    repository: failingRepository,
    jwtConfig: JWT_CONFIG,
    refreshTokenTtlDays: 7,
    now: () => NOW,
  });
  await expect(failingService.refresh(original.token)).rejects.toThrow('test-only-update-failure');
  expect(await getToken(original.token)).toEqual(before);
  expect(await db('refresh_tokens')).toHaveLength(1);
});

it.each([
  [{ status: 'locked' }, 'ACCOUNT_LOCKED'],
  [{ lockedUntil: new Date('2030-01-01T00:15:00Z') }, 'ACCOUNT_LOCKED'],
  [{ status: 'pending_verification' }, 'EMAIL_NOT_VERIFIED'],
  [{ emailVerifiedAt: null }, 'EMAIL_NOT_VERIFIED'],
])('kiểm tra user hiện tại trước cấp token %j', async (updates, code) => {
  const user = await createUser();
  const original = await session(user);
  await db('users').where({ id: user.id }).update(updates);
  await expect(service.refresh(original.token)).rejects.toMatchObject({ code, status: 403 });
  expect(await db('refresh_tokens')).toHaveLength(1);
  expect((await getToken(original.token)).revokedAt).toBeNull();
});

it('claims và DTO lấy vai trò/rạp mới từ users thay vì phiên cũ', async () => {
  const user = await createUser();
  const original = await session(user);
  const [cinema] = await db('cinemas').insert({ name: 'Rạp test' }).returning('id');
  await db('users')
    .where({ id: user.id })
    .update({ role: 'manager', cinemaId: cinema.id, fullName: 'Tên mới' });
  const result = await service.refresh(original.token);
  expect(result.user).toMatchObject({ role: 'manager', cinemaId: cinema.id, fullName: 'Tên mới' });
  expect(await verifyAccessToken(result.accessToken, JWT_CONFIG)).toMatchObject({
    id: user.id,
    role: 'manager',
    cinemaId: cinema.id,
  });
});

it('token hết hạn không xoay vòng', async () => {
  const original = await session(await createUser());
  await db('refresh_tokens').update({ expiresAt: NOW });
  await expect(service.refresh(original.token)).rejects.toMatchObject({ code: 'TOKEN_EXPIRED' });
  expect(await db('refresh_tokens')).toHaveLength(1);
});

it('revokeAllForUser chỉ thu hồi token của đúng user', async () => {
  const a = await createUser();
  const b = await createUser();
  await session(a);
  await session(a);
  const untouched = await session(b);
  await repository.transaction((trx) => trx.revokeAllForUser(a.id, NOW));
  const revoked = await db('refresh_tokens').where({ userId: a.id });
  expect(revoked).toHaveLength(2);
  expect(revoked.every((row) => row.revokedAt != null)).toBe(true);
  expect((await getToken(untouched.token)).revokedAt).toBeNull();
});

it.each([
  'findByHash',
  'findByHashForUpdate',
  'findUserForUpdate',
  'insert',
  'markReplaced',
  'revokeFamily',
  'revokeAllForUser',
])('repository %s yêu cầu transaction', async (method) => {
  await expect(
    Promise.resolve().then(() => repository[method]('test-only-value', NOW)),
  ).rejects.toThrow('Thao tác này yêu cầu transaction');
});

it('login → refresh → reuse chạy router và PostgreSQL thật; chỉ hook task 1.4 dùng bản giả', async () => {
  const password = 'TestPass123';
  const passwordHash = await hashPassword(password);
  const user = await createUser({ passwordHash });
  const authService = createAuthService({
    repository: { findUserByEmail: (email) => db('users').where({ email }).first() },
    webBaseUrl: ORIGIN,
    jwtConfig: JWT_CONFIG,
    dummyPasswordHash: passwordHash,
    loginAttempts: { recordFailure: async () => {}, recordSuccess: async () => {} },
    createRefreshSession: service.createRefreshSession,
    now: () => NOW,
  });
  const app = express();
  app.use(requestId);
  app.use(express.json());
  app.use(
    '/api/v1/auth',
    createAuthRouter({
      authService,
      refreshService: service,
      allowedOrigins: [ORIGIN],
      ...createRefreshCookie({ cookieSecure: true }),
    }),
  );
  app.use(errorHandler);
  const login = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: user.email, password })
    .expect(200);
  const oldCookie = login.headers['set-cookie'][0].split(';')[0];
  const refresh = await request(app)
    .post('/api/v1/auth/refresh')
    .set('Origin', ORIGIN)
    .set('Cookie', oldCookie)
    .expect(200);
  expect(refreshResponseSchema.parse(refresh.body)).toEqual(refresh.body);
  const latestCookie = refresh.headers['set-cookie'][0].split(';')[0];
  expect(latestCookie).not.toBe(oldCookie);
  const reuse = await request(app)
    .post('/api/v1/auth/refresh')
    .set('Origin', ORIGIN)
    .set('Cookie', oldCookie)
    .expect(401);
  expect(reuse.body.error.code).toBe('REFRESH_REUSED');
  const revoked = await request(app)
    .post('/api/v1/auth/refresh')
    .set('Origin', ORIGIN)
    .set('Cookie', latestCookie)
    .expect(401);
  expect(revoked.body.error.code).toBe('REFRESH_REUSED');
});
