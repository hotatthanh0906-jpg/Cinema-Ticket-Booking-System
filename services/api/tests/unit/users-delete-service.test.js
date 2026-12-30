import { describe, expect, it, vi } from 'vitest';
import { createUsersService } from '../../src/modules/users/users.service.js';

const actor = {
  id: 'admin',
  role: 'admin',
  status: 'active',
  emailVerifiedAt: new Date(),
  lockedUntil: null,
};
function fixture({
  admins = [actor],
  target = { id: 'customer', role: 'customer', status: 'active' },
  error,
} = {}) {
  const trx = {
    lockActiveAdmins: vi.fn().mockResolvedValue(admins),
    findUserForUpdate: vi.fn().mockResolvedValue(target),
    deleteUser: error ? vi.fn().mockRejectedValue(error) : vi.fn().mockResolvedValue(1),
  };
  const repository = { transaction: vi.fn((callback) => callback(trx)) };
  return { trx, service: createUsersService({ repository }) };
}

describe('deleteUser service', () => {
  it('kiểm tra actor và khóa user trước khi xóa', async () => {
    const { trx, service } = fixture();
    await service.deleteUser(actor.id, 'customer');
    expect(trx.findUserForUpdate).toHaveBeenCalledWith('customer');
    expect(trx.deleteUser).toHaveBeenCalledWith('customer');
    expect(trx.lockActiveAdmins.mock.invocationCallOrder[0]).toBeLessThan(
      trx.findUserForUpdate.mock.invocationCallOrder[0],
    );
    expect(trx.findUserForUpdate.mock.invocationCallOrder[0]).toBeLessThan(
      trx.deleteUser.mock.invocationCallOrder[0],
    );
  });
  it('actor bị hạ quyền trước transaction bị từ chối', async () => {
    const { trx, service } = fixture({ admins: [] });
    await expect(service.deleteUser(actor.id, 'customer')).rejects.toMatchObject({ status: 403 });
    expect(trx.deleteUser).not.toHaveBeenCalled();
  });
  it('actor đang khóa tạm không được xóa', async () => {
    const { service } = fixture({
      admins: [{ ...actor, lockedUntil: new Date(Date.now() + 60_000) }],
    });
    await expect(service.deleteUser(actor.id, 'customer')).rejects.toMatchObject({
      code: 'ACCOUNT_LOCKED',
    });
  });
  it('không tự xóa dù còn admin khác', async () => {
    const { trx, service } = fixture({ admins: [actor, { ...actor, id: 'other' }], target: actor });
    await expect(service.deleteUser(actor.id, actor.id)).rejects.toMatchObject({
      code: 'INVALID_STATE',
      status: 409,
    });
    expect(trx.deleteUser).not.toHaveBeenCalled();
  });
  it('không xóa admin active cuối cùng', async () => {
    const { service } = fixture({ target: { ...actor, id: 'target-admin' } });
    await expect(service.deleteUser(actor.id, 'target-admin')).rejects.toMatchObject({
      code: 'INVALID_STATE',
    });
  });
  it('user không tồn tại trả 404', async () => {
    const { service, trx } = fixture({ target: null });
    await expect(service.deleteUser(actor.id, 'missing')).rejects.toMatchObject({
      status: 404,
    });
    expect(trx.deleteUser).not.toHaveBeenCalled();
  });
  it('lỗi FK thành lỗi nghiệp vụ không chứa tên bảng/SQL', async () => {
    const { service } = fixture({ error: { code: '23503', message: 'private SQL constraint' } });
    await expect(service.deleteUser(actor.id, 'customer')).rejects.toMatchObject({
      code: 'INVALID_STATE',
      status: 409,
    });
    await expect(service.deleteUser(actor.id, 'customer')).rejects.not.toHaveProperty(
      'message',
      'private SQL constraint',
    );
  });
  it('lỗi DB khác được giữ nguyên', async () => {
    const error = new Error('test-only-connection-unavailable');
    const { service } = fixture({ error });
    await expect(service.deleteUser(actor.id, 'customer')).rejects.toBe(error);
  });
});
