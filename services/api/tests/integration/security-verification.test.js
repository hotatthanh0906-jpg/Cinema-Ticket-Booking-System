import pino from 'pino';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { createServerApp } from '../../src/create-server-app.js';
import { createRefreshCookie } from '../../src/utils/refresh-cookie.js';
import { createLogger } from '../../src/utils/logger.js';
import { JWT_CONFIG } from '../helpers/refresh-fixture.js';

const SHOWTIME = '11111111-1111-4111-8111-111111111111';
const SEAT = '22222222-2222-4222-8222-222222222222';
const MARKER = 'task75-test-only-sensitive-marker';

function captureApp({ safeLogger = false, loginFailure } = {}) {
  const lines = [];
  const destination = { write: (line) => lines.push(String(line)) };
  // Exercise HTTP serialization with an injected raw logger as well as the server logger.
  const logger = safeLogger
    ? createLogger({ level: 'info', destination })
    : pino({ level: 'info' }, destination);
  const result = {
    accessToken: 'test-only-access',
    expiresIn: 900,
    user: {
      id: SHOWTIME,
      email: 'test@example.test',
      fullName: 'Người thử',
      role: 'customer',
      cinemaId: null,
    },
    refreshSession: { token: MARKER, expiresAt: new Date(Date.now() + 86400000) },
  };
  const app = createApp({
    logger,
    dbCheck: async () => true,
    allowedOrigins: ['https://cinema.example.test'],
    auth: {
      authService: {
        login: loginFailure
          ? vi.fn().mockRejectedValue(loginFailure)
          : vi.fn().mockResolvedValue(result),
      },
      ...createRefreshCookie({ cookieSecure: true }),
    },
  });
  return { app, lines };
}

async function login(app) {
  return request(app)
    .post('/api/v1/auth/login')
    .send({ email: 'test@example.test', password: 'TestPass123' });
}

describe('7.5 HTTP security verification', () => {
  it('sets Secure, HttpOnly, Strict and the auth-only path on the actual login response', async () => {
    const { app } = captureApp();
    const res = await login(app);
    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const cookie = res.headers['set-cookie'][0];
    for (const attribute of ['HttpOnly', 'Secure', 'SameSite=Strict', 'Path=/api/v1/auth']) {
      expect(cookie).toContain(attribute);
    }
    expect(res.body.data).not.toHaveProperty('refreshSession');
    expect(res.body.data).not.toHaveProperty('refreshToken');
  });

  it('SEC-01: the logger used by createApp must redact the refresh Set-Cookie header', async () => {
    const { app, lines } = captureApp();
    const response = await login(app);
    expect(response.status).toBe(200);
    expect(response.headers['set-cookie'][0]).toContain(MARKER);
    expect(lines.length).toBeGreaterThan(0);
    const completed = lines.map((line) => JSON.parse(line)).find((line) => line.res);
    expect(completed.res).toEqual({ statusCode: 200 });
    expect(lines.join('')).not.toContain(MARKER);
  });

  it('SEC-02: the logger used by createApp must omit sensitive URL query values', async () => {
    const { app, lines } = captureApp();
    await request(app).get('/health').query({ token: MARKER }).expect(200);
    expect(lines.length).toBeGreaterThan(0);
    const completed = lines.map((line) => JSON.parse(line)).find((line) => line.req);
    expect(completed.req.url).toBe('/health');
    expect(lines.join('')).not.toContain(MARKER);
  });

  it.each([false, true])(
    'omits sensitive request data and preserves requestId (safeLogger=%s)',
    async (safeLogger) => {
      const { app, lines } = captureApp({ safeLogger });
      const response = await request(app)
        .post('/api/v1/auth/login')
        .query({ accessToken: MARKER, email: 'private@example.test' })
        .set('X-Request-Id', 'sec-logging-request')
        .set('Authorization', `Bearer ${MARKER}`)
        .set('Cookie', `refresh_token=${MARKER}`)
        .set('X-Guest-Token', MARKER)
        .set('X-API-Key', MARKER)
        .send({ email: 'test@example.test', password: MARKER });
      expect(response.status).toBe(200);
      expect(response.headers['set-cookie'][0]).toContain(MARKER);
      expect(response.body.data.accessToken).toBe('test-only-access');
      expect(response.headers['x-request-id']).toBe('sec-logging-request');
      const logs = lines.map((line) => JSON.parse(line));
      expect(logs.length).toBeGreaterThan(0);
      for (const line of logs) expect(line.requestId).toBe('sec-logging-request');
      const completed = logs.find((line) => line.res);
      expect(completed.req).toEqual({
        id: 'sec-logging-request',
        method: 'POST',
        url: '/api/v1/auth/login',
      });
      expect(completed.res).toEqual({ statusCode: 200 });
      expect(lines.join('')).not.toContain(MARKER);
      expect(lines.join('')).not.toContain('test-only-access');
      expect(lines.join('')).not.toContain('private@example.test');
    },
  );

  it.each(['token', 'access_token', 'refreshToken', 'resetToken', 'apiKey', 'email'])(
    'omits every query parameter including %s from HTTP logs',
    async (name) => {
      const { app, lines } = captureApp();
      await request(app)
        .get('/health')
        .query({ [name]: MARKER, page: 1 })
        .expect(200);
      const completed = lines.map((line) => JSON.parse(line)).find((line) => line.req);
      expect(completed.req.url).toBe('/health');
      expect(lines.join('')).not.toContain(MARKER);
      expect(lines.join('')).not.toContain('?');
    },
  );

  it('does not expose tokens on an unexpected login failure and keeps safe error metadata', async () => {
    const { app, lines } = captureApp({ safeLogger: true, loginFailure: new Error(MARKER) });
    const response = await request(app)
      .post('/api/v1/auth/login')
      .query({ token: MARKER })
      .set('X-Request-Id', 'sec-logging-failure')
      .set('Cookie', `refresh_token=${MARKER}`)
      .send({ email: 'test@example.test', password: MARKER });
    expect(response.status).toBe(500);
    expect(response.body.error).toMatchObject({
      code: 'INTERNAL_ERROR',
      requestId: 'sec-logging-failure',
    });
    const logs = lines.map((line) => JSON.parse(line));
    expect(logs).toContainEqual(
      expect.objectContaining({
        requestId: 'sec-logging-failure',
        errorCode: 'INTERNAL_ERROR',
        errorType: 'Error',
      }),
    );
    expect(logs.find((line) => line.res)).toMatchObject({
      requestId: 'sec-logging-failure',
      req: { url: '/api/v1/auth/login' },
      res: { statusCode: 500 },
    });
    expect(lines.join('')).not.toContain(MARKER);
    expect(JSON.stringify(response.body)).not.toContain(MARKER);
  });

  it.each(['', 'Basic test-only', 'Bearer', 'Bearer invalid-test-token'])(
    'SEC-03: server factory rejects Authorization=%j before calling the hold service',
    async (authorization) => {
      const createHold = vi.fn().mockResolvedValue({ id: SHOWTIME });
      const database = vi.fn();
      const { app } = createServerApp({
        db: database,
        jwtConfig: JWT_CONFIG,
        logger: pino({ level: 'silent' }),
        seatHoldService: { createHold },
      });
      const res = await request(app)
        .post(`/api/v1/showtimes/${SHOWTIME}/holds`)
        .set('Authorization', authorization)
        .send({ seatIds: [SEAT] });
      expect(res.status).toBe(401);
      expect(createHold).not.toHaveBeenCalled();
      expect(database).not.toHaveBeenCalled();
    },
  );
});
