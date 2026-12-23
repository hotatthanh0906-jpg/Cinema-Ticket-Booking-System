import { beforeAll, describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { requestId } from '../../src/middlewares/request-id.js';
import { errorHandler } from '../../src/middlewares/error-handler.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { createAuthRouter } from '../../src/modules/auth/auth.routes.js';
import { loadJwtConfig } from '../../src/config/jwt-config.js';
import { hashPassword } from '../../src/utils/password.js';
import { loginResponseSchema } from '@cinema/shared/auth';
import { AppError } from '../../src/utils/app-error.js';

const ENDPOINT = '/api/v1/auth/login';
const USER_ID = '11111111-1111-4111-8111-111111111111';

const LOGIN_INPUT = {
  email: 'an@example.com',
  password: 'TestPass123',
};

const JWT_CONFIG = loadJwtConfig({
  JWT_SECRET: 'test-only-' + 'x'.repeat(22),
  JWT_ISSUER: 'cinema-core',
  JWT_AUDIENCE: 'cinema-web',
  ACCESS_TOKEN_TTL_SECONDS: '900',
});

let passwordHash;

beforeAll(async () => {
  passwordHash = await hashPassword(LOGIN_INPUT.password);
});

function createFixture(userOverrides = {}) {
  const repository = {
    findUserByEmail: vi.fn().mockResolvedValue({
      id: USER_ID,
      email: LOGIN_INPUT.email,
      fullName: 'Nguyễn Văn An',
      passwordHash,
      role: 'customer',
      cinemaId: null,
      status: 'active',
      emailVerifiedAt: new Date('2026-12-19T00:00:00Z'),
      lockedUntil: null,
      ...userOverrides,
    }),
  };

  const loginAttempts = {
    recordFailure: vi.fn().mockResolvedValue(undefined),
    recordSuccess: vi.fn().mockResolvedValue(undefined),
  };

  const refreshSession = {
    token: 'test-only-refresh-token',
    expiresAt: new Date('2026-12-27T00:00:00Z'),
  };

  const createRefreshSession = vi.fn().mockResolvedValue(refreshSession);

  const setRefreshCookie = vi.fn((res, session) =>
    res.cookie('refresh_token', session.token, {
      httpOnly: true,
      secure: true,
      sameSite: 'strict',
      path: '/api/v1/auth',
      expires: session.expiresAt,
    }),
  );

  const authService = createAuthService({
    repository,
    sendEmailVerification: vi.fn(),
    webBaseUrl: 'https://cinema.example.test',
    logger: { warn: vi.fn() },
    jwtConfig: JWT_CONFIG,
    dummyPasswordHash: passwordHash,
    loginAttempts,
    createRefreshSession,
    now: () => new Date('2026-12-20T00:00:00Z'),
  });

  const app = express();

  app.use(requestId);
  app.use(express.json({ limit: '100kb' }));
  app.use('/api/v1/auth', createAuthRouter({ authService, setRefreshCookie }));
  app.use(errorHandler);

  return {
    app,
    repository,
    loginAttempts,
    createRefreshSession,
    setRefreshCookie,
    refreshSession,
  };
}

describe('POST /api/v1/auth/login', () => {
  it('trả 200 đúng contract và chuyển phiên refresh sang cookie', async () => {
    const { app, repository, createRefreshSession, setRefreshCookie, refreshSession } =
      createFixture();

    const response = await request(app)
      .post(ENDPOINT)
      .set('X-Request-Id', 'login-http-test')
      .set('User-Agent', 'auth-http-test')
      .send({
        ...LOGIN_INPUT,
        email: ' AN@EXAMPLE.COM ',
      })
      .expect(200);
    expect(loginResponseSchema.parse(response.body)).toEqual(response.body);
    expect(response.body).toEqual({
      data: {
        accessToken: expect.any(String),
        expiresIn: 900,
        user: {
          id: USER_ID,
          email: LOGIN_INPUT.email,
          fullName: 'Nguyễn Văn An',
          role: 'customer',
          cinemaId: null,
        },
      },
    });

    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['x-request-id']).toBe('login-http-test');

    expect(repository.findUserByEmail).toHaveBeenCalledWith(LOGIN_INPUT.email);

    expect(createRefreshSession).toHaveBeenCalledWith({
      userId: USER_ID,
      createdIp: expect.any(String),
      userAgent: 'auth-http-test',
      requestId: 'login-http-test',
    });

    expect(setRefreshCookie).toHaveBeenCalledTimes(1);
    expect(setRefreshCookie.mock.calls[0][1]).toEqual(refreshSession);

    expect(response.headers['set-cookie']).toEqual([
      expect.stringContaining(`refresh_token=${refreshSession.token}`),
    ]);
  });

  it('trả cùng lỗi khi email không tồn tại hoặc mật khẩu sai', async () => {
    const missing = createFixture();
    const wrong = createFixture();

    missing.repository.findUserByEmail.mockResolvedValue(undefined);

    const missingResponse = await request(missing.app)
      .post(ENDPOINT)
      .set('X-Request-Id', 'invalid-login-test')
      .send({
        ...LOGIN_INPUT,
        email: 'missing@example.com',
      })
      .expect(401);

    const wrongResponse = await request(wrong.app)
      .post(ENDPOINT)
      .set('X-Request-Id', 'invalid-login-test')
      .send({
        ...LOGIN_INPUT,
        password: 'WrongPass123',
      })
      .expect(401);

    expect(missingResponse.body).toEqual({
      error: {
        code: 'INVALID_CREDENTIALS',
        message: 'Email hoặc mật khẩu không đúng',
        details: [],
        requestId: 'invalid-login-test',
      },
    });

    expect(wrongResponse.body).toEqual(missingResponse.body);

    expect(missingResponse.headers['set-cookie']).toBeUndefined();
    expect(wrongResponse.headers['set-cookie']).toBeUndefined();

    for (const fixture of [missing, wrong]) {
      expect(fixture.createRefreshSession).not.toHaveBeenCalled();
      expect(fixture.setRefreshCookie).not.toHaveBeenCalled();
    }

    expect(missing.loginAttempts.recordFailure).not.toHaveBeenCalled();
    expect(wrong.loginAttempts.recordFailure).toHaveBeenCalledWith(USER_ID, {
      requestId: 'invalid-login-test',
    });
  });

  it.each([
    ['khóa quản trị', { status: 'locked' }],
    ['khóa tạm', { lockedUntil: new Date('2026-12-20T00:15:00Z') }],
    ['chưa xác thực', { status: 'pending_verification', emailVerifiedAt: null }],
  ])(
    'trả lỗi 401 giống email không tồn tại khi sai mật khẩu tài khoản %s',
    async (_name, overrides) => {
      const fixture = createFixture(overrides);
      const response = await request(fixture.app)
        .post(ENDPOINT)
        .set('X-Request-Id', 'wrong-password-state-test')
        .send({ ...LOGIN_INPUT, password: 'WrongPass123' })
        .expect(401);
      expect(response.body).toEqual({
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'Email hoặc mật khẩu không đúng',
          details: [],
          requestId: 'wrong-password-state-test',
        },
      });
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(fixture.setRefreshCookie).not.toHaveBeenCalled();
      expect(fixture.createRefreshSession).not.toHaveBeenCalled();
      expect(fixture.loginAttempts.recordSuccess).not.toHaveBeenCalled();
    },
  );

  it('không tiết lộ khóa vừa kích hoạt trong response mật khẩu sai', async () => {
    const fixture = createFixture();
    fixture.loginAttempts.recordFailure.mockRejectedValue(
      new AppError('ACCOUNT_LOCKED', 403, 'Tài khoản đang bị khóa'),
    );
    const response = await request(fixture.app)
      .post(ENDPOINT)
      .send({ ...LOGIN_INPUT, password: 'WrongPass123' })
      .expect(401);
    expect(response.body.error.code).toBe('INVALID_CREDENTIALS');
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(fixture.createRefreshSession).not.toHaveBeenCalled();
  });

  it.each([
    [
      'chưa xác thực email',
      { status: 'pending_verification', emailVerifiedAt: null },
      'EMAIL_NOT_VERIFIED',
    ],
    ['bị khóa quản trị', { status: 'locked' }, 'ACCOUNT_LOCKED'],
    ['đang khóa tạm', { lockedUntil: new Date('2026-12-20T00:15:00Z') }, 'ACCOUNT_LOCKED'],
  ])('trả 403 khi tài khoản %s', async (_name, overrides, code) => {
    const { app, createRefreshSession, setRefreshCookie } = createFixture(overrides);

    const response = await request(app).post(ENDPOINT).send(LOGIN_INPUT).expect(403);

    expect(response.body).toEqual({
      error: {
        code,
        message: expect.any(String),
        details: [],
        requestId: expect.any(String),
      },
    });

    expect(response.body.error.requestId).toBe(response.headers['x-request-id']);
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(createRefreshSession).not.toHaveBeenCalled();
    expect(setRefreshCookie).not.toHaveBeenCalled();
  });

  it.each([
    ['email', 'sai-email'],
    ['password', ''],
    ['password', 'á'.repeat(37)],
  ])('trả 422 khi trường %s không hợp lệ', async (field, value) => {
    const fixture = createFixture();

    const response = await request(fixture.app)
      .post(ENDPOINT)
      .send({
        ...LOGIN_INPUT,
        [field]: value,
      })
      .expect(422);

    expect(response.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      requestId: expect.any(String),
    });

    expect(response.body.error.details).toContainEqual({
      field,
      message: expect.any(String),
    });

    expect(response.body.error.requestId).toBe(response.headers['x-request-id']);

    expect(fixture.repository.findUserByEmail).not.toHaveBeenCalled();
    expect(fixture.createRefreshSession).not.toHaveBeenCalled();
    expect(fixture.setRefreshCookie).not.toHaveBeenCalled();
    expect(response.headers['set-cookie']).toBeUndefined();
  });

  it.each(['createRefreshSession', 'setRefreshCookie'])(
    'trả 500 an toàn khi %s thất bại',
    async (dependency) => {
      const fixture = createFixture();

      fixture[dependency].mockRejectedValue(new Error('test-only-login-dependency-error'));

      const response = await request(fixture.app).post(ENDPOINT).send(LOGIN_INPUT).expect(500);

      expect(response.body).toEqual({
        error: {
          code: 'INTERNAL_ERROR',
          message: 'Đã xảy ra lỗi máy chủ',
          details: [],
          requestId: expect.any(String),
        },
      });

      expect(response.body.error.requestId).toBe(response.headers['x-request-id']);
      expect(fixture[dependency]).toHaveBeenCalledTimes(1);
      expect(response.headers['set-cookie']).toBeUndefined();
    },
  );

  it('trả 500 trước khi gọi service nếu thiếu hàm đặt cookie', async () => {
    const authService = { login: vi.fn() };
    const app = express();

    app.use(requestId);
    app.use(express.json({ limit: '100kb' }));
    app.use('/api/v1/auth', createAuthRouter({ authService }));
    app.use(errorHandler);

    const response = await request(app).post(ENDPOINT).send(LOGIN_INPUT).expect(500);

    expect(response.body.error).toMatchObject({
      code: 'INTERNAL_ERROR',
      message: 'Đã xảy ra lỗi máy chủ',
    });

    expect(authService.login).not.toHaveBeenCalled();
    expect(response.headers['set-cookie']).toBeUndefined();
  });
});
