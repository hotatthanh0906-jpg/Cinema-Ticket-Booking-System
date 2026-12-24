import { describe, expect, it, vi } from 'vitest';
import { createUsersService } from '../../src/modules/users/users.service.js';
import { createUsersRouter } from '../../src/modules/users/users.routes.js';

const row = {
  id: 'user',
  email: 'a@example.test',
  fullName: 'An',
  role: 'customer',
  phone: null,
  cinemaId: null,
  passwordHash: 'test-only-private',
  failedLoginCount: 5,
  lockedUntil: new Date(),
};
describe('users service', () => {
  it.each(['getMe', 'updateMe'])('%s chỉ trả DTO allowlist', async (method) => {
    const repository = {
      findProfile: vi.fn().mockResolvedValue(row),
      updateProfile: vi.fn().mockResolvedValue(row),
    };
    const result = await createUsersService({ repository })[method]('user', { fullName: 'An' });
    expect(Object.keys(result).sort()).toEqual([
      'cinemaId',
      'email',
      'fullName',
      'id',
      'phone',
      'role',
    ]);
  });
  it.each(['getMe', 'updateMe'])('%s từ chối tài khoản biến mất', async (method) => {
    const repository = { findProfile: vi.fn(), updateProfile: vi.fn() };
    await expect(createUsersService({ repository })[method]('user', {})).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
      status: 401,
    });
  });
  it.each(['getMe', 'updateMe'])('%s giữ nguyên lỗi DB', async (method) => {
    const error = new Error('test-only-database-unavailable');
    const repository = {
      findProfile: vi.fn().mockRejectedValue(error),
      updateProfile: vi.fn().mockRejectedValue(error),
    };
    await expect(createUsersService({ repository })[method]('user', {})).rejects.toBe(error);
  });
  it('chuẩn hóa giá trị nullable trong DTO', async () => {
    const service = createUsersService({
      repository: {
        findProfile: vi.fn().mockResolvedValue({ ...row, phone: undefined, cinemaId: undefined }),
      },
    });
    expect(await service.getMe('user')).toMatchObject({ phone: null, cinemaId: null });
  });
  it('router thiếu authenticate fail-closed ngay khi cấu hình', () => {
    expect(() => createUsersRouter({ service: {} })).toThrow('authenticate');
  });
});
