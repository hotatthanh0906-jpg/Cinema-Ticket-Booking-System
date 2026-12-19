import { describe, expect, it, vi } from 'vitest';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { verifyPassword } from '../../src/utils/password.js';
import { hashOpaqueToken } from '../../src/utils/opaque-token.js';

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
  const logger = { warn: vi.fn() };

  const service = createAuthService({
    repository,
    sendEmailVerification,
    webBaseUrl: 'https://cinema.example.test',
    logger,
    now: () => new Date('2026-12-20T00:00:00Z'),
  });

  return {
    service,
    repository,
    sendEmailVerification,
    logger,
  };
}

describe('auth service: register', () => {
  it('trả hồ sơ đúng contract khi đăng ký thành công', async () => {
    const { service, repository, sendEmailVerification } =
      createFixture();

    const result = await service.register(REGISTER_INPUT);

    expect(result).toEqual({
      id: USER_ID,
      email: REGISTER_INPUT.email,
      fullName: REGISTER_INPUT.fullName,
      role: 'customer',
      cinemaId: null,
      status: 'pending_verification',
    });

    expect(repository.findUserByEmail).toHaveBeenCalledWith(
      REGISTER_INPUT.email,
    );
    expect(
      repository.createUserWithVerificationToken,
    ).toHaveBeenCalledTimes(1);
    expect(sendEmailVerification).toHaveBeenCalledTimes(1);
  });

  it('từ chối email đã tồn tại và không tạo tài khoản mới', async () => {
    const { service, repository, sendEmailVerification } =
      createFixture();

    repository.findUserByEmail.mockResolvedValue({
      id: USER_ID,
      email: REGISTER_INPUT.email,
    });

    await expect(
      service.register(REGISTER_INPUT),
    ).rejects.toMatchObject({
      code: 'EMAIL_TAKEN',
      status: 409,
    });

    expect(
      repository.createUserWithVerificationToken,
    ).not.toHaveBeenCalled();
    expect(sendEmailVerification).not.toHaveBeenCalled();
  });

  it('lưu mật khẩu dạng băm và đối chiếu được mật khẩu gốc', async () => {
    const { service, repository } = createFixture();

    await service.register(REGISTER_INPUT);

    const saved =
      repository.createUserWithVerificationToken.mock.calls[0][0];

    expect(saved.user).not.toHaveProperty('password');
    expect(saved.user.passwordHash).not.toBe(REGISTER_INPUT.password);

    await expect(
      verifyPassword(
        REGISTER_INPUT.password,
        saved.user.passwordHash,
      ),
    ).resolves.toBe(true);
  });

  it('lưu token xác thực với đúng mục đích và hạn 24 giờ', async () => {
    const { service, repository } = createFixture();

    await service.register(REGISTER_INPUT);

    const saved =
      repository.createUserWithVerificationToken.mock.calls[0][0];

    expect(saved.verificationToken).toEqual({
      purpose: 'email_verification',
      tokenHash: expect.any(String),
      expiresAt: new Date('2026-12-21T00:00:00Z'),
    });
  });

  it('gửi đúng email, liên kết xác thực và requestId', async () => {
    const { service, repository, sendEmailVerification } =
      createFixture();

    const requestId = 'test-request-id';

    await service.register(REGISTER_INPUT, { requestId });

    expect(sendEmailVerification).toHaveBeenCalledWith(
      {
        to: REGISTER_INPUT.email,
        fullName: REGISTER_INPUT.fullName,
        verifyUrl: expect.any(String),
      },
      { requestId },
    );

    const email = sendEmailVerification.mock.calls[0][0];
    const verifyUrl = new URL(email.verifyUrl);
    const token = verifyUrl.searchParams.get('token');

    expect(verifyUrl.origin).toBe('https://cinema.example.test');
    expect(verifyUrl.pathname).toBe('/verify-email');
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const saved =
      repository.createUserWithVerificationToken.mock.calls[0][0];

    expect(saved.verificationToken.tokenHash).toBe(
      hashOpaqueToken(token),
    );
  });

  it('vẫn trả hồ sơ khi gửi email thất bại và ghi log an toàn', async () => {
    const {
      service,
      repository,
      sendEmailVerification,
      logger,
    } = createFixture();

    sendEmailVerification.mockRejectedValue(
      new Error('test-only-email-error'),
    );

    const requestId = 'test-request-id';
    const result = await service.register(
      REGISTER_INPUT,
      { requestId },
    );

    expect(result).toEqual({
      id: USER_ID,
      email: REGISTER_INPUT.email,
      fullName: REGISTER_INPUT.fullName,
      role: 'customer',
      cinemaId: null,
      status: 'pending_verification',
    });

    expect(
      repository.createUserWithVerificationToken,
    ).toHaveBeenCalledTimes(1);

    expect(logger.warn).toHaveBeenCalledTimes(1);
    expect(logger.warn).toHaveBeenCalledWith(
      {
        requestId,
        event: 'email_verification_failed',
      },
      'Chưa gửi được email xác thực',
    );
  });

  it('truyền tiếp lỗi lưu dữ liệu và không gửi email', async () => {
    const {
      service,
      repository,
      sendEmailVerification,
      logger,
    } = createFixture();

    const storageError = new Error('test-only-storage-error');

    repository.createUserWithVerificationToken.mockRejectedValue(
      storageError,
    );

    await expect(
      service.register(REGISTER_INPUT),
    ).rejects.toBe(storageError);

    expect(sendEmailVerification).not.toHaveBeenCalled();
    expect(logger.warn).not.toHaveBeenCalled();
  });

  it('luôn tạo customer chờ xác thực dù input kèm quyền khác', async () => {
    const { service, repository } = createFixture();

    const result = await service.register({
      ...REGISTER_INPUT,
      role: 'admin',
      cinemaId: '22222222-2222-4222-8222-222222222222',
      status: 'active',
    });

    const saved =
      repository.createUserWithVerificationToken.mock.calls[0][0];

    expect(saved.user).toMatchObject({
      role: 'customer',
      cinemaId: null,
      status: 'pending_verification',
    });

    expect(result.role).toBe('customer');
    expect(result.cinemaId).toBeNull();
    expect(result.status).toBe('pending_verification');
  });
});