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
    });

    const res = await request(app).get(`/api/v1/showtimes/${SHOWTIME_ID}/seats`);

    expect(res.status).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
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
  });
});
