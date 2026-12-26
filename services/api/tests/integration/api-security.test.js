import crypto from 'node:crypto';
import express from 'express';
import pino from 'pino';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signWebhookPayload } from '@cinema/shared/webhooks';
import { createApp } from '../../src/app.js';
import { createApiSecurity } from '../../src/middlewares/security.js';
import { requestId } from '../../src/middlewares/request-id.js';
import { errorHandler } from '../../src/middlewares/error-handler.js';
import { createAuthRouter } from '../../src/modules/auth/auth.routes.js';
import { createRefreshCookie } from '../../src/utils/refresh-cookie.js';

const ORIGIN = 'https://cinema.example.test';
const LOGIN = '/api/v1/auth/login';
const INPUT = { email: 'an@example.test', password: 'TestPass123' };
const logger = pino({ level: 'silent' });
const user = {
  id: '11111111-1111-4111-8111-111111111111',
  email: INPUT.email,
  fullName: 'Nguyễn Văn An',
  role: 'customer',
  cinemaId: null,
};

function fixture(options = {}) {
  const session = { token: 'test-only-refresh', expiresAt: new Date(Date.now() + 86400000) };
  const result = { accessToken: 'test-only-access', expiresIn: 900, user, refreshSession: session };
  const authService = {
    login: vi.fn().mockResolvedValue(result),
    register: vi.fn().mockResolvedValue({ ...user, status: 'pending_verification' }),
  };
  const refreshService = { refresh: vi.fn().mockResolvedValue(result) };
  const passwordService = { logout: vi.fn().mockResolvedValue(undefined) };
  const auth = {
    authService,
    refreshService,
    passwordService,
    ...createRefreshCookie({ cookieSecure: false }),
  };
  const app = createApp({ logger, allowedOrigins: [ORIGIN], auth, ...options });
  return { app, auth, authService, refreshService, passwordService };
}

afterEach(() => vi.useRealTimers());

describe('Helmet và tài nguyên HTML', () => {
  it('gắn header bảo mật và requestId lên API, kể cả lỗi', async () => {
    const { app } = fixture();
    const res = await request(app).post(LOGIN).send({});
    expect(res.status).toBe(422);
    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['strict-transport-security']).toContain('max-age=');
    expect(res.headers['content-security-policy']).toContain("script-src 'self'");
    expect(res.body.error.requestId).toBe(res.headers['x-request-id']);
  });

  it('Swagger UI và các script/css/favicon được phục vụ trên HTTP cục bộ', async () => {
    const { app } = fixture();
    const docs = await request(app).get('/docs/');
    expect(docs.status).toBe(200);
    expect(docs.text).toContain('Swagger UI');
    const csp = docs.headers['content-security-policy'];
    expect(csp).not.toContain('upgrade-insecure-requests');
    expect(csp).toContain("script-src 'self'");
    expect(csp).toContain("style-src 'self' https: 'unsafe-inline'");
    expect(csp).toContain("img-src 'self' data:");
    for (const asset of [
      'swagger-ui-bundle.js',
      'swagger-ui-standalone-preset.js',
      'swagger-ui-init.js',
      'swagger-ui.css',
      'favicon-32x32.png',
    ]) {
      expect((await request(app).get(`/docs/${asset}`)).status).toBe(200);
    }
  });

  it('chỉ điều chỉnh CSP của docs, giữ chính xác CSP của trang SSR', async () => {
    const { app } = fixture();
    const share = await request(app).get('/share/movies/not-a-uuid').set('Origin', ORIGIN);
    expect(share.status).toBe(422);
    expect(share.headers['content-security-policy']).toBe(
      "default-src 'none'; img-src http: https:; style-src 'unsafe-inline'; base-uri 'none'; frame-ancestors 'none'",
    );
    expect(share.headers['access-control-allow-origin']).toBeUndefined();
    const api = await request(app).post(LOGIN).send({});
    expect(api.headers['content-security-policy']).toContain('upgrade-insecure-requests');
  });
});

describe('CORS chỉ áp dụng /api/v1', () => {
  it('origin hợp lệ nhận credentials, expose header và Vary Origin', async () => {
    const { app } = fixture();
    const res = await request(app).post(LOGIN).set('Origin', ORIGIN).send(INPUT);
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
    expect(res.headers['access-control-expose-headers']).toContain('Retry-After');
    expect(res.headers.vary).toContain('Origin');
  });

  it('preflight cho đủ header API và không gọi nghiệp vụ', async () => {
    const { app, authService } = fixture();
    const res = await request(app)
      .options(LOGIN)
      .set('Origin', ORIGIN)
      .set('Access-Control-Request-Method', 'POST')
      .set(
        'Access-Control-Request-Headers',
        'authorization,content-type,x-guest-token,x-request-id',
      );
    expect(res.status).toBe(204);
    expect(res.headers['access-control-allow-methods']).toContain('POST');
    expect(res.headers['access-control-allow-headers']).toBe(
      'Authorization,Content-Type,X-Guest-Token,X-Request-Id',
    );
    expect(authService.login).not.toHaveBeenCalled();
  });

  it.each(['https://evil.example.test', 'null'])(
    '%s không nhận CORS và không thành lỗi 500',
    async (origin) => {
      const { app } = fixture();
      const res = await request(app).post(LOGIN).set('Origin', origin).send(INPUT);
      expect(res.status).toBe(200);
      expect(res.headers['access-control-allow-origin']).toBeUndefined();
      expect(res.headers['access-control-allow-credentials']).toBeUndefined();
    },
  );

  it('request không có Origin vẫn chạy bình thường', async () => {
    const { app } = fixture();
    const res = await request(app).post(LOGIN).send(INPUT);
    expect(res.status).toBe(200);
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });

  it.each(['refresh', 'logout'])('%s kiểm tra Origin độc lập với CORS', async (route) => {
    const { app, refreshService, passwordService } = fixture();
    for (const origin of [undefined, 'null', 'https://evil.example.test']) {
      const call = request(app)
        .post(`/api/v1/auth/${route}`)
        .set('Cookie', 'refresh_token=test-only');
      if (origin !== undefined) call.set('Origin', origin);
      const res = await call;
      expect(res.status).toBe(403);
      expect(res.body.error.code).toBe('ORIGIN_NOT_ALLOWED');
      expect(res.headers['set-cookie']).toBeUndefined();
      expect(res.headers['cache-control']).toBe('no-store');
    }
    expect(refreshService.refresh).not.toHaveBeenCalled();
    expect(passwordService.logout).not.toHaveBeenCalled();
    const ok = await request(app)
      .post(`/api/v1/auth/${route}`)
      .set('Origin', ORIGIN)
      .set('Cookie', 'refresh_token=test-only');
    expect(ok.status).toBe(route === 'refresh' ? 200 : 204);
    expect(ok.headers['set-cookie']).toBeDefined();
  });
});

describe('Giới hạn tần suất', () => {
  it('request đăng nhập thứ 11 bị chặn trước service, trả Retry-After và lỗi chuẩn', async () => {
    const { app, authService } = fixture();
    for (let index = 0; index < 10; index += 1) {
      expect((await request(app).post(LOGIN).send(INPUT)).status).toBe(200);
    }
    const res = await request(app)
      .post(LOGIN)
      .set('Origin', ORIGIN)
      .set('X-Request-Id', 'login-limit-test')
      .send(INPUT);
    expect(res.status).toBe(429);
    expect(res.headers['retry-after']).toMatch(/^\d+$/);
    expect(Number(res.headers['retry-after'])).toBeGreaterThan(0);
    expect(Number(res.headers['retry-after'])).toBeLessThanOrEqual(900);
    expect(res.headers['ratelimit']).toBeDefined();
    expect(res.headers['access-control-allow-origin']).toBe(ORIGIN);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({
      error: {
        code: 'RATE_LIMITED',
        message: 'Quá nhiều yêu cầu. Vui lòng thử lại sau.',
        details: [],
        requestId: 'login-limit-test',
      },
    });
    expect(authService.login).toHaveBeenCalledTimes(10);
  });

  it('đếm cả body sai, limiter chạy trước validate và không làm chạm DB/bcrypt', async () => {
    const { app, authService } = fixture();
    for (let index = 0; index < 10; index += 1) {
      expect((await request(app).post(LOGIN).send({})).status).toBe(422);
    }
    expect((await request(app).post(LOGIN).send({})).status).toBe(429);
    expect(authService.login).not.toHaveBeenCalled();
  });

  it('hai IP có bộ đếm riêng khi trustProxy là số 1', async () => {
    const { app } = fixture({ trustProxy: 1 });
    for (let index = 0; index < 11; index += 1) {
      const res = await request(app).post(LOGIN).set('X-Forwarded-For', '203.0.113.1').send(INPUT);
      expect(res.status).toBe(index === 10 ? 429 : 200);
    }
    const other = await request(app).post(LOGIN).set('X-Forwarded-For', '203.0.113.2').send(INPUT);
    expect(other.status).toBe(200);
  });

  it('không tin X-Forwarded-For khi trustProxy=0', async () => {
    const { app } = fixture({ trustProxy: 0 });
    // The first request validates proxy settings; subsequent headers cannot change req.ip.
    await request(app).post(LOGIN).send(INPUT);
    for (let index = 1; index < 10; index += 1) {
      await request(app).post(LOGIN).set('X-Forwarded-For', `203.0.113.${index}`).send(INPUT);
    }
    expect(
      (await request(app).post(LOGIN).set('X-Forwarded-For', '203.0.113.100').send(INPUT)).status,
    ).toBe(429);
  });

  it('hai ứng dụng không dùng chung bộ đếm đăng nhập', async () => {
    const first = fixture();
    const second = fixture();
    for (let index = 0; index < 11; index += 1) {
      await request(first.app).post(LOGIN).send(INPUT);
    }
    expect((await request(second.app).post(LOGIN).send(INPUT)).status).toBe(200);
  });

  it('hết 15 phút có thể thử đăng nhập lại', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const { app } = fixture();
    for (let index = 0; index < 11; index += 1) {
      await request(app).post(LOGIN).send(INPUT);
    }
    vi.setSystemTime(Date.now() + 16 * 60 * 1000);
    expect((await request(app).post(LOGIN).send(INPUT)).status).toBe(200);
  });

  it('router auth độc lập vẫn có limiter và store riêng', async () => {
    const { auth, authService } = fixture();
    const app = express();
    app.use(requestId, express.json());
    app.use('/api/v1/auth', createAuthRouter(auth));
    app.use(errorHandler);
    for (let index = 0; index < 11; index += 1) {
      const res = await request(app).post(LOGIN).send(INPUT);
      expect(res.status).toBe(index === 10 ? 429 : 200);
    }
    expect(authService.login).toHaveBeenCalledTimes(10);
  });

  it('request API thứ 301 bị chặn, app khác không ảnh hưởng, health vẫn hoạt động', async () => {
    const first = fixture({ dbCheck: async () => {} });
    const second = fixture();
    for (let index = 0; index < 300; index += 1) {
      expect((await request(first.app).get('/api/v1/not-implemented')).status).toBe(404);
    }
    const blocked = await request(first.app).get('/api/v1/not-implemented');
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
    expect(blocked.body.error.requestId).toBe(blocked.headers['x-request-id']);
    expect(blocked.headers['retry-after']).toMatch(/^\d+$/);
    expect(Number(blocked.headers['retry-after'])).toBeLessThanOrEqual(60);
    expect((await request(first.app).get('/health')).status).toBe(200);
    expect((await request(second.app).get('/api/v1/not-implemented')).status).toBe(404);
  });
});

describe('Body parser và webhook', () => {
  it('JSON hợp lệ tới được controller với dữ liệu chuẩn hóa', async () => {
    const { app, authService } = fixture();
    const res = await request(app)
      .post('/api/v1/auth/register')
      .send({ ...INPUT, email: ' AN@example.test ', fullName: ' Nguyễn Văn An ' });
    expect(res.status).toBe(201);
    expect(authService.register).toHaveBeenCalledWith(
      { ...INPUT, fullName: user.fullName },
      expect.objectContaining({ requestId: expect.any(String) }),
    );
  });

  it('JSON sai trả 400, body quá 100kb trả 413 và không gọi nghiệp vụ', async () => {
    const { app, authService } = fixture();
    const invalid = await request(app).post(LOGIN).type('json').send('{');
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('BAD_REQUEST');
    const large = await request(app)
      .post(LOGIN)
      .send({ extra: 'x'.repeat(100 * 1024) });
    expect(large.status).toBe(413);
    expect(large.body.error.code).toBe('PAYLOAD_TOO_LARGE');
    expect(authService.login).not.toHaveBeenCalled();
  });

  it('factory bảo mật có thể bọc router nghiệp vụ khác khi tích hợp khung route', async () => {
    const app = express();
    const router = createApiSecurity({ allowedOrigins: [ORIGIN] });
    router.post('/echo', (req, res) => res.json({ data: req.body }));
    app.use(requestId);
    app.use('/api/v1', router);
    app.use(errorHandler);
    const res = await request(app).post('/api/v1/echo').send({ name: 'An' });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ data: { name: 'An' } });
  });

  it('webhook không có Origin vẫn xác minh đúng chữ ký trên raw bytes', async () => {
    const secret = 'test-only-webhook-secret';
    const bookingService = { confirmPayment: vi.fn() };
    const { app } = fixture({
      webhookSecret: secret,
      webhookRepository: { recordEventIfNew: async () => true },
      bookingService,
    });
    const payload = {
      eventId: crypto.randomUUID(),
      type: 'payment.succeeded',
      paymentId: crypto.randomUUID(),
      bookingId: crypto.randomUUID(),
      amount: 100000,
      currency: 'VND',
      occurredAt: new Date().toISOString(),
    };
    // Whitespace matters to the signature; parsing and serializing would change it.
    const rawBody = JSON.stringify(payload, null, 2);
    const timestamp = Math.floor(Date.now() / 1000);
    const res = await request(app)
      .post('/internal/webhooks/payment')
      .type('json')
      .set('X-Webhook-Timestamp', String(timestamp))
      .set('X-Webhook-Signature', signWebhookPayload({ rawBody, timestamp, secret }))
      .send(rawBody);
    expect(res.status).toBe(200);
    expect(bookingService.confirmPayment).toHaveBeenCalledWith({
      bookingId: payload.bookingId,
      paymentId: payload.paymentId,
      amount: payload.amount,
    });
    expect(res.headers['access-control-allow-origin']).toBeUndefined();
  });
});
