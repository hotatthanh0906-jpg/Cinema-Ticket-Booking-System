import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { createLogger } from '../../src/utils/logger.js';
import { createHttpLogger } from '../../src/middlewares/http-logger.js';
import { requestId } from '../../src/middlewares/request-id.js';
import { validate } from '../../src/middlewares/validate.js';
import { errorHandler } from '../../src/middlewares/error-handler.js';
import { resendVerificationSchema } from '../../src/modules/auth/schema.js';

const ENDPOINT = '/api/v1/auth/resend-verification';
const FAKE_SECRET = 'test-only-http-secret';

function createTestApp({ fail = false } = {}) {
  const lines = [];
  const logger = createLogger({
    destination: {
      write(chunk) {
        lines.push(String(chunk));
      },
    },
  });

  const app = express();

  app.use(requestId);
  app.use(createHttpLogger(logger));
  app.use(express.json({ limit: '100kb' }));

  app.post(ENDPOINT, validate(resendVerificationSchema), (req, res) => {
    if (fail) {
      throw new Error(FAKE_SECRET);
    }

    req.log.info('Xử lý request');
    res.setHeader('Set-Cookie', `test-cookie=${FAKE_SECRET}; HttpOnly`);
    res.status(204).end();
  });

  app.use(errorHandler);

  return { app, lines };
}

describe('HTTP logger', () => {
  it('ghi cùng requestId và che dữ liệu nhạy cảm', async () => {
    const { app, lines } = createTestApp();

    const response = await request(app)
      .post(ENDPOINT)
      .query({ token: FAKE_SECRET })
      .set('X-Request-Id', 'http-logger-example')
      .set('Authorization', FAKE_SECRET)
      .set('Cookie', `example=${FAKE_SECRET}`)
      .send({ email: 'an@example.test', password: FAKE_SECRET })
      .expect(204);

    const logs = lines.map((line) => JSON.parse(line));

    expect(logs.length).toBeGreaterThan(0);
    for (const log of logs) {
      expect(log.requestId).toBe('http-logger-example');
    }

    expect(logs).toContainEqual(
      expect.objectContaining({ msg: 'Xử lý request' }),
    );
    expect(logs.find((log) => log.res)).toMatchObject({
      level: 30,
      req: { method: 'POST', url: ENDPOINT },
      res: { statusCode: 204 },
    });
    expect(response.headers['x-request-id']).toBe('http-logger-example');
    expect(response.headers['set-cookie'][0]).toContain(FAKE_SECRET);
    expect(lines.join('')).not.toContain(FAKE_SECRET);
  });

  it('ghi lỗi 422 ở mức warn với requestId được sinh tự động', async () => {
    const { app, lines } = createTestApp();

    const response = await request(app)
      .post(ENDPOINT)
      .send({ email: 'sai-email' })
      .expect(422);

    const logs = lines.map((line) => JSON.parse(line));

    expect(response.headers['x-request-id']).toEqual(expect.any(String));
    expect(logs.find((log) => log.res)).toMatchObject({
      level: 40,
      requestId: response.headers['x-request-id'],
      res: { statusCode: 422 },
    });
  });

  it('ghi lỗi 500 ở mức error và che thông điệp lỗi gốc', async () => {
    const { app, lines } = createTestApp({ fail: true });

    const response = await request(app)
      .post(ENDPOINT)
      .send({ email: 'an@example.test' })
      .expect(500);

    const responseRequestId = response.headers['x-request-id'];
    const logs = lines.map((line) => JSON.parse(line));

    expect(responseRequestId).toEqual(expect.any(String));
    expect(logs).toContainEqual(
      expect.objectContaining({
        level: 50,
        requestId: responseRequestId,
        errorCode: 'INTERNAL_ERROR',
        errorType: 'Error',
        msg: 'Lỗi máy chủ ngoài dự kiến',
      }),
    );
    expect(logs.find((log) => log.res)).toMatchObject({
      level: 50,
      requestId: responseRequestId,
      res: { statusCode: 500 },
    });
    expect(response.body).toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Đã xảy ra lỗi máy chủ',
        details: [],
        requestId: responseRequestId,
      },
    });
    expect(lines.join('')).not.toContain(FAKE_SECRET);
  });
});