import request from 'supertest';
import pino from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';

describe('API env config', () => {
  it('nạp cấu hình mặc định và fallback API_DATABASE_URL', () => {
    const cfg = parseEnv({
      NODE_ENV: 'development',
      API_PORT: '3001',
      API_DATABASE_URL: 'postgres://core_app:pass@localhost:5432/cinema_core',
    });

    expect(cfg.PORT).toBe(3001);
    expect(cfg.DATABASE_URL).toBe('postgres://core_app:pass@localhost:5432/cinema_core');
    expect(cfg.DB_SCHEMA).toBe('public');
    expect(cfg.DB_SSL).toBe(false);
    expect(cfg.DB_POOL_MAX).toBe(5);
    expect(cfg.STATEMENT_TIMEOUT_MS).toBe(5000);
  });

  it('dùng TEST_DATABASE_URL khi NODE_ENV=test', () => {
    const cfg = parseEnv({
      NODE_ENV: 'test',
      DATABASE_URL: 'postgres://core_app:pass@localhost:5432/cinema_core',
      TEST_DATABASE_URL: 'postgres://core_app:pass@localhost:5432/cinema_core_test',
    });

    expect(cfg.DATABASE_URL).toBe('postgres://core_app:pass@localhost:5432/cinema_core_test');
  });

  it('báo lỗi khi thiếu DATABASE_URL', () => {
    expect(() => parseEnv({ NODE_ENV: 'development' })).toThrow(/DATABASE_URL/);
  });

  it('mặc định TRUST_PROXY=2 khi NODE_ENV=production và 0 khi development', () => {
    const devCfg = parseEnv({
      NODE_ENV: 'development',
      DATABASE_URL: 'postgres://core_app:pass@localhost:5432/cinema_core',
    });
    const prodCfg = parseEnv({
      NODE_ENV: 'production',
      DATABASE_URL: 'postgres://core_app:pass@localhost:5432/cinema_core',
    });

    expect(devCfg.TRUST_PROXY).toBe(0);
    expect(prodCfg.TRUST_PROXY).toBe(2);
  });
});

describe('GET /health (api)', () => {
  const silentLogger = pino({ level: 'silent' });

  it('trả về 200 khi DB sẵn sàng và phản hồi X-Request-Id', async () => {
    const app = createApp({
      logger: silentLogger,
      dbCheck: vi.fn().mockResolvedValue(undefined),
    });

    const res = await request(app).get('/health').set('X-Request-Id', 'req-api-1');
    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBe('req-api-1');
    expect(res.body).toEqual({
      data: {
        status: 'ok',
        service: 'api',
        database: 'up',
      },
    });
  });

  it('trả về 503 chuẩn lỗi khi kết nối DB thất bại', async () => {
    const app = createApp({
      logger: silentLogger,
      dbCheck: vi.fn().mockRejectedValue(new Error('Connection refused')),
    });

    const res = await request(app).get('/health');
    expect(res.status).toBe(503);
    expect(res.body.error.code).toBe('INTERNAL_ERROR');
    expect(res.body.error.requestId).toBeTruthy();
  });

  it('phục vụ Swagger UI tại /docs/ và đặc tả tại /openapi.json', async () => {
    const app = createApp({
      logger: silentLogger,
      dbCheck: vi.fn().mockResolvedValue(undefined),
    });

    const specRes = await request(app).get('/openapi.json');
    expect(specRes.status).toBe(200);
    expect(specRes.body.openapi).toBe('3.1.0');
    expect(specRes.body.paths['/health']).toBeDefined();

    const docsRes = await request(app).get('/docs/');
    expect(docsRes.status).toBe(200);
    expect(docsRes.text).toContain('Swagger UI');
  });
});
