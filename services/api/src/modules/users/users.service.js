import { AppError } from '../../utils/app-error.js';
import { hashPassword } from '../../utils/password.js';

const hasCinema = (role) => role === 'staff' || role === 'manager';
function cinemaError() {
  return new AppError('VALIDATION_ERROR', 422, 'Cụm rạp không hợp lệ', [
    { field: 'cinemaId', message: 'Vui lòng chọn một cụm rạp tồn tại cho nhân viên hoặc quản lý' },
  ]);
}
function toAdminUser(row) {
  const { id, email, fullName, role, status } = row;
  return {
    id,
    email,
    fullName,
    role,
    status,
    cinemaId: row.cinemaId ?? null,
    emailVerifiedAt: row.emailVerifiedAt ? new Date(row.emailVerifiedAt).toISOString() : null,
    createdAt: new Date(row.createdAt).toISOString(),
  };
}
function storageError(error) {
  if (error.code === '23505' && error.constraint?.includes('email'))
    return new AppError('EMAIL_TAKEN', 409, 'Email đã được sử dụng');
  if (error.code === '23503' && error.constraint?.includes('cinema')) return cinemaError();
  return error;
}
function assertAdmin(admins, actorId, checkedAt) {
  const actor = admins.find((user) => user.id === actorId);
  if (!actor || !actor.emailVerifiedAt)
    throw new AppError('FORBIDDEN', 403, 'Bạn không còn quyền quản trị người dùng');
  if (actor.lockedUntil && new Date(actor.lockedUntil) > checkedAt)
    throw new AppError('ACCOUNT_LOCKED', 403, 'Tài khoản đang bị khóa');
}

function toProfile(row) {
  if (!row) throw new AppError('INVALID_TOKEN', 401, 'Tài khoản không còn tồn tại');
  const { id, email, fullName, role } = row;
  return { id, email, fullName, phone: row.phone ?? null, role, cinemaId: row.cinemaId ?? null };
}

export function createUsersService({ repository, now = () => new Date() }) {
  return {
    async getMe(userId) {
      return toProfile(await repository.findProfile(userId));
    },
    async updateMe(userId, input) {
      return toProfile(await repository.updateProfile(userId, input));
    },
    async listUsers(input) {
      const { data, total } = await repository.listUsers(input);
      return {
        data: data.map(toAdminUser),
        meta: {
          page: input.page,
          pageSize: input.pageSize,
          total,
          totalPages: Math.ceil(total / input.pageSize),
        },
      };
    },
    async createUser(actorId, input) {
      const passwordHash = await hashPassword(input.password);
      try {
        return await repository.transaction(async (trx) => {
          const checkedAt = now();
          assertAdmin(await trx.lockActiveAdmins(), actorId, checkedAt);
          if (!hasCinema(input.role) || !input.cinemaId || !(await trx.findCinema(input.cinemaId)))
            throw cinemaError();
          return toAdminUser(
            await trx.insertUser({
              email: input.email,
              fullName: input.fullName,
              passwordHash,
              role: input.role,
              cinemaId: input.cinemaId,
              status: 'active',
              emailVerifiedAt: checkedAt,
              createdAt: checkedAt,
              updatedAt: checkedAt,
            }),
          );
        });
      } catch (error) {
        throw storageError(error);
      }
    },
    async updateUser(actorId, userId, input) {
      try {
        return await repository.transaction(async (trx) => {
          const checkedAt = now();
          // Lock the complete active-admin set in stable order before the target.
          // Recheck the actor too: middleware may have run before a concurrent demotion.
          const admins = await trx.lockActiveAdmins();
          assertAdmin(admins, actorId, checkedAt);
          const current = await trx.findUserForUpdate(userId);
          if (!current) throw new AppError('NOT_FOUND', 404, 'Không tìm thấy người dùng');
          const role = input.role ?? current.role;
          const status = input.status ?? current.status;
          if (actorId === userId && (role !== 'admin' || status !== 'active'))
            throw new AppError('INVALID_STATE', 409, 'Không được tự khóa hoặc tự hạ quyền');
          if (
            current.role === 'admin' &&
            current.status === 'active' &&
            (role !== 'admin' || status !== 'active') &&
            admins.length <= 1
          )
            throw new AppError('INVALID_STATE', 409, 'Phải giữ ít nhất một admin hoạt động');
          if (input.status === 'active' && !current.emailVerifiedAt)
            throw new AppError(
              'INVALID_STATE',
              409,
              'Không thể kích hoạt tài khoản chưa xác thực email',
            );
          if (
            input.status === 'pending_verification' &&
            (current.emailVerifiedAt ||
              !['locked', 'pending_verification'].includes(current.status))
          )
            throw new AppError(
              'INVALID_STATE',
              409,
              'Chỉ mở khóa về Chưa xác thực cho tài khoản chưa xác thực email',
            );
          let cinemaId = null;
          if (hasCinema(role)) {
            cinemaId = Object.hasOwn(input, 'cinemaId') ? input.cinemaId : current.cinemaId;
            if (!cinemaId || !(await trx.findCinema(cinemaId))) throw cinemaError();
          } else if (input.cinemaId != null) throw cinemaError();
          const changes = { role, status, cinemaId, updatedAt: checkedAt };
          if (
            input.status === 'active' ||
            (input.status === 'pending_verification' && current.status === 'locked')
          )
            Object.assign(changes, { failedLoginCount: 0, lockedUntil: null });
          const updated = await trx.updateUser(userId, changes);
          if (status === 'locked') await trx.revokeAllForUser(userId, checkedAt);
          return toAdminUser(updated);
        });
      } catch (error) {
        throw storageError(error);
      }
    },
    async deleteUser(actorId, userId) {
      try {
        await repository.transaction(async (trx) => {
          const admins = await trx.lockActiveAdmins();
          assertAdmin(admins, actorId, now());
          const current = await trx.findUserForUpdate(userId);
          if (!current) throw new AppError('NOT_FOUND', 404, 'Không tìm thấy người dùng');
          if (actorId === userId)
            throw new AppError('INVALID_STATE', 409, 'Không được tự xóa tài khoản đang dùng');
          if (current.role === 'admin' && current.status === 'active' && admins.length <= 1)
            throw new AppError('INVALID_STATE', 409, 'Phải giữ ít nhất một admin hoạt động');
          if ((await trx.deleteUser(userId)) !== 1)
            throw new AppError('NOT_FOUND', 404, 'Không tìm thấy người dùng');
        });
      } catch (error) {
        if (error.code === '23503')
          throw new AppError(
            'INVALID_STATE',
            409,
            'Tài khoản có dữ liệu nghiệp vụ liên quan. Vui lòng khóa tài khoản thay vì xóa.',
          );
        throw error;
      }
    },
  };
}
