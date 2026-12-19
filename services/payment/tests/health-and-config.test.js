import request from 'supertest';
import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';

describe('Payment env config', () => {
  it('nạp cấu hình mặc định và fallback PAYMENT_DATABASE_URL', () => {
    const cfg = parseEnv({
      NODE_ENV: 'development',
      PAYMENT_PORT: '3002',
      PAYMENT_DATABASE_URL: 'postgres://payment_app:pass@localhost:5432/cinema_payment',
    });

    expect(cfg.PORT).toBe(3002);
    expect(cfg.DATABASE_URL).toBe('postgres://payment_app:pass@localhost:5432/cinema_payment');
  });

  it('báo lỗi khi thiếu DATABASE_URL', () => {
    expect(() => parseEnv({ NODE_ENV: 'development' })).toThrow(/DATABASE_URL/);
  });
});

describe('GET /health (payment)', () => {
  const silentLogger = pino({ level: 'silent' });

  it('trả về 200 khi Payment DB sẵn sàng', async () => {
    const app = createApp({
      logger: silentLogger,
      dbCheck: vi.fn().mockResolvedValue(undefined),
    });

    const res = await request(app).get('/health');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({
      data: {
        status: 'ok',
        service: 'payment',
        database: 'up',
      },
    });
  });

  it('trả về 503 khi Payment DB lỗi', async () => {
    const app = createApp({
      logger: silentLogger,
      dbCheck: vi.fn().mockRejectedValue(new Error('DB down')),
    });

    const res = await request(app).get('/health');
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
  });
});
