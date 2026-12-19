import { describe, expect, it, vi } from 'vitest';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { hashOpaqueToken } from '../../src/utils/opaque-token.js';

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
    transactionRepository,
    sendEmailVerification,
    logger,
  };
}

describe('auth service: resendVerification', () => {
  it('tạo token hạn 24 giờ và gửi email cho tài khoản chờ xác thực', async () => {
    const {
      service,
      repository,
      transactionRepository,
      sendEmailVerification,
    } = createFixture();

    const requestId = 'resend-service-test';

    await expect(
      service.resendVerification({ email: EMAIL }, { requestId }),
    ).resolves.toBeUndefined();

    expect(repository.transaction).toHaveBeenCalledTimes(1);
    expect(
      transactionRepository.findUserByEmailForUpdate,
    ).toHaveBeenCalledWith(EMAIL);

    expect(
      transactionRepository.createUserToken,
    ).toHaveBeenCalledTimes(1);
    expect(
      transactionRepository.createUserToken,
    ).toHaveBeenCalledWith({
      userId: USER_ID,
      purpose: 'email_verification',
      tokenHash: expect.stringMatching(/^[a-f0-9]{64}$/),
      expiresAt: new Date('2026-12-21T00:00:00Z'),
    });

    expect(sendEmailVerification).toHaveBeenCalledTimes(1);
    expect(sendEmailVerification).toHaveBeenCalledWith(
      {
        to: EMAIL,
        fullName: 'Nguyễn Văn An',
        verifyUrl: expect.any(String),
      },
      { requestId },
    );
  });

  it('kết thúc bình thường khi email không tồn tại', async () => {
    const {
      service,
      transactionRepository,
      sendEmailVerification,
    } = createFixture();

    transactionRepository.findUserByEmailForUpdate
      .mockResolvedValue(undefined);

    await expect(
      service.resendVerification({ email: EMAIL }),
    ).resolves.toBeUndefined();

    expect(
      transactionRepository.createUserToken,
    ).not.toHaveBeenCalled();
    expect(sendEmailVerification).not.toHaveBeenCalled();
  });

  it.each(['active', 'locked'])(
    'không tạo token hay gửi email cho tài khoản %s',
    async (status) => {
      const {
        service,
        transactionRepository,
        sendEmailVerification,
      } = createFixture({ status });

      await expect(
        service.resendVerification({ email: EMAIL }),
      ).resolves.toBeUndefined();

      expect(
        transactionRepository.createUserToken,
      ).not.toHaveBeenCalled();
      expect(sendEmailVerification).not.toHaveBeenCalled();
    },
  );

  it('gửi liên kết chứa token khớp với bản băm được lưu', async () => {
    const {
      service,
      transactionRepository,
      sendEmailVerification,
    } = createFixture();

    await service.resendVerification({ email: EMAIL });

    const email = sendEmailVerification.mock.calls[0][0];
    const verifyUrl = new URL(email.verifyUrl);
    const token = verifyUrl.searchParams.get('token');

    expect(verifyUrl.origin).toBe('https://cinema.example.test');
    expect(verifyUrl.pathname).toBe('/verify-email');
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);

    const saved =
      transactionRepository.createUserToken.mock.calls[0][0];

    expect(saved.tokenHash).toBe(hashOpaqueToken(token));
  });

  it('không gửi lại khi đã có thời điểm xác thực email', async () => {
    const {
      service,
      transactionRepository,
      sendEmailVerification,
    } = createFixture({
      emailVerifiedAt: new Date('2026-12-19T00:00:00Z'),
    });

    await expect(
      service.resendVerification({ email: EMAIL }),
    ).resolves.toBeUndefined();

    expect(
      transactionRepository.createUserToken,
    ).not.toHaveBeenCalled();
    expect(sendEmailVerification).not.toHaveBeenCalled();
  });

  it('kết thúc bình thường và ghi log an toàn khi gửi email lỗi', async () => {
    const {
      service,
      transactionRepository,
      sendEmailVerification,
      logger,
    } = createFixture();

    sendEmailVerification.mockRejectedValue(
      new Error('test-only-mail-error'),
    );

    const requestId = 'resend-email-failure-test';

    await expect(
      service.resendVerification({ email: EMAIL }, { requestId }),
    ).resolves.toBeUndefined();

    expect(
      transactionRepository.createUserToken,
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

  it('truyền tiếp lỗi lưu token và không gửi email', async () => {
    const {
      service,
      transactionRepository,
      sendEmailVerification,
    } = createFixture();

    const storageError = new Error('test-only-token-storage-error');

    transactionRepository.createUserToken.mockRejectedValue(
      storageError,
    );

    await expect(
      service.resendVerification({ email: EMAIL }),
    ).rejects.toBe(storageError);

    expect(sendEmailVerification).not.toHaveBeenCalled();
  });
});