import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { createApp } from '../../src/app.js';

describe('HTTP compression (Core API)', () => {
  it('nén response JSON lớn với Content-Encoding: gzip khi client hỗ trợ gzip', async () => {
    const app = createApp({
      allowedOrigins: ['http://localhost:5173'],
      dbCheck: async () => {},
    });

    const res = await request(app).get('/openapi.json').set('Accept-Encoding', 'gzip').expect(200);

    expect(res.headers['content-encoding']).toBe('gzip');
    expect(res.body).toHaveProperty('openapi');
    expect(res.body).toHaveProperty('paths');
  });

  it('không nén khi client yêu cầu Accept-Encoding: identity', async () => {
    const app = createApp({
      allowedOrigins: ['http://localhost:5173'],
      dbCheck: async () => {},
    });

    const res = await request(app)
      .get('/openapi.json')
      .set('Accept-Encoding', 'identity')
      .expect(200);

    expect(res.headers['content-encoding']).toBeUndefined();
    expect(res.body).toHaveProperty('openapi');
  });
});
