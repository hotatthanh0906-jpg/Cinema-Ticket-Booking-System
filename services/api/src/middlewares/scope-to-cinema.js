import { authenticatedUserSchema } from '@cinema/shared/auth';
import { AppError } from '../utils/app-error.js';

export function scopeToCinema(req, _res, next) {
  req.cinemaScope = undefined;
  const user = authenticatedUserSchema.safeParse(req.user);
  if (!user.success) return next(new AppError('UNAUTHENTICATED', 401, 'Vui lòng đăng nhập'));
  if (user.data.role === 'admin') {
    req.cinemaScope = null;
    return next();
  }
  if (['staff', 'manager'].includes(user.data.role)) {
    req.cinemaScope = user.data.cinemaId.toLowerCase();
    return next();
  }
  return next(new AppError('FORBIDDEN', 403, 'Bạn không có quyền truy cập dữ liệu vận hành rạp'));
}
