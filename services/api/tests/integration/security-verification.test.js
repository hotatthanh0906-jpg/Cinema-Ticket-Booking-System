import pino from 'pino';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../../src/app.js';
import { createServerApp } from '../../src/create-server-app.js';
import { createRefreshCookie } from '../../src/utils/refresh-cookie.js';
import { JWT_CONFIG } from '../helpers/refresh-fixture.js';

const SHOWTIME = '11111111-1111-4111-8111-111111111111';
const SEAT = '22222222-2222-4222-8222-222222222222';
const MARKER = 'task75-test-only-sensitive-marker';

function captureApp() {
  const lines = [];
  // Match the logger selected by server.js; do not substitute the safer logger helper.
  const logger = pino({ level: 'info' }, { write: (line) => lines.push(String(line)) });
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
    allowedOrigins: ['https://cinema.example.test'],
    auth: {
      authService: { login: vi.fn().mockResolvedValue(result) },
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

  // Expected failures are open findings, NOT evidence that these controls pass.
  // When fixed in the owning slice, remove .fails and retain the secure expectation.
  it.fails(
    'SEC-01: the logger used by createApp must redact the refresh Set-Cookie header',
    async () => {
      const { app, lines } = captureApp();
      expect((await login(app)).status).toBe(200);
      expect(lines.join('')).not.toContain(MARKER);
    },
  );

  it.fails(
    'SEC-02: the logger used by createApp must omit sensitive URL query values',
    async () => {
      const { app, lines } = captureApp();
      await request(app).get('/health').query({ token: MARKER });
      expect(lines.join('')).not.toContain(MARKER);
    },
  );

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
