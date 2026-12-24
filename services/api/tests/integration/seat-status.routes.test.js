import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { OpenAPIRegistry, OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import { requestId } from '../../src/middlewares/request-id.js';
import { errorHandler } from '../../src/middlewares/error-handler.js';
import { AppError } from '../../src/utils/app-error.js';
import { hashOpaqueToken } from '../../src/utils/opaque-token.js';
import {
  createSeatStatusRouter,
  defaultResolveActor,
} from '../../src/modules/booking/seat-status.routes.js';
import { registerSeatStatusOpenApi } from '../../src/modules/booking/seat-status.openapi.js';

const SHOWTIME_ID = '11111111-1111-4111-8111-111111111111';
const USER_ID = '22222222-2222-4222-8222-222222222222';
const SEAT_ID = '33333333-3333-4333-8333-333333333333';

const SAMPLE_RESPONSE = {
  data: {
    showtimeId: SHOWTIME_ID,
    roomName: 'Phòng 1',
    rows: ['A'],
    seats: [
      {
        id: SEAT_ID,
        row: 'A',
        number: 1,
        colSpan: 1,
        type: 'standard',
        status: 'available',
        price: 95000,
      },
    ],
  },
  serverTime: '2026-12-25T12:00:00.000Z',
};

function createTestApp({ seatStatusService, user = null, resolveActor } = {}) {
  const app = express();

  app.use(requestId);
  if (user) {
    app.use((req, _res, next) => {
      req.user = user;
      next();
    });
  }
  app.use('/api/v1', createSeatStatusRouter({ seatStatusService, resolveActor }));
  app.use(errorHandler);

  return app;
}

describe('GET /api/v1/showtimes/:id/seats', () => {
  it('1. returns 200 with exact service payload and Cache-Control: no-store', async () => {
    const getSeatStatus = vi.fn().mockResolvedValue(SAMPLE_RESPONSE);
    const app = createTestApp({ seatStatusService: { getSeatStatus } });

    const res = await request(app).get(`/api/v1/showtimes/${SHOWTIME_ID}/seats`);

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body).toEqual(SAMPLE_RESPONSE);
  });

  it('2. returns 422 VALIDATION_ERROR when :id is not a UUID', async () => {
    const getSeatStatus = vi.fn();
    const app = createTestApp({ seatStatusService: { getSeatStatus } });

    const res = await request(app).get('/api/v1/showtimes/not-a-uuid/seats');

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.requestId).toBeTruthy();
    expect(getSeatStatus).not.toHaveBeenCalled();
  });

  it('3. forwards 404 NOT_FOUND from service with standard error body and requestId', async () => {
    const getSeatStatus = vi
      .fn()
      .mockRejectedValue(new AppError('NOT_FOUND', 404, 'Không tìm thấy suất chiếu'));
    const app = createTestApp({ seatStatusService: { getSeatStatus } });

    const res = await request(app).get(`/api/v1/showtimes/${SHOWTIME_ID}/seats`);

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
    expect(res.body.error.message).toBe('Không tìm thấy suất chiếu');
    expect(res.body.error.requestId).toBeTruthy();
  });

  it('4. forwards 409 INVALID_STATE from service with standard error body', async () => {
    const getSeatStatus = vi
      .fn()
      .mockRejectedValue(new AppError('INVALID_STATE', 409, 'Suất chiếu không còn mở bán'));
    const app = createTestApp({ seatStatusService: { getSeatStatus } });

    const res = await request(app).get(`/api/v1/showtimes/${SHOWTIME_ID}/seats`);

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_STATE');
    expect(res.body.error.requestId).toBeTruthy();
  });

  it('5. passes user actor when req.user.id is set', async () => {
    const getSeatStatus = vi.fn().mockResolvedValue(SAMPLE_RESPONSE);
    const app = createTestApp({
      seatStatusService: { getSeatStatus },
      user: { id: USER_ID, role: 'customer' },
    });

    await request(app).get(`/api/v1/showtimes/${SHOWTIME_ID}/seats`);

    expect(getSeatStatus).toHaveBeenCalledWith({
      showtimeId: SHOWTIME_ID,
      actor: { type: 'user', userId: USER_ID },
    });
  });

  it('6. passes hashed guest actor when X-Guest-Token header is provided', async () => {
    const rawToken = '  guest-token-secret-123  ';
    const getSeatStatus = vi.fn().mockResolvedValue(SAMPLE_RESPONSE);
    const app = createTestApp({ seatStatusService: { getSeatStatus } });

    await request(app).get(`/api/v1/showtimes/${SHOWTIME_ID}/seats`).set('X-Guest-Token', rawToken);

    expect(getSeatStatus).toHaveBeenCalledWith({
      showtimeId: SHOWTIME_ID,
      actor: { type: 'guest', guestTokenHash: hashOpaqueToken('guest-token-secret-123') },
    });
  });

  it('7. passes null actor when neither req.user nor X-Guest-Token is present', async () => {
    const getSeatStatus = vi.fn().mockResolvedValue(SAMPLE_RESPONSE);
    const app = createTestApp({ seatStatusService: { getSeatStatus } });

    await request(app).get(`/api/v1/showtimes/${SHOWTIME_ID}/seats`);

    expect(getSeatStatus).toHaveBeenCalledWith({
      showtimeId: SHOWTIME_ID,
      actor: null,
    });
  });

  it('8. defaultResolveActor returns null for empty, whitespace-only, overlong, or non-string header', () => {
    expect(defaultResolveActor({ headers: {} })).toBeNull();
    expect(defaultResolveActor({ headers: { 'x-guest-token': '' } })).toBeNull();
    expect(defaultResolveActor({ headers: { 'x-guest-token': '   ' } })).toBeNull();
    expect(defaultResolveActor({ headers: { 'x-guest-token': 'a'.repeat(257) } })).toBeNull();
    expect(defaultResolveActor({ headers: { 'x-guest-token': ['a', 'b'] } })).toBeNull();
  });

  it('9. prioritizes req.user over X-Guest-Token when both are present', async () => {
    const getSeatStatus = vi.fn().mockResolvedValue(SAMPLE_RESPONSE);
    const app = createTestApp({
      seatStatusService: { getSeatStatus },
      user: { id: USER_ID, role: 'customer' },
    });

    await request(app)
      .get(`/api/v1/showtimes/${SHOWTIME_ID}/seats`)
      .set('X-Guest-Token', 'guest-should-be-ignored');

    expect(getSeatStatus).toHaveBeenCalledWith({
      showtimeId: SHOWTIME_ID,
      actor: { type: 'user', userId: USER_ID },
    });
  });

  it('10. never leaks raw guest token or token hash in response body or headers', async () => {
    const rawToken = 'super-secret-guest-token';
    const tokenHash = hashOpaqueToken(rawToken);
    const getSeatStatus = vi.fn().mockResolvedValue(SAMPLE_RESPONSE);
    const app = createTestApp({ seatStatusService: { getSeatStatus } });

    const res = await request(app)
      .get(`/api/v1/showtimes/${SHOWTIME_ID}/seats`)
      .set('X-Guest-Token', rawToken);

    const serializedBody = JSON.stringify(res.body);
    const serializedHeaders = JSON.stringify(res.headers);
    expect(serializedBody).not.toContain(rawToken);
    expect(serializedBody).not.toContain(tokenHash);
    expect(serializedHeaders).not.toContain(rawToken);
    expect(serializedHeaders).not.toContain(tokenHash);
  });

  it('11. passes the exact showtimeId param intact to service', async () => {
    const getSeatStatus = vi.fn().mockResolvedValue(SAMPLE_RESPONSE);
    const app = createTestApp({ seatStatusService: { getSeatStatus } });

    await request(app).get(`/api/v1/showtimes/${SHOWTIME_ID}/seats`);

    expect(getSeatStatus).toHaveBeenCalledTimes(1);
    expect(getSeatStatus.mock.calls[0][0].showtimeId).toBe(SHOWTIME_ID);
  });

  it('12. registers valid OpenAPI 3.1 document for GET /api/v1/showtimes/{id}/seats', () => {
    const registry = new OpenAPIRegistry();
    registerSeatStatusOpenApi(registry);

    const document = new OpenApiGeneratorV31(registry.definitions).generateDocument({
      openapi: '3.1.0',
      info: { title: 'Booking test', version: '0.1.0' },
    });

    const op = document.paths['/api/v1/showtimes/{id}/seats']?.get;
    expect(op).toBeDefined();
    expect(op.operationId).toBe('getShowtimeSeats');
    expect(op.responses[200].headers['Cache-Control']).toBeDefined();
    expect(op.responses[404]).toBeDefined();
    expect(op.responses[409]).toBeDefined();
    expect(op.responses[422]).toBeDefined();
  });
});
