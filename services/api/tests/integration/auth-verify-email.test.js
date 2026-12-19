import { describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { requestId } from '../../src/middlewares/request-id.js';
import { errorHandler } from '../../src/middlewares/error-handler.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { createAuthRouter } from '../../src/modules/auth/auth.routes.js';
import { hashOpaqueToken } from '../../src/utils/opaque-token.js';

const ENDPOINT = '/api/v1/auth/verify-email';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const TOKEN_ID = '33333333-3333-4333-8333-333333333333';
const TOKEN = 'test-only-email-verification-token';

function createFixture(tokenOverrides = {}) {
  const transactionRepository = {
    findUserTokenByHashForUpdate: vi.fn().mockResolvedValue({
      id: TOKEN_ID,
      userId: USER_ID,
      purpose: 'email_verification',
      usedAt: null,
      expiresAt: new Date('2026-12-21T00:00:00Z'),
      ...tokenOverrides,
    }),
    markEmailVerified: vi.fn().mockResolvedValue(undefined),
  };

  const repository = {
    transaction: vi.fn().mockImplementation(
      async (callback) => callback(transactionRepository),
    ),
  };

  const authService = createAuthService({
    repository,
    sendEmailVerification: vi.fn(),
    webBaseUrl: 'https://cinema.example.test',
    logger: { warn: vi.fn() },
    now: () => new Date('2026-12-20T00:00:00Z'),
  });

  const app = express();

  app.use(requestId);
  app.use(express.json({ limit: '100kb' }));
  app.use('/api/v1/auth', createAuthRouter({ authService }));
  app.use(errorHandler);

  return { app, repository, transactionRepository };
}

describe('POST /api/v1/auth/verify-email', () => {
  it('trả 204 không có body khi xác thực thành công', async () => {
    const { app, transactionRepository } = createFixture();

    const response = await request(app)
      .post(ENDPOINT)
      .set('X-Request-Id', 'verify-email-http-test')
      .send({ token: TOKEN })
      .expect(204);

    expect(response.text).toBe('');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['x-request-id']).toBe(
      'verify-email-http-test',
    );

    expect(
      transactionRepository.findUserTokenByHashForUpdate,
    ).toHaveBeenCalledWith(hashOpaqueToken(TOKEN));

    expect(
      transactionRepository.markEmailVerified,
    ).toHaveBeenCalledWith({
      userId: USER_ID,
      tokenId: TOKEN_ID,
      verifiedAt: new Date('2026-12-20T00:00:00Z'),
    });
  });

  it('trả 401 INVALID_TOKEN khi token không tồn tại', async () => {
    const { app, transactionRepository } = createFixture();

    transactionRepository.findUserTokenByHashForUpdate
      .mockResolvedValue(undefined);

    const response = await request(app)
      .post(ENDPOINT)
      .set('X-Request-Id', 'verify-email-missing-test')
      .send({ token: TOKEN })
      .expect(401);

    expect(response.body).toEqual({
      error: {
        code: 'INVALID_TOKEN',
        message: 'Mã xác thực không hợp lệ',
        details: [],
        requestId: 'verify-email-missing-test',
      },
    });

    expect(
      transactionRepository.markEmailVerified,
    ).not.toHaveBeenCalled();
  });

  it('trả 401 TOKEN_EXPIRED khi token hết hạn', async () => {
    const { app, transactionRepository } = createFixture({
      expiresAt: new Date('2026-12-19T00:00:00Z'),
    });

    const response = await request(app)
      .post(ENDPOINT)
      .send({ token: TOKEN })
      .expect(401);

    expect(response.body).toEqual({
      error: {
        code: 'TOKEN_EXPIRED',
        message: 'Mã xác thực đã hết hạn',
        details: [],
        requestId: expect.any(String),
      },
    });

    expect(response.body.error.requestId).toBe(
      response.headers['x-request-id'],
    );
    expect(
      transactionRepository.markEmailVerified,
    ).not.toHaveBeenCalled();
  });

  it.each([
    ['thiếu token', {}],
    ['token rỗng', { token: '' }],
    ['token là số', { token: 123 }],
    ['token là null', { token: null }],
  ])('trả 422 khi %s', async (_name, body) => {
    const { app, repository, transactionRepository } =
      createFixture();

    const response = await request(app)
      .post(ENDPOINT)
      .send(body)
      .expect(422);

    expect(response.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      requestId: expect.any(String),
    });

    expect(response.body.error.details).toContainEqual({
      field: 'token',
      message: expect.any(String),
    });

    expect(response.body.error.requestId).toBe(
      response.headers['x-request-id'],
    );
    expect(repository.transaction).not.toHaveBeenCalled();
    expect(
      transactionRepository.markEmailVerified,
    ).not.toHaveBeenCalled();
  });

  it('trả 500 an toàn khi cập nhật thất bại', async () => {
    const { app, transactionRepository } = createFixture();

    transactionRepository.markEmailVerified.mockRejectedValue(
      new Error('test-only-verification-storage-error'),
    );

    const response = await request(app)
      .post(ENDPOINT)
      .send({ token: TOKEN })
      .expect(500);

    expect(response.body).toEqual({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Đã xảy ra lỗi máy chủ',
        details: [],
        requestId: expect.any(String),
      },
    });

    expect(response.body.error.requestId).toBe(
      response.headers['x-request-id'],
    );
  });
});