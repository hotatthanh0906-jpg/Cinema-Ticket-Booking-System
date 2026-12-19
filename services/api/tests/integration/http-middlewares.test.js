import { describe, expect, it } from 'vitest';
import express from 'express';
import request from 'supertest';
import { requestId } from '../../src/middlewares/request-id.js';
import { validate } from '../../src/middlewares/validate.js';
import { errorHandler } from '../../src/middlewares/error-handler.js';
import { resendVerificationSchema } from '../../src/modules/auth/schema.js';

const ENDPOINT = '/api/v1/auth/resend-verification';

function createTestApp() {
  const app = express();

  app.use(requestId);
  app.use(express.json({ limit: '100kb' }));

  app.post(
    ENDPOINT,
    validate(resendVerificationSchema),
    (_req, res) => res.status(204).end(),
  );

  app.use(errorHandler);

  return app;
}

describe('HTTP middlewares', () => {
  it('chấp nhận body hợp lệ và trả lại request ID', async () => {
    const response = await request(createTestApp())
      .post(ENDPOINT)
      .set('X-Request-Id', 'http-test-id')
      .send({ email: 'an@example.test' })
      .expect(204);

    expect(response.headers['x-request-id']).toBe('http-test-id');
    expect(response.text).toBe('');
  });

  it('trả 422 và tên trường khi email sai', async () => {
    const response = await request(createTestApp())
      .post(ENDPOINT)
      .send({ email: 'sai-email' })
      .expect(422);

    expect(response.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      requestId: expect.any(String),
    });
    expect(response.body.error.details).toContainEqual(
      expect.objectContaining({ field: 'email' }),
    );
    expect(response.body.error.requestId).toBe(
      response.headers['x-request-id'],
    );
  });

  it('trả 400 khi JSON sai cú pháp', async () => {
    const response = await request(createTestApp())
      .post(ENDPOINT)
      .set('Content-Type', 'application/json')
      .send('{"email":')
      .expect(400);

    expect(response.body).toEqual({
      error: {
        code: 'BAD_REQUEST',
        message: 'JSON không đúng cú pháp',
        details: [],
        requestId: expect.any(String),
      },
    });
    expect(response.body.error.requestId).toBe(
      response.headers['x-request-id'],
    );
  });

  it('trả 413 khi body vượt 100 KB', async () => {
    const response = await request(createTestApp())
      .post(ENDPOINT)
      .send({ email: 'a'.repeat(100 * 1024) })
      .expect(413);

    expect(response.body).toEqual({
      error: {
        code: 'PAYLOAD_TOO_LARGE',
        message: 'Dữ liệu gửi lên vượt quá kích thước cho phép',
        details: [],
        requestId: expect.any(String),
      },
    });
  });
});