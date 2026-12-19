import request from 'supertest';
import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { createApp } from '../src/app.js';
import { parseEnv } from '../src/config/env.js';

describe('Notification env config', () => {
  it('nạp cấu hình mặc định và fallback NOTIFICATION_PORT', () => {
    const cfg = parseEnv({
      NODE_ENV: 'development',
      NOTIFICATION_PORT: '3003',
    });

    expect(cfg.PORT).toBe(3003);
    expect(cfg.SMTP_PORT).toBe(1025);
  });
});

describe('GET /health (notification)', () => {
  const silentLogger = pino({ level: 'silent' });

  it('trả về 200 và giữ X-Request-Id', async () => {
    const app = createApp({ logger: silentLogger });

    const res = await request(app).get('/health').set('X-Request-Id', 'req-noti-1');
    expect(res.status).toBe(200);
    expect(res.headers['x-request-id']).toBe('req-noti-1');
    expect(res.body).toEqual({
      data: {
        status: 'ok',
        service: 'notification',
      },
    });
  });
});
