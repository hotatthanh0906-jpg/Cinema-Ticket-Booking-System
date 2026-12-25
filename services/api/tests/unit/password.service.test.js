import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPasswordService } from '../../src/modules/auth/password.service.js';
import * as passwordUtils from '../../src/utils/password.js';
import { hashOpaqueToken } from '../../src/utils/opaque-token.js';

const NOW = new Date('2030-01-01T00:00:00Z');
const USER_ID = '11111111-1111-4111-8111-111111111111';
const INPUT = { token: 'test-only-reset-token', newPassword: 'NewPass123' };
afterEach(() => vi.restoreAllMocks());
function fixture({ user: overrides = {}, token: tokenOverrides = {} } = {}) {
  const user = {
    id: USER_ID,
    email: 'an@example.test',
    fullName: 'Nguyễn Văn An',
    status: 'active',
    passwordHash: 'test-only-old-hash',
    emailVerifiedAt: NOW,
    ...overrides,
  };
  const token = {
    id: 'test-only-token-id',
    userId: USER_ID,
    purpose: 'password_reset',
    usedAt: null,
    expiresAt: new Date('2030-01-01T01:00:00Z'),
    ...tokenOverrides,
  };
  const repository = {
    transaction: vi.fn(),
    findUserByEmailForUpdate: vi.fn().mockResolvedValue(user),
    findUserForUpdate: vi.fn().mockResolvedValue(user),
    findUserTokenByHash: vi.fn().mockResolvedValue(token),
    findUserTokenByHashForUpdate: vi.fn().mockResolvedValue(token),
    insertResetToken: vi.fn(),
    updatePassword: vi.fn(),
    markResetTokensUsed: vi.fn(),
    revokeAllForUser: vi.fn(),
    findRefreshByHash: vi.fn().mockResolvedValue({ userId: USER_ID, familyId: 'test-only-family' }),
    findRefreshByHashForUpdate: vi
      .fn()
      .mockResolvedValue({ userId: USER_ID, familyId: 'test-only-family' }),
    revokeFamily: vi.fn(),
  };
  repository.transaction.mockImplementation((callback) => callback(repository));
  const sendPasswordReset = vi.fn();
  const logger = { warn: vi.fn() };
  vi.spyOn(passwordUtils, 'hashPassword').mockResolvedValue('test-only-new-hash');
  vi.spyOn(passwordUtils, 'verifyPassword').mockResolvedValue(true);
  const service = createPasswordService({
    repository,
    sendPasswordReset,
    webBaseUrl: 'https://cinema.example.test',
    logger,
    now: () => NOW,
  });
  return { service, repository, sendPasswordReset, logger, user, token };
}
describe('password service', () => {
  it('forgot lưu hash hạn 1 giờ và chỉ gửi email sau commit', async () => {
    const { service, repository, sendPasswordReset } = fixture();
    let committed = false;
    repository.transaction.mockImplementation(async (callback) => {
      const result = await callback(repository);
      committed = true;
      return result;
    });
    sendPasswordReset.mockImplementation(() => {
      expect(committed).toBe(true);
    });
    await service.forgotPassword({ email: 'an@example.test' }, { requestId: 'test-request' });
    const payload = sendPasswordReset.mock.calls[0][0];
    const link = new URL(payload.resetUrl);
    const rawToken = link.searchParams.get('token');
    expect(link.origin + link.pathname).toBe('https://cinema.example.test/reset-password');
    expect(Buffer.from(rawToken, 'base64url')).toHaveLength(32);
    expect(repository.insertResetToken).toHaveBeenCalledWith({
      userId: USER_ID,
      tokenHash: hashOpaqueToken(rawToken),
      expiresAt: new Date('2030-01-01T01:00:00Z'),
    });
    expect(sendPasswordReset.mock.calls[0][1]).toEqual({ requestId: 'test-request' });
  });
  it.each(['missing', 'locked'])('forgot bỏ qua user %s', async (kind) => {
    const { service, repository, sendPasswordReset } = fixture();
    repository.findUserByEmailForUpdate.mockResolvedValue(
      kind === 'missing' ? undefined : { status: 'locked' },
    );
    await service.forgotPassword({ email: 'an@example.test' });
    expect(repository.insertResetToken).not.toHaveBeenCalled();
    expect(sendPasswordReset).not.toHaveBeenCalled();
  });
  it('lỗi gửi mail không làm hỏng giao dịch hay lộ URL/token/error', async () => {
    const { service, sendPasswordReset, logger } = fixture();
    sendPasswordReset.mockRejectedValue(new Error('test-only-secret-smtp-error'));
    await expect(
      service.forgotPassword({ email: 'an@example.test' }, { requestId: 'test-id' }),
    ).resolves.toBeUndefined();
    expect(logger.warn).toHaveBeenCalledWith(
      { requestId: 'test-id', event: 'password_reset_email_failed' },
      expect.any(String),
    );
    expect(JSON.stringify(logger.warn.mock.calls)).not.toContain('secret');
  });
  it('lỗi DB khi quên mật khẩu không bị che thành thành công và không gửi email', async () => {
    const { service, repository, sendPasswordReset } = fixture();
    repository.insertResetToken.mockRejectedValue(new Error('test-only-insert-error'));
    await expect(service.forgotPassword({ email: 'an@example.test' })).rejects.toThrow(
      'test-only-insert-error',
    );
    expect(sendPasswordReset).not.toHaveBeenCalled();
  });
  it('reset khóa user trước token và thu hồi phiên cùng giao dịch', async () => {
    const { service, repository } = fixture();
    await service.resetPassword(INPUT);
    expect(repository.findUserTokenByHash).toHaveBeenCalledWith(hashOpaqueToken(INPUT.token));
    expect(repository.findUserForUpdate.mock.invocationCallOrder[0]).toBeLessThan(
      repository.findUserTokenByHashForUpdate.mock.invocationCallOrder[0],
    );
    expect(repository.updatePassword).toHaveBeenCalledWith(USER_ID, 'test-only-new-hash', NOW);
    expect(repository.markResetTokensUsed).toHaveBeenCalledWith(USER_ID, NOW);
    expect(repository.revokeAllForUser).toHaveBeenCalledWith(USER_ID, NOW);
  });
  it.each([
    [{ purpose: 'email_verification' }, 'INVALID_TOKEN'],
    [{ usedAt: NOW, expiresAt: NOW }, 'INVALID_TOKEN'],
    [{ expiresAt: NOW }, 'TOKEN_EXPIRED'],
    [{ userId: 'different-owner' }, 'INVALID_TOKEN'],
  ])('reset từ chối token %j', async (token, code) => {
    const { service, repository } = fixture({ token });
    await expect(service.resetPassword(INPUT)).rejects.toMatchObject({ code, status: 401 });
    expect(repository.updatePassword).not.toHaveBeenCalled();
  });
  it.each(['findUserTokenByHash', 'findUserTokenByHashForUpdate', 'findUserForUpdate'])(
    'reset từ chối bản ghi biến mất tại %s',
    async (method) => {
      const { service, repository } = fixture();
      repository[method].mockResolvedValue(undefined);
      await expect(service.resetPassword(INPUT)).rejects.toMatchObject({ code: 'INVALID_TOKEN' });
    },
  );
  it('khóa quản trị không reset hoặc đổi mật khẩu', async () => {
    const { service, repository } = fixture({ user: { status: 'locked' } });
    await expect(service.resetPassword(INPUT)).rejects.toMatchObject({
      code: 'ACCOUNT_LOCKED',
      status: 403,
    });
    await expect(
      service.changePassword(USER_ID, {
        currentPassword: 'OldPass123',
        newPassword: INPUT.newPassword,
      }),
    ).rejects.toMatchObject({ code: 'ACCOUNT_LOCKED' });
    expect(repository.updatePassword).not.toHaveBeenCalled();
  });
  it('reset không tự kiểm tra active; repository giữ nguyên trạng thái pending và email', async () => {
    const { service, repository } = fixture({
      user: { status: 'pending_verification', emailVerifiedAt: null },
    });
    await service.resetPassword(INPUT);
    expect(repository.updatePassword).toHaveBeenCalledWith(USER_ID, 'test-only-new-hash', NOW);
  });
  it('đổi mật khẩu cho phép khóa tạm, kiểm tra mật khẩu hiện tại và thu hồi phiên', async () => {
    const { service, repository, user } = fixture({
      user: { lockedUntil: new Date('2030-01-01T00:15:00Z') },
    });
    await service.changePassword(USER_ID, {
      currentPassword: ' old ',
      newPassword: INPUT.newPassword,
    });
    expect(passwordUtils.verifyPassword).toHaveBeenCalledWith(' old ', user.passwordHash);
    expect(repository.updatePassword).toHaveBeenCalledWith(USER_ID, 'test-only-new-hash', NOW);
    expect(repository.revokeAllForUser).toHaveBeenCalled();
  });
  it('sai mật khẩu hiện tại không đổi password hay thu hồi', async () => {
    const { service, repository } = fixture();
    passwordUtils.verifyPassword.mockResolvedValue(false);
    await expect(
      service.changePassword(USER_ID, { currentPassword: 'wrong', newPassword: INPUT.newPassword }),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', status: 401 });
    expect(repository.updatePassword).not.toHaveBeenCalled();
  });
  it.each([{ status: 'pending_verification' }, { emailVerifiedAt: null }])(
    'change chặn tài khoản chưa xác thực %j',
    async (user) => {
      const { service } = fixture({ user });
      await expect(
        service.changePassword(USER_ID, { currentPassword: 'old', newPassword: INPUT.newPassword }),
      ).rejects.toMatchObject({ code: 'EMAIL_NOT_VERIFIED', status: 403 });
    },
  );
  it('change chặn user đã bị xóa', async () => {
    const { service, repository } = fixture();
    repository.findUserForUpdate.mockResolvedValue(undefined);
    await expect(
      service.changePassword(USER_ID, { currentPassword: 'old', newPassword: INPUT.newPassword }),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED' });
  });
  it.each([undefined, null, '', {}, false])(
    'logout cookie %s là thao tác lặp an toàn',
    async (token) => {
      const { service, repository } = fixture();
      await service.logout(token);
      expect(repository.transaction).not.toHaveBeenCalled();
    },
  );
  it('logout khóa user trước token rồi thu hồi đúng họ', async () => {
    const { service, repository } = fixture();
    await service.logout('test-only-refresh');
    expect(repository.findUserForUpdate.mock.invocationCallOrder[0]).toBeLessThan(
      repository.findRefreshByHashForUpdate.mock.invocationCallOrder[0],
    );
    expect(repository.revokeFamily).toHaveBeenCalledWith('test-only-family', NOW);
    expect(repository.revokeAllForUser).not.toHaveBeenCalled();
  });
  it.each(['findRefreshByHash', 'findRefreshByHashForUpdate'])(
    'logout bỏ qua token biến mất %s',
    async (method) => {
      const { service, repository } = fixture();
      repository[method].mockResolvedValue(undefined);
      await service.logout('test-only-refresh');
      expect(repository.revokeFamily).not.toHaveBeenCalled();
    },
  );
  it.each(['updatePassword', 'markResetTokensUsed', 'revokeAllForUser'])(
    'reset chuyển tiếp lỗi %s để rollback',
    async (method) => {
      const { service, repository } = fixture();
      const error = new Error('test-only-storage-error');
      repository[method].mockRejectedValue(error);
      await expect(service.resetPassword(INPUT)).rejects.toBe(error);
    },
  );
});
