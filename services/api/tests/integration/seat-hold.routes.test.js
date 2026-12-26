import express from 'express';
import request from 'supertest';
import { OpenAPIRegistry } from '@asteasolutions/zod-to-openapi';
import { describe, expect, it, vi } from 'vitest';
import { errorHandler } from '../../src/middlewares/error-handler.js';
import { AppError } from '../../src/utils/app-error.js';
import { registerSeatHoldOpenApi } from '../../src/modules/booking/seat-hold.openapi.js';
import { createSeatHoldRouter } from '../../src/modules/booking/seat-hold.routes.js';

const SHOWTIME_ID = '11111111-1111-4111-8111-111111111111';
const SEAT_1 = '22222222-2222-4222-8222-222222222222';
const HOLD_ID = '33333333-3333-4333-8333-333333333333';
const USER_1 = '44444444-4444-4444-8444-444444444444';

function createTestApp({ seatHoldService, rateLimit, resolveActor } = {}) {
  const app = express();
  app.use((req, _res, next) => {
    req.id = 'req-test-hold';
    const userId = req.get('X-Test-User-Id');
    if (userId) req.user = { id: userId };
    next();
  });
  app.use(express.json());
  app.use(
    '/api/v1',
    createSeatHoldRouter({
      seatHoldService,
      rateLimit,
      resolveActor,
    }),
  );
  app.use(errorHandler);
  return app;
}

describe('seat-hold routes', () => {
  it('POST /showtimes/:showtimeId/holds trả 201 { data } kèm Cache-Control: no-store', async () => {
    const responseData = {
      holdId: HOLD_ID,
      seatIds: [SEAT_1],
      seatAmount: 95000,
      expiresAt: '2026-12-20T12:40:00.000Z',
      guestToken: 'guest-token-123',
    };
    const seatHoldService = {
      createHold: vi.fn().mockResolvedValue(responseData),
      releaseHold: vi.fn(),
    };
    const app = createTestApp({ seatHoldService });

    const res = await request(app)
      .post(`/api/v1/showtimes/${SHOWTIME_ID}/holds`)
      .send({ seatIds: [SEAT_1] });

    expect(res.status).toBe(201);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual({ data: responseData });
    expect(seatHoldService.createHold).toHaveBeenCalledWith({
      showtimeId: SHOWTIME_ID,
      seatIds: [SEAT_1],
      actor: null,
    });
  });

  it('POST truyền actor guest khi có X-Guest-Token', async () => {
    const seatHoldService = {
      createHold: vi.fn().mockResolvedValue({
        holdId: HOLD_ID,
        seatIds: [SEAT_1],
        seatAmount: 95000,
        expiresAt: '2026-12-20T12:40:00.000Z',
      }),
      releaseHold: vi.fn(),
    };
    const app = createTestApp({ seatHoldService });

    const res = await request(app)
      .post(`/api/v1/showtimes/${SHOWTIME_ID}/holds`)
      .set('X-Guest-Token', 'my-guest-token')
      .send({ seatIds: [SEAT_1] });

    expect(res.status).toBe(201);
    expect(seatHoldService.createHold.mock.calls[0][0].actor).toMatchObject({
      type: 'guest',
      guestTokenHash: expect.any(String),
    });
  });

  it('POST trả 422 khi showtimeId không phải UUID hoặc seatIds rỗng', async () => {
    const seatHoldService = { createHold: vi.fn(), releaseHold: vi.fn() };
    const app = createTestApp({ seatHoldService });

    const badParam = await request(app)
      .post('/api/v1/showtimes/not-a-uuid/holds')
      .send({ seatIds: [SEAT_1] });
    expect(badParam.status).toBe(422);
    expect(badParam.body.error.code).toBe('VALIDATION_ERROR');

    const emptySeats = await request(app)
      .post(`/api/v1/showtimes/${SHOWTIME_ID}/holds`)
      .send({ seatIds: [] });
    expect(emptySeats.status).toBe(422);
    expect(emptySeats.body.error.code).toBe('VALIDATION_ERROR');
    expect(seatHoldService.createHold).not.toHaveBeenCalled();
  });

  it('POST chuyển nguyên lỗi 409 SEAT_UNAVAILABLE từ service kèm details', async () => {
    const seatHoldService = {
      createHold: vi
        .fn()
        .mockRejectedValue(
          new AppError('SEAT_UNAVAILABLE', 409, 'Ghế không còn trống', [
            { field: 'seatIds', seatId: SEAT_1, message: 'Ghế A1 đã được giữ' },
          ]),
        ),
      releaseHold: vi.fn(),
    };
    const app = createTestApp({ seatHoldService });

    const res = await request(app)
      .post(`/api/v1/showtimes/${SHOWTIME_ID}/holds`)
      .send({ seatIds: [SEAT_1] });

    expect(res.status).toBe(409);
    expect(res.body.error).toMatchObject({
      code: 'SEAT_UNAVAILABLE',
      details: [{ field: 'seatIds', seatId: SEAT_1, message: 'Ghế A1 đã được giữ' }],
      requestId: 'req-test-hold',
    });
  });

  it('POST áp dụng rate limit 10 lần/phút theo actor, lần 11 trả 429 kèm Retry-After', async () => {
    const seatHoldService = {
      createHold: vi.fn().mockResolvedValue({
        holdId: HOLD_ID,
        seatIds: [SEAT_1],
        seatAmount: 95000,
        expiresAt: '2026-12-20T12:40:00.000Z',
      }),
      releaseHold: vi.fn(),
    };
    const app = createTestApp({ seatHoldService });

    for (let i = 0; i < 10; i += 1) {
      const ok = await request(app)
        .post(`/api/v1/showtimes/${SHOWTIME_ID}/holds`)
        .set('X-Test-User-Id', USER_1)
        .send({ seatIds: [SEAT_1] });
      expect(ok.status).toBe(201);
    }

    const blocked = await request(app)
      .post(`/api/v1/showtimes/${SHOWTIME_ID}/holds`)
      .set('X-Test-User-Id', USER_1)
      .send({ seatIds: [SEAT_1] });

    expect(blocked.status).toBe(429);
    expect(blocked.headers['retry-after']).toBeTruthy();
    expect(blocked.body.error.code).toBe('RATE_LIMITED');
  });

  it('POST áp dụng rate limit theo IP (cấu hình được qua tham số)', async () => {
    const seatHoldService = {
      createHold: vi.fn().mockResolvedValue({
        holdId: HOLD_ID,
        seatIds: [SEAT_1],
        seatAmount: 95000,
        expiresAt: '2026-12-20T12:40:00.000Z',
      }),
      releaseHold: vi.fn(),
    };
    const app = createTestApp({
      seatHoldService,
      rateLimit: { windowMs: 60_000, actorMax: 10, ipMax: 2 },
    });

    const first = await request(app)
      .post(`/api/v1/showtimes/${SHOWTIME_ID}/holds`)
      .set('X-Test-User-Id', USER_1)
      .send({ seatIds: [SEAT_1] });
    const second = await request(app)
      .post(`/api/v1/showtimes/${SHOWTIME_ID}/holds`)
      .set('X-Test-User-Id', '55555555-5555-4555-8555-555555555555')
      .send({ seatIds: [SEAT_1] });
    const third = await request(app)
      .post(`/api/v1/showtimes/${SHOWTIME_ID}/holds`)
      .set('X-Test-User-Id', '66666666-6666-4666-8666-666666666666')
      .send({ seatIds: [SEAT_1] });

    expect(first.status).toBe(201);
    expect(second.status).toBe(201);
    expect(third.status).toBe(429);
    expect(third.headers['retry-after']).toBeTruthy();
    expect(third.body.error.code).toBe('RATE_LIMITED');
  });

  it('DELETE /holds/:holdId trả 204 khi chủ sở hữu nhả ghế thành công', async () => {
    const seatHoldService = {
      createHold: vi.fn(),
      releaseHold: vi.fn().mockResolvedValue(undefined),
    };
    const app = createTestApp({ seatHoldService });

    const res = await request(app).delete(`/api/v1/holds/${HOLD_ID}`).set('X-Test-User-Id', USER_1);

    expect(res.status).toBe(204);
    expect(seatHoldService.releaseHold).toHaveBeenCalledWith({
      holdId: HOLD_ID,
      actor: { type: 'user', userId: USER_1 },
    });
  });

  it('DELETE trả 401 khi không có danh tính (không user, không X-Guest-Token)', async () => {
    const seatHoldService = { createHold: vi.fn(), releaseHold: vi.fn() };
    const app = createTestApp({ seatHoldService });

    const res = await request(app).delete(`/api/v1/holds/${HOLD_ID}`);

    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
    expect(seatHoldService.releaseHold).not.toHaveBeenCalled();
  });

  it('DELETE trả 404 khi hold không tồn tại, không phải của mình hoặc đã gắn booking', async () => {
    const seatHoldService = {
      createHold: vi.fn(),
      releaseHold: vi
        .fn()
        .mockRejectedValue(new AppError('NOT_FOUND', 404, 'Không tìm thấy lần giữ ghế.')),
    };
    const app = createTestApp({ seatHoldService });

    const res = await request(app).delete(`/api/v1/holds/${HOLD_ID}`).set('X-Test-User-Id', USER_1);

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });

  it('registerSeatHoldOpenApi đăng ký đủ 2 endpoint vào registry', () => {
    const registry = new OpenAPIRegistry();
    registerSeatHoldOpenApi(registry);
    const paths = registry.definitions
      .filter((def) => def.type === 'route')
      .map((def) => `${def.route.method.toUpperCase()} ${def.route.path}`);

    expect(paths).toContain('POST /api/v1/showtimes/{showtimeId}/holds');
    expect(paths).toContain('DELETE /api/v1/holds/{holdId}');
  });
});
