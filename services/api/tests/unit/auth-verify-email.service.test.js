import { describe, expect, it, vi } from 'vitest';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { hashOpaqueToken } from '../../src/utils/opaque-token.js';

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

  const service = createAuthService({
    repository,
    sendEmailVerification: vi.fn(),
    webBaseUrl: 'https://cinema.example.test',
    logger: { warn: vi.fn() },
    now: () => new Date('2026-12-20T00:00:00Z'),
  });

  return { service, repository, transactionRepository };
}

describe('auth service: verifyEmail', () => {
  it('xác thực token hợp lệ trong transaction', async () => {
    const { service, repository, transactionRepository } =
      createFixture();

    await expect(
      service.verifyEmail({ token: TOKEN }),
    ).resolves.toBeUndefined();

    expect(repository.transaction).toHaveBeenCalledTimes(1);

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

  it('từ chối token không tồn tại', async () => {
    const { service, transactionRepository } = createFixture();

    transactionRepository.findUserTokenByHashForUpdate
      .mockResolvedValue(undefined);

    await expect(
      service.verifyEmail({ token: TOKEN }),
    ).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
      status: 401,
    });

    expect(
      transactionRepository.markEmailVerified,
    ).not.toHaveBeenCalled();
  });

  it.each([
    ['đã quá hạn', new Date('2026-12-19T00:00:00Z')],
    ['đúng thời điểm hết hạn', new Date('2026-12-20T00:00:00Z')],
  ])('từ chối token %s', async (_name, expiresAt) => {
    const { service, transactionRepository } = createFixture({
      expiresAt,
    });

    await expect(
      service.verifyEmail({ token: TOKEN }),
    ).rejects.toMatchObject({
      code: 'TOKEN_EXPIRED',
      status: 401,
    });

    expect(
      transactionRepository.markEmailVerified,
    ).not.toHaveBeenCalled();
  });

  it.each([
    [
      'sai mục đích',
      { purpose: 'password_reset' },
    ],
    [
      'đã dùng',
      { usedAt: new Date('2026-12-19T12:00:00Z') },
    ],
    [
      'đã dùng và đã hết hạn',
      {
        usedAt: new Date('2026-12-19T12:00:00Z'),
        expiresAt: new Date('2026-12-19T18:00:00Z'),
      },
    ],
  ])('trả INVALID_TOKEN khi token %s', async (_name, overrides) => {
    const { service, transactionRepository } = createFixture(
      overrides,
    );

    await expect(
      service.verifyEmail({ token: TOKEN }),
    ).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
      status: 401,
    });

    expect(
      transactionRepository.markEmailVerified,
    ).not.toHaveBeenCalled();
  });

  it('truyền tiếp lỗi khi cập nhật xác thực email thất bại', async () => {
    const { service, transactionRepository } = createFixture();

    const updateError = new Error(
      'test-only-verification-update-error',
    );

    transactionRepository.markEmailVerified.mockRejectedValue(
      updateError,
    );

    await expect(
      service.verifyEmail({ token: TOKEN }),
    ).rejects.toBe(updateError);
  });
});