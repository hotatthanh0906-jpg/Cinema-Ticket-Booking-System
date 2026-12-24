import { randomUUID } from 'node:crypto';
import express from 'express';
import knex from 'knex';
import pino from 'pino';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  authErrorResponseSchema,
  loginResponseSchema,
  registerResponseSchema,
} from '@cinema/shared/auth';
import { createKnexConfig } from '@cinema/shared/knex-config';
import { up as upCinemas } from '../../migrations/001_cinemas.js';
import { up as upUsers } from '../../migrations/002_users.js';
import { createApp } from '../../src/app.js';
import { db as appDb } from '../../src/db.js';
import { errorHandler } from '../../src/middlewares/error-handler.js';
import { requestId } from '../../src/middlewares/request-id.js';
import { createAuthRepository } from '../../src/modules/auth/auth.repository.js';
import { createAuthRouter } from '../../src/modules/auth/auth.routes.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { verifyAccessToken } from '../../src/utils/access-token.js';
import { hashOpaqueToken } from '../../src/utils/opaque-token.js';
import { hashPassword } from '../../src/utils/password.js';

const schema = `api_pg_test_${randomUUID().replaceAll('-', '')}`;
const PASSWORD = 'MatKhauHopLe123';
const JWT_CONFIG = {
  issuer: 'cinema-core',
  audience: 'cinema-web',
  accessTokenTtlSeconds: 900,
  secretKey: new TextEncoder().encode('test-only-jwt-secret-key-32-bytes!'),
};

let db, trx, healthApp, authApp;
const sentEmails = [];
const setRefreshCookie = vi.fn();
const loginAttempts = { recordFailure: vi.fn(), recordSuccess: vi.fn() };
const tokenFrom = (i) => new URL(sentEmails[i].verifyUrl).searchParams.get('token');

function assertTestDb(url, label) {
  let pathname;
  try {
    pathname = new URL(url).pathname;
  } catch {
    // Không làm lộ chuỗi kết nối trong lỗi kiểm thử.
  }
  if (pathname !== '/cinema_core_test') {
    throw new Error(`Yêu cầu ${label} trỏ tới cơ sở dữ liệu cinema_core_test.`);
  }
}

const postAuth = (path, body, reqId) =>
  request(authApp).post(`/api/v1/auth${path}`).set('X-Request-Id', reqId).send(body);

async function postError(path, body, status, code, reqId) {
  const res = await postAuth(path, body, reqId);
  expect(res.status).toBe(status);
  expect(res.headers['x-request-id']).toBe(reqId);
  expect(authErrorResponseSchema.parse(res.body).error).toMatchObject({ code, requestId: reqId });
}

async function registerUser(email, reqId, phone) {
  const body = { email, password: PASSWORD, fullName: 'Nguyễn Văn An', phone };
  const res = await postAuth('/register', body, reqId);
  const token = sentEmails.length ? tokenFrom(sentEmails.length - 1) : null;
  return { res, token, userId: res.body?.data?.id };
}

beforeAll(async () => {
  const connection = process.env.TEST_DATABASE_URL;
  assertTestDb(connection, 'TEST_DATABASE_URL');
  assertTestDb(appDb.client.config.connection?.connectionString, 'appDb');

  db = knex(createKnexConfig({ connectionString: connection, dbSchema: 'public', poolMax: 2 }));
  trx = await db.transaction();
  await trx.schema.createSchema(schema);
  await trx.raw('SET LOCAL search_path TO ??, public', [schema]);
  await upCinemas(trx);
  await upUsers(trx);
  const { rows } = await trx.raw('SELECT current_schema() AS current_schema');
  expect(rows[0].currentSchema).toBe(schema);

  const logger = pino({ level: 'silent' });
  healthApp = createApp({ logger });
  const authService = createAuthService({
    repository: createAuthRepository(trx),
    webBaseUrl: 'https://cinema.example.test',
    logger,
    jwtConfig: JWT_CONFIG,
    dummyPasswordHash: await hashPassword('TestOnlyDummy123'),
    loginAttempts,
    createRefreshSession: vi.fn(async ({ userId }) => ({ token: `test-only-refresh-${userId}` })),
    sendEmailVerification: async (mail) => void sentEmails.push(mail),
  });
  authApp = express()
    .use(requestId)
    .use(express.json())
    .use('/api/v1/auth', createAuthRouter({ authService, setRefreshCookie }))
    .use(errorHandler);
});

afterEach(() => {
  sentEmails.length = 0;
  vi.clearAllMocks();
});

afterAll(async () => {
  try {
    await trx?.rollback();
  } finally {
    await Promise.allSettled([db?.destroy(), appDb.destroy()]);
  }
});

describe('Tích hợp HTTP với PostgreSQL thật', () => {
  it('trả về 200 từ createApp /health khi kết nối PostgreSQL thật', async () => {
    const res = await request(healthApp).get('/health').set('X-Request-Id', 'r-health');
    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBe('r-health');
    expect(res.body).toEqual({ data: { status: 'ok', service: 'api', database: 'up' } });
  });

  it('đăng ký mới 201, lưu DB đúng trạng thái và từ chối trùng email 409', async () => {
    const { res, token, userId } = await registerUser('  Reg@Ex.Test  ', 'r-reg', '0901234567');
    expect(res.status).toBe(201);
    expect(res.headers).toMatchObject({ 'x-request-id': 'r-reg', 'cache-control': 'no-store' });
    expect(res.headers.location).toBe(`/api/v1/users/${userId}`);
    expect(registerResponseSchema.parse(res.body).data.email).toBe('reg@ex.test');

    const user = await trx('users').where({ id: userId }).first();
    expect(user).toMatchObject({
      phone: '+84901234567',
      status: 'pending_verification',
      emailVerifiedAt: null,
    });
    expect(user.passwordHash).not.toBe(PASSWORD);
    const saved = await trx('user_tokens').where({ userId }).first();
    expect(saved).toMatchObject({
      purpose: 'email_verification',
      tokenHash: hashOpaqueToken(token),
      usedAt: null,
    });

    const dupBody = { email: 'REG@ex.test', password: PASSWORD, fullName: 'Trùng' };
    await postError('/register', dupBody, 409, 'EMAIL_TAKEN', 'r-dup');
    expect(sentEmails).toHaveLength(1);
  });

  it('gửi lại 204, xác thực email 204 và từ chối token dùng lại 401', async () => {
    const { token: first, userId } = await registerUser('verify@ex.test', 'r-v0');
    const resend = await postAuth('/resend-verification', { email: 'VERIFY@ex.test' }, 'r-res');
    expect(resend).toMatchObject({ status: 204, text: '' });
    expect(resend.headers['x-request-id']).toBe('r-res');
    expect(sentEmails).toHaveLength(2);

    const second = tokenFrom(1);
    const secondHash = hashOpaqueToken(second);
    const rows = await trx('user_tokens').where({ userId });
    expect(rows.map((r) => r.tokenHash).sort()).toEqual(
      [hashOpaqueToken(first), secondHash].sort(),
    );
    expect(rows.every((r) => r.usedAt === null)).toBe(true);

    const verify = await postAuth('/verify-email', { token: second }, 'r-ver');
    expect(verify.status).toBe(204);
    expect(verify.headers['x-request-id']).toBe('r-ver');

    const user = await trx('users').where({ id: userId }).first();
    expect(user.status).toBe('active');
    expect(user.emailVerifiedAt).toBeInstanceOf(Date);
    expect(
      (await trx('user_tokens').where({ tokenHash: secondHash }).first()).usedAt,
    ).toBeInstanceOf(Date);

    await postError('/verify-email', { token: second }, 401, 'INVALID_TOKEN', 'r-use');
  });

  it('chặn đăng nhập chưa xác thực 403 và cho đăng nhập 200 sau khi xác thực', async () => {
    const email = 'login@ex.test';
    const { token, userId } = await registerUser(email, 'r-l0');
    await postError('/login', { email, password: PASSWORD }, 403, 'EMAIL_NOT_VERIFIED', 'r-l403');
    expect(setRefreshCookie).not.toHaveBeenCalled();

    expect((await postAuth('/verify-email', { token }, 'r-lver')).status).toBe(204);

    const res = await postAuth('/login', { email, password: PASSWORD }, 'r-l200');
    expect(res.status).toBe(200);
    expect(res.headers).toMatchObject({ 'x-request-id': 'r-l200', 'cache-control': 'no-store' });
    const { accessToken } = loginResponseSchema.parse(res.body).data;
    const claims = await verifyAccessToken(accessToken, JWT_CONFIG);
    expect(claims).toEqual({ id: userId, role: 'customer', cinemaId: null });
    expect(setRefreshCookie).toHaveBeenCalledTimes(1);
  });
});
