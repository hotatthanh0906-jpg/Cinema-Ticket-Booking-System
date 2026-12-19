import { describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { requestId } from '../../src/middlewares/request-id.js';
import { errorHandler } from '../../src/middlewares/error-handler.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { createAuthRouter } from '../../src/modules/auth/auth.routes.js';

const ENDPOINT = '/api/v1/auth/resend-verification';
const USER_ID = '11111111-1111-4111-8111-111111111111';
const EMAIL = 'an@example.com';

function createFixture(userOverrides = {}) {
  const transactionRepository = {
    findUserByEmailForUpdate: vi.fn().mockResolvedValue({
      id: USER_ID,
      email: EMAIL,
      fullName: 'Nguyễn Văn An',
      status: 'pending_verification',
      emailVerifiedAt: null,
      ...userOverrides,
    }),
    createUserToken: vi.fn().mockResolvedValue(undefined),
  };

  const repository = {
    transaction: vi.fn().mockImplementation(
      async (callback) => callback(transactionRepository),
    ),
  };

  const sendEmailVerification = vi.fn().mockResolvedValue(undefined);
  const logger = { warn: vi.fn() };

  const authService = createAuthService({
    repository,
    sendEmailVerification,
    webBaseUrl: 'https://cinema.example.test',
    logger,
    now: () => new Date('2026-12-20T00:00:00Z'),
  });

  const app = express();

  app.use(requestId);
  app.use(express.json({ limit: '100kb' }));
  app.use('/api/v1/auth', createAuthRouter({ authService }));
  app.use(errorHandler);

  return {
    app,
    repository,
    transactionRepository,
    sendEmailVerification,
    logger,
  };
}

describe('POST /api/v1/auth/resend-verification', () => {
  it('trả 204 và gửi email với địa chỉ đã chuẩn hóa', async () => {
    const {
      app,
      transactionRepository,
      sendEmailVerification,
    } = createFixture();

    const response = await request(app)
      .post(ENDPOINT)
      .set('X-Request-Id', 'resend-http-test')
      .send({ email: ' AN@EXAMPLE.COM ' })
      .expect(204);

    expect(response.text).toBe('');
    expect(response.headers['cache-control']).toBe('no-store');
    expect(response.headers['x-request-id']).toBe('resend-http-test');

    expect(
      transactionRepository.findUserByEmailForUpdate,
    ).toHaveBeenCalledWith(EMAIL);

    expect(
      transactionRepository.createUserToken,
    ).toHaveBeenCalledTimes(1);

    expect(sendEmailVerification).toHaveBeenCalledTimes(1);
    expect(sendEmailVerification).toHaveBeenCalledWith(
      {
        to: EMAIL,
        fullName: 'Nguyễn Văn An',
        verifyUrl: expect.any(String),
      },
      { requestId: 'resend-http-test' },
    );
  });

  it('vẫn trả 204 khi email không tồn tại', async () => {
    const {
      app,
      transactionRepository,
      sendEmailVerification,
    } = createFixture();

    transactionRepository.findUserByEmailForUpdate
      .mockResolvedValue(undefined);

    const response = await request(app)
      .post(ENDPOINT)
      .send({ email: EMAIL })
      .expect(204);

    expect(response.text).toBe('');
    expect(response.headers['cache-control']).toBe('no-store');

    expect(
      transactionRepository.createUserToken,
    ).not.toHaveBeenCalled();
    expect(sendEmailVerification).not.toHaveBeenCalled();
  });

  it.each(['active', 'locked'])(
    'vẫn trả 204 cho tài khoản %s và không gửi email',
    async (status) => {
      const {
        app,
        transactionRepository,
        sendEmailVerification,
      } = createFixture({ status });

      const response = await request(app)
        .post(ENDPOINT)
        .send({ email: EMAIL })
        .expect(204);

      expect(response.text).toBe('');
      expect(
        transactionRepository.createUserToken,
      ).not.toHaveBeenCalled();
      expect(sendEmailVerification).not.toHaveBeenCalled();
    },
  );

  it('vẫn trả 204 khi gửi email thất bại', async () => {
    const {
      app,
      transactionRepository,
      sendEmailVerification,
      logger,
    } = createFixture();

    sendEmailVerification.mockRejectedValue(
      new Error('test-only-mail-error'),
    );

    const response = await request(app)
      .post(ENDPOINT)
      .set('X-Request-Id', 'resend-mail-error-test')
      .send({ email: EMAIL })
      .expect(204);

    expect(response.text).toBe('');
    expect(
      transactionRepository.createUserToken,
    ).toHaveBeenCalledTimes(1);

    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(
      {
        requestId: 'resend-mail-error-test',
        event: 'email_verification_failed',
      },
      'Chưa gửi được email xác thực',
    );
  });

  it.each([
    ['thiếu email', {}],
    ['email sai định dạng', { email: 'sai-email' }],
  ])('trả 422 khi %s', async (_name, body) => {
    const { app, repository, sendEmailVerification } =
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
      field: 'email',
      message: expect.any(String),
    });

    expect(response.body.error.requestId).toBe(
      response.headers['x-request-id'],
    );
    expect(repository.transaction).not.toHaveBeenCalled();
    expect(sendEmailVerification).not.toHaveBeenCalled();
  });

  it('trả 500 an toàn khi lưu token thất bại', async () => {
    const {
      app,
      transactionRepository,
      sendEmailVerification,
    } = createFixture();

    transactionRepository.createUserToken.mockRejectedValue(
      new Error('test-only-token-storage-error'),
    );

    const response = await request(app)
      .post(ENDPOINT)
      .send({ email: EMAIL })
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
    expect(sendEmailVerification).not.toHaveBeenCalled();
  });
});