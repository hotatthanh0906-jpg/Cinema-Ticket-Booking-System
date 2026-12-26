import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { buildOpenApiDocument, createOpenApiRegistry } from '../../src/docs/openapi.js';

const SHOWTIME_ID = '11111111-1111-4111-8111-111111111111';

describe('Route mounting framework & OpenAPI registry', () => {
  it('GET /health giữ nguyên phản hồi 200 khi không truyền router phụ thuộc', async () => {
    const app = createApp({ dbCheck: async () => true });

    const res = await request(app).get('/health');

    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: {
        status: 'ok',
        service: 'api',
        database: 'up',
      },
    });
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('mount seatStatusService qua mountRoutes và trả đúng response kèm Cache-Control: no-store', async () => {
    const payload = {
      data: {
        showtimeId: SHOWTIME_ID,
        roomName: 'Phòng 1',
        rows: ['A'],
        seats: [
          {
            id: '22222222-2222-4222-8222-222222222222',
            row: 'A',
            number: 1,
            colSpan: 1,
            type: 'standard',
            status: 'available',
            price: 95000,
          },
        ],
      },
      serverTime: '2026-12-20T12:30:00.000Z',
    };
    const seatStatusService = {
      getSeatStatus: vi.fn().mockResolvedValue(payload),
    };
    const app = createApp({
      dbCheck: async () => true,
      seatStatusService,
      allowedOrigins: ['https://cinema.example.test'],
    });

    const res = await request(app)
      .get(`/api/v1/showtimes/${SHOWTIME_ID}/seats`)
      .set('Origin', 'https://cinema.example.test');

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.headers['access-control-allow-origin']).toBe('https://cinema.example.test');
    expect(res.headers['ratelimit']).toBeDefined();
    expect(res.body).toEqual(payload);
    expect(seatStatusService.getSeatStatus).toHaveBeenCalledWith({
      showtimeId: SHOWTIME_ID,
      actor: null,
    });
  });

  it('route lạ trả 404 theo đúng định dạng lỗi chung và gắn X-Request-Id', async () => {
    const app = createApp({ dbCheck: async () => true });

    const resApi = await request(app)
      .get('/api/v1/khong-ton-tai')
      .set('X-Request-Id', 'req-test-404');

    expect(resApi.status).toBe(404);
    expect(resApi.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Không tìm thấy đường dẫn yêu cầu.',
        details: [],
        requestId: 'req-test-404',
      },
    });

    const resRoot = await request(app).get('/duong-dan-la');
    expect(resRoot.status).toBe(404);
    expect(resRoot.body.error.code).toBe('NOT_FOUND');
    expect(resRoot.body.error.requestId).toBe(resRoot.headers['x-request-id']);
  });

  it('OpenAPI registry chung chứa /health, auth và seat-status không trùng operationId', async () => {
    const registry = createOpenApiRegistry();
    const doc = buildOpenApiDocument(registry);

    expect(doc.openapi).toBe('3.1.0');
    expect(doc.paths['/health']).toBeDefined();
    expect(doc.paths['/api/v1/auth/register']).toBeDefined();
    expect(doc.paths['/api/v1/auth/login']).toBeDefined();
    expect(doc.paths['/api/v1/showtimes/{id}/seats']).toBeDefined();

    const app = createApp({ dbCheck: async () => true });
    const res = await request(app).get('/openapi.json');
    expect(res.status).toBe(200);
    expect(res.body.openapi).toBe('3.1.0');
    expect(res.body.paths['/api/v1/showtimes/{id}/seats']).toBeDefined();
    expect(res.body.paths['/api/v1/auth/refresh']).toBeDefined();
    expect(res.body.paths['/api/v1/auth/logout']).toBeDefined();
    expect(res.body.paths['/api/v1/auth/change-password']).toBeDefined();
  });

  it('parser JSON ở /api/v1 xử lý hợp lệ, sai cú pháp (400) và quá lớn (413)', async () => {
    const authService = {
      login: vi.fn().mockResolvedValue({
        accessToken: 'token-123',
        expiresIn: 900,
        user: {
          id: SHOWTIME_ID,
          email: 'user@example.com',
          fullName: 'Test User',
          role: 'customer',
          cinemaId: null,
        },
        refreshSession: { token: 'refresh-123', expiresAt: new Date('2026-12-30T00:00:00.000Z') },
      }),
    };
    const app = createApp({
      dbCheck: async () => true,
      authService,
      setRefreshCookie: vi.fn(),
    });

    const okRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Origin', 'http://localhost:5173')
      .send({ email: 'user@example.com', password: 'password123' });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.accessToken).toBe('token-123');
    expect(okRes.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(okRes.headers['ratelimit']).toBeDefined();

    const badJsonRes = await request(app)
      .post('/api/v1/auth/login')
      .set('Content-Type', 'application/json')
      .send('{"email":');
    expect(badJsonRes.status).toBe(400);
    expect(badJsonRes.body.error.code).toBe('BAD_REQUEST');

    const tooLargeRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'user@example.com', password: 'a'.repeat(110 * 1024) });
    expect(tooLargeRes.status).toBe(413);
    expect(tooLargeRes.body.error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('chuyển đủ refreshService, clearRefreshCookie, allowedOrigins, passwordService và authenticate vào createAuthRouter', async () => {
    const userId = '33333333-3333-4333-8333-333333333333';
    const setRefreshCookie = vi.fn();
    const clearRefreshCookie = vi.fn();
    const refreshService = {
      refresh: vi.fn().mockResolvedValue({
        accessToken: 'new-access-token',
        expiresIn: 900,
        user: {
          id: userId,
          email: 'user@example.com',
          fullName: 'Test User',
          role: 'customer',
          cinemaId: null,
        },
        refreshSession: { token: 'new-refresh', expiresAt: new Date('2026-12-30T00:00:00.000Z') },
      }),
    };
    const passwordService = {
      forgotPassword: vi.fn().mockResolvedValue(undefined),
      resetPassword: vi.fn().mockResolvedValue(undefined),
      changePassword: vi.fn().mockResolvedValue(undefined),
      logout: vi.fn().mockResolvedValue(undefined),
    };
    const authenticate = vi.fn((req, _res, next) => {
      req.user = { id: userId, role: 'customer', cinemaId: null };
      next();
    });

    const app = createApp({
      dbCheck: async () => true,
      authService: {},
      setRefreshCookie,
      clearRefreshCookie,
      refreshService,
      allowedOrigins: ['http://localhost:5173'],
      passwordService,
      authenticate,
    });

    const blockedRefresh = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', 'http://evil.example.com')
      .set('Cookie', ['refresh_token=old-token']);
    expect(blockedRefresh.status).toBe(403);
    expect(blockedRefresh.body.error.code).toBe('ORIGIN_NOT_ALLOWED');

    const refreshRes = await request(app)
      .post('/api/v1/auth/refresh')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', ['refresh_token=old-token']);
    expect(refreshRes.status).toBe(200);
    expect(refreshRes.body.data.accessToken).toBe('new-access-token');
    expect(refreshService.refresh).toHaveBeenCalledWith(
      'old-token',
      expect.objectContaining({ requestId: expect.any(String) }),
    );
    expect(setRefreshCookie).toHaveBeenCalledTimes(1);

    const logoutRes = await request(app)
      .post('/api/v1/auth/logout')
      .set('Origin', 'http://localhost:5173')
      .set('Cookie', ['refresh_token=old-token']);
    expect(logoutRes.status).toBe(204);
    expect(passwordService.logout).toHaveBeenCalledWith('old-token');
    expect(clearRefreshCookie).toHaveBeenCalledTimes(1);

    const changePwdRes = await request(app)
      .post('/api/v1/auth/change-password')
      .send({ currentPassword: 'OldPassword123!', newPassword: 'NewPassword456!' });
    expect(changePwdRes.status).toBe(204);
    expect(authenticate).toHaveBeenCalledTimes(1);
    expect(passwordService.changePassword).toHaveBeenCalledWith(userId, {
      currentPassword: 'OldPassword123!',
      newPassword: 'NewPassword456!',
    });
    expect(clearRefreshCookie).toHaveBeenCalledTimes(2);
  });
});
