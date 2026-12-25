import { describe, expect, it, vi } from 'vitest';
import { createLoginAttemptsService } from '../../src/modules/auth/login-attempts.service.js';

const NOW = new Date('2030-01-01T00:00:00Z');
const USER_ID = '11111111-1111-4111-8111-111111111111';
function fixture(overrides = {}) {
  const user = {
    id: USER_ID,
    status: 'active',
    failedLoginCount: 0,
    lockedUntil: null,
    ...overrides,
  };
  const repository = {
    transaction: vi.fn(),
    findUserForUpdate: vi.fn().mockResolvedValue(user),
    updateLoginState: vi.fn().mockResolvedValue(user),
    revokeAllForUser: vi.fn(),
  };
  repository.transaction.mockImplementation((callback) => callback(repository));
  const service = createLoginAttemptsService({ repository, now: () => NOW });
  return { service, repository, user };
}
describe('login attempts', () => {
  it('lần sai đầu tăng bộ đếm, chưa thu hồi phiên', async () => {
    const { service, repository } = fixture();
    await service.recordFailure(USER_ID);
    expect(repository.findUserForUpdate).toHaveBeenCalledWith(USER_ID);
    expect(repository.updateLoginState).toHaveBeenCalledWith(USER_ID, {
      failedLoginCount: 1,
      lockedUntil: null,
      updatedAt: NOW,
    });
    expect(repository.revokeAllForUser).not.toHaveBeenCalled();
  });
  it('lần sai thứ 5 commit khóa và thu hồi trước khi ném ACCOUNT_LOCKED', async () => {
    const { service, repository } = fixture({ failedLoginCount: 4 });
    let committed = false;
    repository.transaction.mockImplementation(async (callback) => {
      const result = await callback(repository);
      committed = true;
      return result;
    });
    await expect(service.recordFailure(USER_ID)).rejects.toMatchObject({
      code: 'ACCOUNT_LOCKED',
      status: 403,
    });
    expect(committed).toBe(true);
    expect(repository.updateLoginState).toHaveBeenCalledWith(USER_ID, {
      failedLoginCount: 5,
      lockedUntil: new Date('2030-01-01T00:15:00Z'),
      updatedAt: NOW,
    });
    expect(repository.revokeAllForUser).toHaveBeenCalledWith(USER_ID, NOW);
  });
  it.each([NOW, new Date('2029-12-31T23:59:59Z')])(
    'khóa hết hạn %s bắt đầu lại từ lần sai 1',
    async (lockedUntil) => {
      const { service, repository } = fixture({ failedLoginCount: 5, lockedUntil });
      await service.recordFailure(USER_ID);
      expect(repository.updateLoginState).toHaveBeenCalledWith(USER_ID, {
        failedLoginCount: 1,
        lockedUntil: null,
        updatedAt: NOW,
      });
    },
  );
  it.each([{ status: 'locked' }, { lockedUntil: new Date('2030-01-01T00:15:00Z') }])(
    'không ghi đè khóa %j khi đúng hoặc sai mật khẩu',
    async (overrides) => {
      const { service, repository } = fixture(overrides);
      await expect(service.recordFailure(USER_ID)).rejects.toMatchObject({
        code: 'ACCOUNT_LOCKED',
      });
      await expect(service.recordSuccess(USER_ID)).rejects.toMatchObject({
        code: 'ACCOUNT_LOCKED',
      });
      expect(repository.updateLoginState).not.toHaveBeenCalled();
      expect(repository.revokeAllForUser).not.toHaveBeenCalled();
    },
  );
  it('recordSuccess kiểm tra bản ghi mới nhất và trả user đã reset bộ đếm', async () => {
    const { service, repository } = fixture({ failedLoginCount: 3 });
    const latest = { id: USER_ID, role: 'admin', failedLoginCount: 0, lockedUntil: null };
    repository.updateLoginState.mockResolvedValue(latest);
    await expect(service.recordSuccess(USER_ID)).resolves.toEqual(latest);
    expect(repository.updateLoginState).toHaveBeenCalledWith(USER_ID, {
      failedLoginCount: 0,
      lockedUntil: null,
      updatedAt: NOW,
    });
  });
  it('recordSuccess không mở khóa mới được request khác ghi vào DB', async () => {
    const { service, repository } = fixture();
    repository.findUserForUpdate.mockResolvedValue({
      id: USER_ID,
      status: 'active',
      failedLoginCount: 5,
      lockedUntil: new Date('2030-01-01T00:15:00Z'),
    });
    await expect(service.recordSuccess(USER_ID)).rejects.toMatchObject({
      code: 'ACCOUNT_LOCKED',
      status: 403,
    });
    expect(repository.updateLoginState).not.toHaveBeenCalled();
  });
  it('user bị xóa: không đếm sai, không báo thành công', async () => {
    const { service, repository } = fixture();
    repository.findUserForUpdate.mockResolvedValue(undefined);
    await service.recordFailure(USER_ID);
    await expect(service.recordSuccess(USER_ID)).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      status: 401,
    });
    expect(repository.updateLoginState).not.toHaveBeenCalled();
  });
  it.each(['findUserForUpdate', 'updateLoginState', 'revokeAllForUser'])(
    'không nuốt lỗi DB tại %s',
    async (method) => {
      const { service, repository } = fixture({ failedLoginCount: 4 });
      const error = new Error('test-only-storage-error');
      repository[method].mockRejectedValue(error);
      await expect(service.recordFailure(USER_ID)).rejects.toBe(error);
    },
  );
});
