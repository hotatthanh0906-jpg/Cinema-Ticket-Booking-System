import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';

function createTestApp() {
  const passwordService = {
    forgotPassword: vi.fn(async () => {}),
    resetPassword: vi.fn(async () => {}),
    changePassword: vi.fn(async () => {}),
  };
  const authService = {
    register: vi.fn(),
    verifyEmail: vi.fn(),
    resendVerification: vi.fn(),
    login: vi.fn(async () => ({
      accessToken: 'test-access-token',
      expiresIn: 900,
      user: {
        id: '11111111-1111-4111-8111-111111111111',
        email: 'user@example.test',
        fullName: 'Test User',
        role: 'customer',
        cinemaId: null,
        status: 'active',
      },
      refreshSession: {
        token: 'refresh-token-value',
        expiresAt: new Date(Date.now() + 86_400_000),
      },
    })),
  };

  const app = createApp({
    allowedOrigins: ['http://localhost:5173'],
    dbCheck: async () => {},
    auth: {
      authService,
      passwordService,
      setRefreshCookie: vi.fn(),
      clearRefreshCookie: vi.fn(),
      refreshService: { refresh: vi.fn(), logout: vi.fn() },
    },
  });

  return { app, passwordService, authService };
}

describe('POST /api/v1/auth/forgot-password rate limit (SEC-04)', () => {
  it('giới hạn 5 req/15 phút/IP, req thứ 6 trả 429 không lộ email tồn tại, và không ảnh hưởng login', async () => {
    const { app, passwordService, authService } = createTestApp();

    // 5 request đầu (xen kẽ email tồn tại và không tồn tại) đều trả 204 giống hệt nhau
    const emails = [
      'exists@example.test',
      'missing@example.test',
      'exists@example.test',
      'missing2@example.test',
      'exists@example.test',
    ];
    for (const email of emails) {
      const res = await request(app).post('/api/v1/auth/forgot-password').send({ email });
      expect(res.status).toBe(204);
      expect(res.text).toBe('');
      expect(res.headers['cache-control']).toBe('no-store');
    }
    expect(passwordService.forgotPassword).toHaveBeenCalledTimes(5);

    // Request thứ 6 từ cùng IP trả 429 RATE_LIMITED, không gọi service, không lộ email
    const blocked = await request(app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'exists@example.test' });
    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBeDefined();
    expect(blocked.headers['cache-control']).toBe('no-store');
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(blocked.body.error.message).not.toContain('exists@example.test');
    expect(blocked.body.error.message).not.toMatch(/tồn tại|không tìm thấy/i);
    expect(blocked.body.error.requestId).toBeTruthy();
    expect(passwordService.forgotPassword).toHaveBeenCalledTimes(5);

    // Login dùng bộ đếm riêng nên không bị ảnh hưởng sau khi forgot-password chạm 429
    const loginRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ email: 'user@example.test', password: 'ValidPassword1!' });
    expect(loginRes.status).toBe(200);
    expect(authService.login).toHaveBeenCalledTimes(1);
  });
});
