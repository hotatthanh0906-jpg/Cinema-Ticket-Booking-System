import { randomUUID } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import knex from 'knex';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { createKnexConfig } from '@cinema/shared/knex-config';
import { up as upCinemas } from '../../migrations/001_cinemas.js';
import { up as upUsers } from '../../migrations/002_users.js';
import { createPasswordRepository } from '../../src/modules/auth/password.repository.js';
import { createPasswordService } from '../../src/modules/auth/password.service.js';
import { createLoginAttemptsService } from '../../src/modules/auth/login-attempts.service.js';
import { createRefreshTokenService } from '../../src/modules/auth/refresh-token.service.js';
import { createRefreshTokenRepository } from '../../src/modules/auth/refresh-token.repository.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { createAuthRepository } from '../../src/modules/auth/auth.repository.js';
import { createAuthRouter } from '../../src/modules/auth/auth.routes.js';
import { hashPassword, verifyPassword } from '../../src/utils/password.js';
import { hashOpaqueToken } from '../../src/utils/opaque-token.js';
import { createRefreshCookie } from '../../src/utils/refresh-cookie.js';
import { createAuthenticate } from '../../src/middlewares/authenticate.js';
import { createAuthorizationRepository } from '../../src/modules/auth/authorization.repository.js';
import { requestId } from '../../src/middlewares/request-id.js';
import { errorHandler } from '../../src/middlewares/error-handler.js';
import { JWT_CONFIG, ORIGIN, NOW } from '../helpers/refresh-fixture.js';

const schema = `password_repo_test_${randomUUID().replaceAll('-', '')}`;
const OLD_PASSWORD = 'OldPass123';
const NEW_PASSWORD = 'NewPass456';
let bootstrap;
let db;
let repository;
let passwordHash;
let clock = NOW;
let schemaCreated = false;

beforeAll(async () => {
  const connection = process.env.TEST_DATABASE_URL;
  let databaseName;
  try {
    databaseName = new URL(connection).pathname;
  } catch {
    /* Do not expose database credentials. */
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
  repository = createPasswordRepository(db);
  passwordHash = await hashPassword(OLD_PASSWORD);
});
afterEach(async () => {
  clock = NOW;
  if (db) await db('users').delete();
});
afterAll(async () => {
  await db?.destroy();
  try {
    if (schemaCreated) {
      if (!/^password_repo_test_[0-9a-f]{32}$/.test(schema))
        throw new Error('Unexpected password test schema.');
      await bootstrap.schema.dropSchema(schema, true);
    }
  } finally {
    await bootstrap?.destroy();
  }
});

function services(repo = repository, sendPasswordReset = async () => {}) {
  const now = () => clock;
  return {
    password: createPasswordService({
      repository: repo,
      sendPasswordReset,
      webBaseUrl: ORIGIN,
      logger: { warn: () => {} },
      now,
    }),
    attempts: createLoginAttemptsService({ repository: repo, now }),
    refresh: createRefreshTokenService({
      repository: createRefreshTokenRepository(db),
      jwtConfig: JWT_CONFIG,
      refreshTokenTtlDays: 7,
      now,
    }),
  };
}
async function createUser(overrides = {}) {
  const [user] = await db('users')
    .insert({
      email: `${randomUUID()}@example.test`,
      fullName: 'Người dùng kiểm thử',
      passwordHash,
      status: 'active',
      role: 'customer',
      emailVerifiedAt: NOW,
      ...overrides,
    })
    .returning('*');
  return user;
}
async function resetToken(user, overrides = {}) {
  const raw = `test-only-reset-${randomUUID()}`;
  await db('user_tokens').insert({
    userId: user.id,
    purpose: 'password_reset',
    tokenHash: hashOpaqueToken(raw),
    expiresAt: new Date(NOW.getTime() + 3600000),
    ...overrides,
  });
  return raw;
}
async function refreshSession(user) {
  return services().refresh.createRefreshSession({
    userId: user.id,
    createdIp: '127.0.0.1',
    userAgent: 'password-db-test',
  });
}
function pauseUserLock() {
  let signalLocked;
  let release;
  const locked = new Promise((resolve) => {
    signalLocked = resolve;
  });
  const released = new Promise((resolve) => {
    release = resolve;
  });
  const gatedRepository = {
    transaction: (callback) =>
      db.transaction((trx) => {
        const actual = createPasswordRepository(trx);
        return callback({
          ...actual,
          findUserForUpdate: async (userId) => {
            const user = await actual.findUserForUpdate(userId);
            signalLocked();
            await released;
            return user;
          },
        });
      }),
  };
  return { repository: gatedRepository, locked, release };
}
function authService(attempts = services().attempts) {
  return createAuthService({
    repository: createAuthRepository(db),
    webBaseUrl: ORIGIN,
    jwtConfig: JWT_CONFIG,
    dummyPasswordHash: passwordHash,
    loginAttempts: attempts,
    createRefreshSession: services().refresh.createRefreshSession,
    now: () => clock,
  });
}

it('forgot lưu hash 1 giờ trước gửi email, giữ link cũ còn hạn', async () => {
  const user = await createUser();
  const old = await resetToken(user);
  let sent;
  const { password } = services(repository, async (payload) => {
    const raw = new URL(payload.resetUrl).searchParams.get('token');
    const persisted = await db('user_tokens')
      .where({ tokenHash: hashOpaqueToken(raw) })
      .first();
    expect(persisted).toMatchObject({
      userId: user.id,
      purpose: 'password_reset',
      expiresAt: new Date(NOW.getTime() + 3600000),
      usedAt: null,
    });
    expect(persisted.tokenHash).not.toBe(raw);
    sent = payload;
  });
  await password.forgotPassword({ email: user.email.toUpperCase() });
  expect(sent.to).toBe(user.email);
  expect(await db('user_tokens').where({ userId: user.id })).toHaveLength(2);
  expect(
    (
      await db('user_tokens')
        .where({ tokenHash: hashOpaqueToken(old) })
        .first()
    ).usedAt,
  ).toBeNull();
});

it('forgot không tạo token/gửi email cho email lạ hoặc khóa quản trị', async () => {
  const user = await createUser({ status: 'locked' });
  let sent = 0;
  const { password } = services(repository, async () => {
    sent += 1;
  });
  await password.forgotPassword({ email: user.email });
  await password.forgotPassword({ email: 'missing@example.test' });
  expect(sent).toBe(0);
  expect(await db('user_tokens')).toHaveLength(0);
});

it('email lỗi vẫn giữ token đã commit và không báo lỗi nghiệp vụ', async () => {
  const user = await createUser();
  const { password } = services(repository, async () => {
    throw new Error('test-only-email-failure');
  });
  await password.forgotPassword({ email: user.email });
  expect(await db('user_tokens').where({ userId: user.id })).toHaveLength(1);
});

it('lần sai 5 commit khóa tạm và thu hồi mọi họ, HTTP vẫn giữ INVALID_CREDENTIALS', async () => {
  const user = await createUser({ failedLoginCount: 4 });
  await refreshSession(user);
  await refreshSession(user);
  await expect(
    authService().login({ email: user.email, password: 'WrongPass123' }),
  ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', status: 401 });
  expect(await db('users').where({ id: user.id }).first()).toMatchObject({
    failedLoginCount: 5,
    lockedUntil: new Date(NOW.getTime() + 900000),
    status: 'active',
  });
  const tokens = await db('refresh_tokens').where({ userId: user.id });
  expect(tokens).toHaveLength(2);
  expect(tokens.every((token) => token.revokedAt != null)).toBe(true);
  await expect(
    authService().login({ email: user.email, password: OLD_PASSWORD }),
  ).rejects.toMatchObject({ code: 'ACCOUNT_LOCKED', status: 403 });
});

it('năm recordFailure đồng thời không mất bộ đếm hoặc kéo dài khóa', async () => {
  const user = await createUser();
  const attempts = await Promise.allSettled(
    Array.from({ length: 5 }, () => services().attempts.recordFailure(user.id)),
  );
  expect(attempts.filter((result) => result.status === 'fulfilled')).toHaveLength(4);
  expect(attempts.filter((result) => result.status === 'rejected')[0].reason).toMatchObject({
    code: 'ACCOUNT_LOCKED',
  });
  const before = await db('users').where({ id: user.id }).first();
  clock = new Date(NOW.getTime() + 60000);
  await expect(services().attempts.recordFailure(user.id)).rejects.toMatchObject({
    code: 'ACCOUNT_LOCKED',
  });
  expect(await db('users').where({ id: user.id }).first()).toEqual(before);
});

it('hết khóa tạm thì lần sai mới là 1, đúng mật khẩu reset bộ đếm', async () => {
  const user = await createUser({ failedLoginCount: 5, lockedUntil: NOW });
  await services().attempts.recordFailure(user.id);
  expect(await db('users').where({ id: user.id }).first()).toMatchObject({
    failedLoginCount: 1,
    lockedUntil: null,
  });
  const latest = await services().attempts.recordSuccess(user.id);
  expect(latest).toMatchObject({ id: user.id, failedLoginCount: 0, lockedUntil: null });
});

it('recordSuccess chờ khóa và không ghi đè lần sai 5 vừa commit', async () => {
  const user = await createUser({ failedLoginCount: 4 });
  const gate = pauseUserLock();
  const failure = services(gate.repository).attempts.recordFailure(user.id);
  try {
    await Promise.race([gate.locked, failure]);
    const success = services().attempts.recordSuccess(user.id);
    const outcomes = Promise.allSettled([failure, success]);
    gate.release();
    const results = await outcomes;
    expect(
      results.every(
        (result) => result.status === 'rejected' && result.reason.code === 'ACCOUNT_LOCKED',
      ),
    ).toBe(true);
    expect(await db('users').where({ id: user.id }).first()).toMatchObject({
      failedLoginCount: 5,
      lockedUntil: new Date(NOW.getTime() + 900000),
    });
  } finally {
    gate.release();
    await failure.catch(() => {});
  }
});

it('reset xóa khóa tạm, vô hiệu hóa mọi reset token, giữ token xác thực và thu hồi đúng user', async () => {
  const user = await createUser();
  const other = await createUser();
  await refreshSession(user);
  const untouched = await refreshSession(other);
  const first = await resetToken(user);
  const second = await resetToken(user);
  const emailVerification = await resetToken(user, { purpose: 'email_verification' });
  await db('users')
    .where({ id: user.id })
    .update({ failedLoginCount: 5, lockedUntil: new Date(NOW.getTime() + 900000) });
  await services().password.resetPassword({ token: first, newPassword: NEW_PASSWORD });
  const after = await db('users').where({ id: user.id }).first();
  expect(after).toMatchObject({
    failedLoginCount: 0,
    lockedUntil: null,
    status: 'active',
    emailVerifiedAt: NOW,
  });
  expect(await verifyPassword(NEW_PASSWORD, after.passwordHash)).toBe(true);
  expect(await verifyPassword(OLD_PASSWORD, after.passwordHash)).toBe(false);
  expect(
    (
      await db('user_tokens')
        .where({ tokenHash: hashOpaqueToken(second) })
        .first()
    ).usedAt,
  ).toEqual(NOW);
  expect(
    (
      await db('user_tokens')
        .where({ tokenHash: hashOpaqueToken(emailVerification) })
        .first()
    ).usedAt,
  ).toBeNull();
  expect(
    (
      await db('refresh_tokens')
        .where({ tokenHash: hashOpaqueToken(untouched.token) })
        .first()
    ).revokedAt,
  ).toBeNull();
  expect((await db('refresh_tokens').where({ userId: user.id }).first()).revokedAt).toEqual(NOW);
  await expect(
    authService().login({ email: user.email, password: NEW_PASSWORD }),
  ).resolves.toHaveProperty('accessToken');
});

it.each(['same', 'different'])(
  'hai reset song song dùng token %s chỉ một thành công, không deadlock',
  async (kind) => {
    const user = await createUser();
    const first = await resetToken(user);
    const second = kind === 'same' ? first : await resetToken(user);
    const outcomes = await Promise.allSettled([
      services().password.resetPassword({ token: first, newPassword: NEW_PASSWORD }),
      services().password.resetPassword({ token: second, newPassword: 'OtherPass789' }),
    ]);
    expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
    expect(outcomes.filter((result) => result.status === 'rejected')[0].reason).toMatchObject({
      code: 'INVALID_TOKEN',
      status: 401,
    });
  },
);

it.each([
  [{ purpose: 'email_verification' }, 'INVALID_TOKEN'],
  [{ usedAt: NOW, expiresAt: NOW }, 'INVALID_TOKEN'],
  [{ expiresAt: NOW }, 'TOKEN_EXPIRED'],
])('reset từ chối token %j mà không đổi mật khẩu', async (overrides, code) => {
  const user = await createUser();
  const token = await resetToken(user, overrides);
  await expect(
    services().password.resetPassword({ token, newPassword: NEW_PASSWORD }),
  ).rejects.toMatchObject({ code });
  expect((await db('users').where({ id: user.id }).first()).passwordHash).toBe(passwordHash);
});

it('reset từ chối token email ngay cả khi dòng token đang bị verify-email khóa', async () => {
  const user = await createUser();
  const token = await resetToken(user, { purpose: 'email_verification' });
  let release;
  let signalLocked;
  const released = new Promise((resolve) => {
    release = resolve;
  });
  const locked = new Promise((resolve) => {
    signalLocked = resolve;
  });
  const holder = db.transaction(async (trx) => {
    await trx('user_tokens')
      .where({ tokenHash: hashOpaqueToken(token) })
      .forUpdate()
      .first();
    signalLocked();
    await released;
  });
  try {
    await Promise.race([locked, holder]);
    const shortTimeoutRepository = {
      transaction: (callback) =>
        db.transaction(async (trx) => {
          await trx.raw("SET LOCAL lock_timeout = '150ms'");
          return callback(createPasswordRepository(trx));
        }),
    };
    await expect(
      services(shortTimeoutRepository).password.resetPassword({ token, newPassword: NEW_PASSWORD }),
    ).rejects.toMatchObject({ code: 'INVALID_TOKEN', status: 401 });
  } finally {
    release();
    await holder;
  }
});

it('reset không mở khóa quản trị, không đổi trạng thái pending thành active', async () => {
  const locked = await createUser({ status: 'locked' });
  const lockedToken = await resetToken(locked);
  await expect(
    services().password.resetPassword({ token: lockedToken, newPassword: NEW_PASSWORD }),
  ).rejects.toMatchObject({ code: 'ACCOUNT_LOCKED' });
  expect((await db('users').where({ id: locked.id }).first()).status).toBe('locked');
  expect(
    (
      await db('user_tokens')
        .where({ tokenHash: hashOpaqueToken(lockedToken) })
        .first()
    ).usedAt,
  ).toBeNull();
  const pending = await createUser({ status: 'pending_verification', emailVerifiedAt: null });
  const token = await resetToken(pending);
  await services().password.resetPassword({ token, newPassword: NEW_PASSWORD });
  expect(await db('users').where({ id: pending.id }).first()).toMatchObject({
    status: 'pending_verification',
    emailVerifiedAt: null,
  });
});

it('change kiểm tra mật khẩu mới nhất, xóa khóa tạm và thu hồi phiên', async () => {
  const user = await createUser();
  await refreshSession(user);
  await resetToken(user);
  await db('users')
    .where({ id: user.id })
    .update({ failedLoginCount: 5, lockedUntil: new Date(NOW.getTime() + 900000) });
  await services().password.changePassword(user.id, {
    currentPassword: OLD_PASSWORD,
    newPassword: NEW_PASSWORD,
  });
  const after = await db('users').where({ id: user.id }).first();
  expect(after).toMatchObject({ status: 'active', failedLoginCount: 0, lockedUntil: null });
  expect(await verifyPassword(NEW_PASSWORD, after.passwordHash)).toBe(true);
  expect((await db('refresh_tokens').where({ userId: user.id }).first()).revokedAt).toEqual(NOW);
  expect((await db('user_tokens').where({ userId: user.id }).first()).usedAt).toEqual(NOW);
});

it.each([
  [{}, 'wrong', 'INVALID_CREDENTIALS'],
  [{ status: 'locked' }, OLD_PASSWORD, 'ACCOUNT_LOCKED'],
  [{ status: 'pending_verification', emailVerifiedAt: null }, OLD_PASSWORD, 'EMAIL_NOT_VERIFIED'],
])('change bị từ chối %j không cập nhật user/token', async (overrides, currentPassword, code) => {
  const user = await createUser(overrides);
  const token = await resetToken(user);
  await expect(
    services().password.changePassword(user.id, { currentPassword, newPassword: NEW_PASSWORD }),
  ).rejects.toMatchObject({ code });
  expect(await db('users').where({ id: user.id }).first()).toEqual(user);
  expect(
    (
      await db('user_tokens')
        .where({ tokenHash: hashOpaqueToken(token) })
        .first()
    ).usedAt,
  ).toBeNull();
});

it('đổi mật khẩu song song chỉ cho một request dùng mật khẩu cũ thành công', async () => {
  const user = await createUser();
  const input = { currentPassword: OLD_PASSWORD, newPassword: NEW_PASSWORD };
  const outcomes = await Promise.allSettled([
    services().password.changePassword(user.id, input),
    services().password.changePassword(user.id, { ...input, newPassword: 'OtherPass789' }),
  ]);
  expect(outcomes.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  expect(outcomes.filter((result) => result.status === 'rejected')[0].reason).toMatchObject({
    code: 'INVALID_CREDENTIALS',
  });
});

it.each(['markResetTokensUsed', 'revokeAllForUser'])(
  'lỗi %s rollback mật khẩu, reset token và phiên',
  async (method) => {
    const user = await createUser();
    const token = await resetToken(user);
    const session = await refreshSession(user);
    const failingRepository = {
      transaction: (callback) =>
        db.transaction((trx) =>
          callback({
            ...createPasswordRepository(trx),
            [method]: async () => {
              throw new Error('test-only-storage-error');
            },
          }),
        ),
    };
    await expect(
      services(failingRepository).password.resetPassword({ token, newPassword: NEW_PASSWORD }),
    ).rejects.toThrow('test-only-storage-error');
    expect(await db('users').where({ id: user.id }).first()).toEqual(user);
    expect(
      (
        await db('user_tokens')
          .where({ tokenHash: hashOpaqueToken(token) })
          .first()
      ).usedAt,
    ).toBeNull();
    expect(
      (
        await db('refresh_tokens')
          .where({ tokenHash: hashOpaqueToken(session.token) })
          .first()
      ).revokedAt,
    ).toBeNull();
  },
);

it('lỗi thu hồi phiên ở lần sai 5 rollback bộ đếm/khóa và không che lỗi DB', async () => {
  const user = await createUser({ failedLoginCount: 4 });
  const failingRepository = {
    transaction: (callback) =>
      db.transaction((trx) =>
        callback({
          ...createPasswordRepository(trx),
          revokeAllForUser: async () => {
            throw new Error('test-only-revoke-error');
          },
        }),
      ),
  };
  await expect(services(failingRepository).attempts.recordFailure(user.id)).rejects.toThrow(
    'test-only-revoke-error',
  );
  expect(await db('users').where({ id: user.id }).first()).toEqual(user);
});

it('logout thu hồi đúng họ kể cả dùng token cũ, không thu hồi họ độc lập', async () => {
  const user = await createUser();
  const original = await refreshSession(user);
  const independent = await refreshSession(user);
  const child = await services().refresh.refresh(original.token);
  await services().password.logout(original.token);
  await services().password.logout(original.token);
  expect(
    (
      await db('refresh_tokens')
        .where({ tokenHash: hashOpaqueToken(child.refreshSession.token) })
        .first()
    ).revokedAt,
  ).toEqual(NOW);
  expect(
    (
      await db('refresh_tokens')
        .where({ tokenHash: hashOpaqueToken(independent.token) })
        .first()
    ).revokedAt,
  ).toBeNull();
});

it('refresh và logout đồng thời không để token con thoát thu hồi', async () => {
  const original = await refreshSession(await createUser());
  await Promise.allSettled([
    services().refresh.refresh(original.token),
    services().password.logout(original.token),
  ]);
  const rows = await db('refresh_tokens');
  expect(rows.length).toBeGreaterThan(0);
  expect(rows.every((row) => row.revokedAt != null)).toBe(true);
});

it('reset và refresh đồng thời không để phiên từ trước reset còn hiệu lực', async () => {
  const user = await createUser();
  const original = await refreshSession(user);
  const token = await resetToken(user);
  const outcomes = await Promise.allSettled([
    services().refresh.refresh(original.token),
    services().password.resetPassword({ token, newPassword: NEW_PASSWORD }),
  ]);
  expect(outcomes[1].status).toBe('fulfilled');
  expect((await db('refresh_tokens')).every((row) => row.revokedAt != null)).toBe(true);
});

it.each(['before-success', 'after-success'])(
  'login không cấp phiên bằng mật khẩu cũ khi reset %s',
  async (timing) => {
    const user = await createUser();
    const token = await resetToken(user);
    const actual = services().attempts;
    const attempts = {
      ...actual,
      recordSuccess: async (...args) => {
        if (timing === 'before-success')
          await services().password.resetPassword({ token, newPassword: NEW_PASSWORD });
        const fresh = await actual.recordSuccess(...args);
        if (timing === 'after-success')
          await services().password.resetPassword({ token, newPassword: NEW_PASSWORD });
        return fresh;
      },
    };
    await expect(
      authService(attempts).login({ email: user.email, password: OLD_PASSWORD }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', status: 401 });
    expect(await db('refresh_tokens')).toHaveLength(0);
  },
);

it.each([
  'findUserByEmailForUpdate',
  'findUserTokenByHash',
  'findUserTokenByHashForUpdate',
  'insertResetToken',
  'updateLoginState',
  'updatePassword',
  'markResetTokensUsed',
])('repository %s yêu cầu transaction', async (method) => {
  await expect(
    Promise.resolve().then(() => repository[method]('test-only-value', {})),
  ).rejects.toThrow('Thao tác này yêu cầu transaction');
});

it('HTTP auth thật: khóa, quên/reset, đăng nhập, đổi mật khẩu và logout', async () => {
  const user = await createUser();
  let email;
  const runtime = services(repository, async (payload) => {
    email = payload;
  });
  const app = express();
  app.use(requestId);
  app.use(express.json({ limit: '100kb' }));
  const authenticate = createAuthenticate({
    jwtConfig: JWT_CONFIG,
    repository: createAuthorizationRepository(db),
    allowTemporaryLock: true,
    now: () => clock,
  });
  app.use(
    '/api/v1/auth',
    createAuthRouter({
      authService: authService(runtime.attempts),
      passwordService: runtime.password,
      refreshService: runtime.refresh,
      authenticate,
      ...createRefreshCookie({ cookieSecure: true }),
      allowedOrigins: [ORIGIN],
    }),
  );
  app.use(errorHandler);
  for (let i = 0; i < 5; i += 1) {
    const failure = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: user.email, password: 'WrongPass123' })
      .expect(401);
    expect(failure.body.error.code).toBe('INVALID_CREDENTIALS');
  }
  const locked = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: user.email, password: OLD_PASSWORD })
    .expect(403);
  expect(locked.body.error.code).toBe('ACCOUNT_LOCKED');
  await request(app).post('/api/v1/auth/forgot-password').send({ email: user.email }).expect(204);
  const token = new URL(email.resetUrl).searchParams.get('token');
  await request(app)
    .post('/api/v1/auth/reset-password')
    .send({ token, newPassword: NEW_PASSWORD })
    .expect(204);
  const login = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: user.email, password: NEW_PASSWORD })
    .expect(200);
  const cookie = login.headers['set-cookie'][0].split(';')[0];
  // Recovery policy must work through the real middleware while temporarily locked.
  await db('users')
    .where({ id: user.id })
    .update({ failedLoginCount: 5, lockedUntil: new Date(clock.getTime() + 900000) });
  await request(app)
    .post('/api/v1/auth/change-password')
    .set('Authorization', `Bearer ${login.body.data.accessToken}`)
    .send({ currentPassword: NEW_PASSWORD, newPassword: OLD_PASSWORD })
    .expect(204);
  expect(await db('users').where({ id: user.id }).first()).toMatchObject({
    failedLoginCount: 0,
    lockedUntil: null,
  });
  const revoked = await request(app)
    .post('/api/v1/auth/refresh')
    .set('Origin', ORIGIN)
    .set('Cookie', cookie)
    .expect(401);
  expect(revoked.body.error.code).toBe('REFRESH_REUSED');
  const latest = await request(app)
    .post('/api/v1/auth/login')
    .send({ email: user.email, password: OLD_PASSWORD })
    .expect(200);
  await request(app)
    .post('/api/v1/auth/logout')
    .set('Origin', ORIGIN)
    .set('Cookie', latest.headers['set-cookie'][0].split(';')[0])
    .expect(204);
  expect((await db('refresh_tokens')).every((row) => row.revokedAt != null)).toBe(true);
}, 15000);
