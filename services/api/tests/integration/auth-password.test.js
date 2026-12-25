import express from 'express';
import request from 'supertest';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { createAuthRouter } from '../../src/modules/auth/auth.routes.js';
import { requestId } from '../../src/middlewares/request-id.js';
import { errorHandler } from '../../src/middlewares/error-handler.js';
import { createRefreshCookie } from '../../src/utils/refresh-cookie.js';
import { AppError } from '../../src/utils/app-error.js';
import { signAccessToken } from '../../src/utils/access-token.js';
import { createAuthenticate } from '../../src/middlewares/authenticate.js';
import { JWT_CONFIG, ORIGIN, NOW } from '../helpers/refresh-fixture.js';

const USER = { id: '11111111-1111-4111-8111-111111111111', role: 'customer', cinemaId: null };
let bearer;
beforeAll(async () => {
  bearer = await signAccessToken(USER, JWT_CONFIG);
});

function fixture({
  authenticate,
  missingAuthenticate = false,
  missingClearCookie = false,
  jsonParser = true,
} = {}) {
  const passwordService = {
    forgotPassword: vi.fn(),
    resetPassword: vi.fn(),
    changePassword: vi.fn(),
    logout: vi.fn(),
  };
  const cookies = createRefreshCookie({ cookieSecure: true });
  const authorizationRepository = {
    findUserForAuth: vi
      .fn()
      .mockResolvedValue({ ...USER, status: 'active', lockedUntil: null, emailVerifiedAt: NOW }),
  };
  const realAuthenticate = createAuthenticate({
    jwtConfig: JWT_CONFIG,
    repository: authorizationRepository,
    allowTemporaryLock: true,
    now: () => NOW,
  });
  const app = express();
  app.use(requestId);
  if (jsonParser) app.use(express.json({ limit: '100kb' }));
  app.use(
    '/api/v1/auth',
    createAuthRouter({
      authService: {},
      passwordService,
      ...cookies,
      clearRefreshCookie: missingClearCookie ? undefined : cookies.clearRefreshCookie,
      allowedOrigins: [ORIGIN],
      authenticate: missingAuthenticate ? undefined : (authenticate ?? realAuthenticate),
    }),
  );
  app.use(errorHandler);
  return { app, passwordService, authorizationRepository };
}
describe('task 1.4 HTTP routes', () => {
  it('forgot nhận email chuẩn hóa, trả 204 và không có token trong body/cookie', async () => {
    const { app, passwordService } = fixture();
    const response = await request(app)
      .post('/api/v1/auth/forgot-password')
      .set('X-Request-Id', 'forgot-http-test')
      .send({ email: ' AN@EXAMPLE.TEST ' })
      .expect(204);
    expect(passwordService.forgotPassword).toHaveBeenCalledWith(
      { email: 'an@example.test' },
      { requestId: 'forgot-http-test' },
    );
    expect(response.text).toBe('');
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.headers['cache-control']).toBe('no-store');
  });
  it.each([
    ['forgot-password', { email: 'invalid' }, 'email'],
    ['reset-password', { token: '', newPassword: 'NewPass123' }, 'token'],
    ['reset-password', { token: 'test-token', newPassword: 'short' }, 'newPassword'],
    ['change-password', { currentPassword: '', newPassword: 'NewPass123' }, 'currentPassword'],
    ['change-password', { currentPassword: 'x', newPassword: '12345678' }, 'newPassword'],
    [
      'change-password',
      { currentPassword: 'á'.repeat(37), newPassword: 'NewPass123' },
      'currentPassword',
    ],
  ])('%s validate lỗi ở trường %s', async (path, body, field) => {
    const { app, passwordService } = fixture();
    const response = await request(app)
      .post(`/api/v1/auth/${path}`)
      .set('Authorization', `Bearer ${bearer}`)
      .send(body)
      .expect(422);
    expect(response.body.error.details).toContainEqual(expect.objectContaining({ field }));
    expect(response.headers['cache-control']).toBe('no-store');
    for (const method of Object.values(passwordService)) expect(method).not.toHaveBeenCalled();
  });
  it('reset trả 204 và xóa cookie đúng Path/cờ', async () => {
    const { app, passwordService } = fixture();
    const input = { token: 'test-only-reset-token', newPassword: 'NewPass123' };
    const response = await request(app).post('/api/v1/auth/reset-password').send(input).expect(204);
    expect(passwordService.resetPassword).toHaveBeenCalledWith(input);
    expect(response.text).toBe('');
    for (const flag of [
      'refresh_token=;',
      'Path=/api/v1/auth',
      'HttpOnly',
      'Secure',
      'SameSite=Strict',
      'Expires=Thu, 01 Jan 1970',
    ])
      expect(response.headers['set-cookie'][0]).toContain(flag);
  });
  it('change lấy userId từ Bearer, không từ JSON, không yêu cầu Origin', async () => {
    const { app, passwordService } = fixture();
    const response = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${bearer}`)
      .send({ currentPassword: 'x', newPassword: 'NewPass123', userId: 'somebody-else' })
      .expect(204);
    expect(passwordService.changePassword).toHaveBeenCalledWith(USER.id, {
      currentPassword: 'x',
      newPassword: 'NewPass123',
    });
    expect(response.text).toBe('');
    expect(response.headers['set-cookie'][0]).toContain('refresh_token=;');
  });
  it('change thiếu middleware cấu hình fail-closed, không gãy khởi tạo router', async () => {
    const { app, passwordService } = fixture({ missingAuthenticate: true });
    const response = await request(app)
      .post('/api/v1/auth/change-password')
      .send({ currentPassword: 'x', newPassword: 'NewPass123' })
      .expect(500);
    expect(response.body.error.code).toBe('INTERNAL_ERROR');
    expect(passwordService.changePassword).not.toHaveBeenCalled();
    await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'an@example.test' })
      .expect(204);
  });
  it.each([undefined, '', 'Bearer invalid-test-token'])(
    'change Bearer thiếu/sai trả 401 trước nghiệp vụ',
    async (authorization) => {
      const { app, passwordService } = fixture();
      const req = request(app)
        .post('/api/v1/auth/change-password')
        .send({ currentPassword: 'x', newPassword: 'NewPass123' });
      if (authorization) req.set('Authorization', authorization);
      await req.expect(401);
      expect(passwordService.changePassword).not.toHaveBeenCalled();
    },
  );
  it.each([
    undefined,
    {},
    { id: USER.id },
    { id: 'bad', role: 'customer' },
    { ...USER, role: 'guest' },
    { ...USER, role: 'staff' },
  ])('middleware không gán user hợp lệ %j bị chặn', async (user) => {
    const { app, passwordService } = fixture({
      authenticate: (req, _res, next) => {
        req.user = user;
        next();
      },
    });
    const response = await request(app)
      .post('/api/v1/auth/change-password')
      .send({ currentPassword: 'x', newPassword: 'NewPass123' })
      .expect(401);
    expect(response.body.error.code).toBe('UNAUTHENTICATED');
    expect(passwordService.changePassword).not.toHaveBeenCalled();
  });
  it.each([undefined, 'null', 'https://evil.example.test'])(
    'logout Origin %s bị chặn trước thu hồi/xóa cookie',
    async (origin) => {
      const { app, passwordService } = fixture();
      const req = request(app)
        .post('/api/v1/auth/logout')
        .set('Cookie', 'refresh_token=test-only-cookie');
      if (origin != null) req.set('Origin', origin);
      const response = await req.expect(403);
      expect(response.body.error.code).toBe('ORIGIN_NOT_ALLOWED');
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(passwordService.logout).not.toHaveBeenCalled();
    },
  );
  it.each([undefined, 'refresh_token=test-only-cookie'])(
    'logout không JSON parser/body, cookie=%s',
    async (cookie) => {
      const { app, passwordService } = fixture({ jsonParser: false });
      const req = request(app).post('/api/v1/auth/logout').set('Origin', ORIGIN);
      if (cookie) req.set('Cookie', cookie);
      const response = await req.expect(204);
      expect(passwordService.logout).toHaveBeenCalledWith(cookie ? 'test-only-cookie' : undefined);
      expect(response.text).toBe('');
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.headers['set-cookie'][0]).toContain('refresh_token=;');
    },
  );
  it.each([
    [
      'reset-password',
      'resetPassword',
      { token: 'test-token', newPassword: 'NewPass123' },
      'INVALID_TOKEN',
      401,
    ],
    [
      'reset-password',
      'resetPassword',
      { token: 'test-token', newPassword: 'NewPass123' },
      'TOKEN_EXPIRED',
      401,
    ],
    [
      'reset-password',
      'resetPassword',
      { token: 'test-token', newPassword: 'NewPass123' },
      'ACCOUNT_LOCKED',
      403,
    ],
    [
      'change-password',
      'changePassword',
      { currentPassword: 'wrong', newPassword: 'NewPass123' },
      'INVALID_CREDENTIALS',
      401,
    ],
    [
      'change-password',
      'changePassword',
      { currentPassword: 'old', newPassword: 'NewPass123' },
      'ACCOUNT_LOCKED',
      403,
    ],
  ])(
    '%s giữ lỗi nghiệp vụ %s và không xóa cookie khi chưa thành công',
    async (path, method, body, code, status) => {
      const { app, passwordService } = fixture();
      passwordService[method].mockRejectedValue(new AppError(code, status, 'Thông báo kiểm thử'));
      const response = await request(app)
        .post(`/api/v1/auth/${path}`)
        .set('Authorization', `Bearer ${bearer}`)
        .send(body)
        .expect(status);
      expect(response.body.error).toMatchObject({
        code,
        requestId: response.headers['x-request-id'],
      });
      expect(response.headers['set-cookie']).toBeUndefined();
    },
  );
  it.each(['reset-password', 'change-password', 'logout'])(
    '%s thiếu clearCookie dừng trước nghiệp vụ',
    async (path) => {
      const { app, passwordService } = fixture({ missingClearCookie: true });
      await request(app)
        .post(`/api/v1/auth/${path}`)
        .set('Origin', ORIGIN)
        .set('Authorization', `Bearer ${bearer}`)
        .send({ currentPassword: 'x', token: 'test-token', newPassword: 'NewPass123' })
        .expect(500);
      for (const method of Object.values(passwordService)) expect(method).not.toHaveBeenCalled();
    },
  );
  it('lỗi DB không lộ nội dung lỗi hoặc xóa cookie', async () => {
    const { app, passwordService } = fixture();
    passwordService.logout.mockRejectedValue(new Error('test-only-sensitive-sql-error'));
    const response = await request(app)
      .post('/api/v1/auth/logout')
      .set('Origin', ORIGIN)
      .expect(500);
    expect(response.body.error.code).toBe('INTERNAL_ERROR');
    expect(response.headers['set-cookie']).toBeUndefined();
    expect(response.text).not.toContain('sensitive');
  });
});
