import express from 'express';
import cookieParser from 'cookie-parser';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { refreshResponseSchema } from '@cinema/shared/auth';
import { createAuthRouter } from '../../src/modules/auth/auth.routes.js';
import { createRefreshCookie } from '../../src/utils/refresh-cookie.js';
import { requestId } from '../../src/middlewares/request-id.js';
import { errorHandler } from '../../src/middlewares/error-handler.js';
import { createHttpLogger } from '../../src/middlewares/http-logger.js';
import { createLogger } from '../../src/utils/logger.js';
import { createRefreshFixture, ORIGIN, RAW_TOKEN, NOW } from '../helpers/refresh-fixture.js';

const ENDPOINT = '/api/v1/auth/refresh';

function fixture({
  globalParser = false,
  cookieSecure = true,
  cookieOverrides = {},
  logLines,
  ...options
} = {}) {
  const context = createRefreshFixture(options);
  const refreshService = { refresh: vi.fn((...args) => context.service.refresh(...args)) };
  const cookies = createRefreshCookie({ cookieSecure });
  const app = express();
  app.use(requestId);
  if (logLines)
    app.use(
      createHttpLogger(
        createLogger({ destination: { write: (chunk) => logLines.push(String(chunk)) } }),
      ),
    );
  if (globalParser) app.use(cookieParser());
  // Deliberately omit express.json and any global cookie parser by default.
  app.use(
    '/api/v1/auth',
    createAuthRouter({
      authService: {},
      refreshService,
      allowedOrigins: [ORIGIN],
      ...cookies,
      ...cookieOverrides,
    }),
  );
  app.use(errorHandler);
  return { ...context, app, refreshService };
}

describe('POST /api/v1/auth/refresh', () => {
  it.each([false, true])(
    'router độc lập hoặc có cookie parser toàn cục=%s',
    async (globalParser) => {
      const { app, refreshService } = fixture({ globalParser });
      const response = await request(app)
        .post(ENDPOINT)
        .set('Origin', ORIGIN)
        .set('Cookie', `refresh_token=${RAW_TOKEN}`)
        .set('X-Request-Id', 'refresh-http-test')
        .set('User-Agent', 'refresh-http-agent')
        .expect(200);
      expect(refreshResponseSchema.parse(response.body)).toEqual(response.body);
      expect(response.body.data.user).not.toHaveProperty('passwordHash');
      expect(response.body.data).not.toHaveProperty('refreshSession');
      expect(JSON.stringify(response.body)).not.toContain(RAW_TOKEN);
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.headers['x-request-id']).toBe('refresh-http-test');
      const cookie = response.headers['set-cookie'][0];
      for (const flag of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/api/v1/auth'])
        expect(cookie).toContain(flag);
      expect(cookie).not.toContain(RAW_TOKEN);
      expect(refreshService.refresh).toHaveBeenCalledWith(RAW_TOKEN, {
        requestId: 'refresh-http-test',
        createdIp: expect.any(String),
        userAgent: 'refresh-http-agent',
      });
    },
  );
  it.each([undefined, 'null', 'https://evil.example.test', `${ORIGIN}.evil.test`])(
    'Origin %s bị chặn trước xử lý phiên, không xóa cookie',
    async (origin) => {
      const { app, refreshService } = fixture();
      const req = request(app).post(ENDPOINT).set('Cookie', `refresh_token=${RAW_TOKEN}`);
      if (origin != null) req.set('Origin', origin);
      const response = await req.expect(403);
      expect(response.body.error).toMatchObject({
        code: 'ORIGIN_NOT_ALLOWED',
        requestId: response.headers['x-request-id'],
      });
      expect(response.headers['cache-control']).toBe('no-store');
      expect(response.headers['set-cookie']).toBeUndefined();
      expect(refreshService.refresh).not.toHaveBeenCalled();
    },
  );
  it.each([
    [undefined, {}, 401, 'UNAUTHENTICATED'],
    ['refresh_token=', {}, 401, 'INVALID_TOKEN'],
    ['refresh_token=j%3A%7B%7D', {}, 401, 'INVALID_TOKEN'],
    [`refresh_token=${RAW_TOKEN}`, { token: { expiresAt: NOW } }, 401, 'TOKEN_EXPIRED'],
    [
      `refresh_token=${RAW_TOKEN}`,
      { token: { revokedAt: NOW, expiresAt: NOW } },
      401,
      'REFRESH_REUSED',
    ],
    [`refresh_token=${RAW_TOKEN}`, { user: { status: 'locked' } }, 403, 'ACCOUNT_LOCKED'],
    [
      `refresh_token=${RAW_TOKEN}`,
      { user: { lockedUntil: new Date('2030-01-02T00:00:00Z') } },
      403,
      'ACCOUNT_LOCKED',
    ],
    [
      `refresh_token=${RAW_TOKEN}`,
      { user: { status: 'pending_verification' } },
      403,
      'EMAIL_NOT_VERIFIED',
    ],
  ])('cookie %s trả %s khi phiên không hợp lệ', async (cookie, options, status, code) => {
    const { app, repository } = fixture(options);
    const req = request(app).post(ENDPOINT).set('Origin', ORIGIN);
    if (cookie != null) req.set('Cookie', cookie);
    const response = await req.expect(status);
    expect(response.body.error).toMatchObject({
      code,
      details: [],
      requestId: response.headers['x-request-id'],
    });
    expect(response.headers['set-cookie'][0]).toContain('refresh_token=;');
    expect(response.headers['set-cookie'][0]).toContain('Path=/api/v1/auth');
    expect(response.headers['set-cookie'][0]).toContain('Expires=Thu, 01 Jan 1970');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(repository.insert).not.toHaveBeenCalled();
    expect(response.body).not.toHaveProperty('data');
  });
  it('token không tìm thấy trả INVALID_TOKEN', async () => {
    const { app, repository } = fixture();
    repository.findByHash.mockResolvedValue(undefined);
    const response = await request(app)
      .post(ENDPOINT)
      .set('Origin', ORIGIN)
      .set('Cookie', 'refresh_token=unknown-test-token')
      .expect(401);
    expect(response.body.error.code).toBe('INVALID_TOKEN');
  });
  it('lỗi lưu trữ trả 500 an toàn và giữ cookie để có thể thử lại', async () => {
    const { app, repository } = fixture();
    repository.insert.mockRejectedValue(new Error('test-only-sensitive-storage-details'));
    const response = await request(app)
      .post(ENDPOINT)
      .set('Origin', ORIGIN)
      .set('Cookie', `refresh_token=${RAW_TOKEN}`)
      .expect(500);
    expect(response.body.error.code).toBe('INTERNAL_ERROR');
    expect(JSON.stringify(response.body)).not.toContain('sensitive');
    expect(response.headers['set-cookie']).toBeUndefined();
  });
  it.each(['setRefreshCookie', 'clearRefreshCookie'])(
    'thiếu %s trả 500 trước khi thay đổi phiên',
    async (name) => {
      const { app, refreshService } = fixture({ cookieOverrides: { [name]: undefined } });
      const response = await request(app)
        .post(ENDPOINT)
        .set('Origin', ORIGIN)
        .set('Cookie', `refresh_token=${RAW_TOKEN}`)
        .expect(500);
      expect(refreshService.refresh).not.toHaveBeenCalled();
      expect(response.headers['set-cookie']).toBeUndefined();
    },
  );

  it('logger không ghi token trong cookie, Set-Cookie hoặc JSON response', async () => {
    const logLines = [];
    const { app } = fixture({ logLines });
    const response = await request(app)
      .post(ENDPOINT)
      .set('Origin', ORIGIN)
      .set('Cookie', `refresh_token=${RAW_TOKEN}`)
      .expect(200);
    const newToken = response.headers['set-cookie'][0].split(';')[0].split('=')[1];
    const logs = logLines.join('');
    expect(logs.length).toBeGreaterThan(0);
    for (const token of [RAW_TOKEN, newToken, response.body.data.accessToken])
      expect(logs).not.toContain(token);
  });

  it('HTTP dev có thể tắt Secure theo cấu hình', async () => {
    const { app } = fixture({ cookieSecure: false });
    const response = await request(app)
      .post(ENDPOINT)
      .set('Origin', ORIGIN)
      .set('Cookie', `refresh_token=${RAW_TOKEN}`)
      .expect(200);
    expect(response.headers['set-cookie'][0]).not.toContain('; Secure');
    expect(response.headers['set-cookie'][0]).toContain('; HttpOnly');
  });
});
