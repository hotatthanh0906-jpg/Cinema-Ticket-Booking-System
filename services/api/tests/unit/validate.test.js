import { describe, expect, it, vi } from 'vitest';
import { validate } from '../../src/middlewares/validate.js';
import { AppError } from '../../src/utils/app-error.js';
import {
  loginSchema,
  registerSchema,
  verifyEmailSchema,
  resendVerificationSchema,
} from '../../src/modules/auth/schema.js';

async function runValidation(schema, body) {
  const req = { body, query: {}, params: {} };
  const res = { locals: {} };
  const next = vi.fn();

  await validate(schema)(req, res, next);

  return { res, next };
}

describe('validate', () => {
  const credentials = {
    email: 'an@example.test',
    password: 'abc12345',
  };

  const registration = {
    ...credentials,
    fullName: 'Nguyễn Văn An',
  };

  it.each([
    [
      'đăng nhập',
      loginSchema,
      { ...credentials, email: ' AN@EXAMPLE.TEST ' },
      credentials,
    ],
    [
      'đăng ký',
      registerSchema,
      { ...registration, phone: '0901234567' },
      { ...registration, phone: '+84901234567' },
    ],
    [
      'xác thực email',
      verifyEmailSchema,
      { token: 'AbC_123-example' },
      { token: 'AbC_123-example' },
    ],
    [
      'gửi lại email',
      resendVerificationSchema,
      { email: ' AN@EXAMPLE.TEST ' },
      { email: 'an@example.test' },
    ],
  ])('chuyển tiếp dữ liệu %s hợp lệ', async (_name, schema, body, expected) => {
    const { res, next } = await runValidation(schema, body);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith();
    expect(res.locals.validated).toEqual({
      body: expected,
      query: {},
      params: {},
    });
  });

  it.each([
    ['đăng nhập', loginSchema, { ...credentials, email: 'sai-email' }, 'email'],
    ['đăng ký', registerSchema, { ...registration, fullName: '   ' }, 'fullName'],
    ['xác thực email', verifyEmailSchema, { token: '' }, 'token'],
    ['gửi lại email', resendVerificationSchema, {}, 'email'],
  ])('chuyển lỗi %s thành AppError', async (_name, schema, body, field) => {
    const { res, next } = await runValidation(schema, body);

    expect(next).toHaveBeenCalledTimes(1);

    const error = next.mock.calls[0][0];

    expect(error).toBeInstanceOf(AppError);
    expect(error.status).toBe(422);
    expect(error.code).toBe('VALIDATION_ERROR');
    expect(error.details).toContainEqual(
      expect.objectContaining({ field }),
    );
    expect(res.locals.validated).toBeUndefined();
  });
});