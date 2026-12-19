import { describe, expect, it, vi } from 'vitest';
import express from 'express';
import request from 'supertest';
import { requestId } from '../../src/middlewares/request-id.js';
import { errorHandler } from '../../src/middlewares/error-handler.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { createAuthRouter } from '../../src/modules/auth/auth.routes.js';
import { registerResponseSchema } from '@cinema/shared/auth';

const ENDPOINT = '/api/v1/auth/register';
const USER_ID = '11111111-1111-4111-8111-111111111111';

const REGISTER_INPUT = {
  email: 'an@example.com',
  password: 'TestPass123',
  fullName: 'Nguyễn Văn An',
};

function createFixture() {
  const repository = {
    findUserByEmail: vi.fn().mockResolvedValue(undefined),
    createUserWithVerificationToken: vi.fn().mockImplementation(
      async ({ user }) => ({
        id: USER_ID,
        ...user,
      }),
    ),
  };

  const sendEmailVerification = vi.fn().mockResolvedValue(undefined);

  const authService = createAuthService({
    repository,
    sendEmailVerification,
    webBaseUrl: 'https://cinema.example.test',
    logger: { warn: vi.fn() },
  });

  const app = express();

  app.use(requestId);
  app.use(express.json({ limit: '100kb' }));
  app.use('/api/v1/auth', createAuthRouter({ authService }));
  app.use(errorHandler);

  return { app, repository, sendEmailVerification };
}

describe('POST /api/v1/auth/register', () => {
  it('trả 201 với hồ sơ đã chuẩn hóa và không lưu cache', async () => {
    const { app, repository, sendEmailVerification } = createFixture();

    const response = await request(app)
      .post(ENDPOINT)
      .set('X-Request-Id', 'register-http-test')
      .send({
        ...REGISTER_INPUT,
        email: ' AN@EXAMPLE.COM ',
        fullName: ' Nguyễn Văn An ',
      })
      .expect(201);
    expect(registerResponseSchema.parse(response.body)).toEqual(
      response.body,
    );
    expect(response.body).toEqual({
      data: {
        id: USER_ID,
        email: REGISTER_INPUT.email,
        fullName: REGISTER_INPUT.fullName,
        role: 'customer',
        cinemaId: null,
        status: 'pending_verification',
      },
    });

    expect(response.headers['cache-control']).toBe('no-store');

    expect(response.headers.location).toBe(
      `/api/v1/users/${USER_ID}`,
    );
    expect(response.headers['x-request-id']).toBe(
      'register-http-test',
    );

    expect(repository.findUserByEmail).toHaveBeenCalledWith(
      REGISTER_INPUT.email,
    );

    const saved =
      repository.createUserWithVerificationToken.mock.calls[0][0];

    expect(saved.user.phone).toBeNull();
    expect(sendEmailVerification).toHaveBeenCalledTimes(1);
  });

  it('trả 409 EMAIL_TAKEN khi email đã tồn tại', async () => {
    const { app, repository, sendEmailVerification } = createFixture();

    repository.findUserByEmail.mockResolvedValue({
      id: USER_ID,
      email: REGISTER_INPUT.email,
    });

    const response = await request(app)
      .post(ENDPOINT)
      .set('X-Request-Id', 'duplicate-register-test')
      .send(REGISTER_INPUT)
      .expect(409);

    expect(response.body).toEqual({
      error: {
        code: 'EMAIL_TAKEN',
        message: 'Email đã được sử dụng',
        details: [],
        requestId: 'duplicate-register-test',
      },
    });

    expect(
      repository.createUserWithVerificationToken,
    ).not.toHaveBeenCalled();
    expect(sendEmailVerification).not.toHaveBeenCalled();
  });

  it.each([
    ['email', 'sai-email'],
    ['password', 'short1'],
    ['fullName', '   '],
    ['phone', '123'],
  ])('trả 422 khi trường %s không hợp lệ', async (field, value) => {
    const { app, repository, sendEmailVerification } = createFixture();

    const response = await request(app)
      .post(ENDPOINT)
      .send({
        ...REGISTER_INPUT,
        [field]: value,
      })
      .expect(422);

    expect(response.body.error).toMatchObject({
      code: 'VALIDATION_ERROR',
      message: 'Dữ liệu không hợp lệ',
      requestId: expect.any(String),
    });

    expect(response.body.error.details).toContainEqual({
      field,
      message: expect.any(String),
    });

    expect(response.body.error.requestId).toBe(
      response.headers['x-request-id'],
    );

    expect(repository.findUserByEmail).not.toHaveBeenCalled();
    expect(
      repository.createUserWithVerificationToken,
    ).not.toHaveBeenCalled();
    expect(sendEmailVerification).not.toHaveBeenCalled();
  });

  it.each([
    ['0901234567', '+84901234567'],
    ['+84901234567', '+84901234567'],
    ['', null],
  ])('chuẩn hóa phone %j thành %j khi lưu', async (phone, expected) => {
    const { app, repository } = createFixture();

    await request(app)
      .post(ENDPOINT)
      .send({
        ...REGISTER_INPUT,
        phone,
      })
      .expect(201);

    const saved =
      repository.createUserWithVerificationToken.mock.calls[0][0];

    expect(saved.user.phone).toBe(expected);
  });

  it('trả 500 an toàn khi lưu dữ liệu thất bại', async () => {
    const { app, repository, sendEmailVerification } = createFixture();

    repository.createUserWithVerificationToken.mockRejectedValue(
      new Error('test-only-private-storage-error'),
    );

    const response = await request(app)
      .post(ENDPOINT)
      .send(REGISTER_INPUT)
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
