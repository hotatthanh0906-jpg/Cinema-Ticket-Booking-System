import { AppError } from '../../utils/app-error.js';

function toProfile(row) {
  if (!row) throw new AppError('INVALID_TOKEN', 401, 'Tài khoản không còn tồn tại');
  const { id, email, fullName, role } = row;
  return { id, email, fullName, phone: row.phone ?? null, role, cinemaId: row.cinemaId ?? null };
}

export function createUsersService({ repository }) {
  return {
    async getMe(userId) {
      return toProfile(await repository.findProfile(userId));
    },
    async updateMe(userId, input) {
      return toProfile(await repository.updateProfile(userId, input));
    },
  };
}
