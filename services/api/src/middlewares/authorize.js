import { authenticatedUserSchema } from '@cinema/shared/auth';
import { AppError } from '../utils/app-error.js';

const ROLES = new Set(['customer', 'staff', 'manager', 'admin']);
export function authorize(...roles) {
  if (roles.length === 0 || roles.some((role) => !ROLES.has(role))) {
    throw new Error('Danh sách vai trò authorize không hợp lệ');
  }
  const allowed = new Set(roles);
  return function authorizeRole(req, _res, next) {
    const user = authenticatedUserSchema.safeParse(req.user);
    if (!user.success) return next(new AppError('UNAUTHENTICATED', 401, 'Vui lòng đăng nhập'));
    if (!allowed.has(user.data.role))
      return next(new AppError('FORBIDDEN', 403, 'Bạn không có quyền thực hiện thao tác này'));
    return next();
  };
}

// Must run after optionalAuthenticate; an unverified Bearer is never a guest.
export function allowGuestOrCustomer(req, _res, next) {
  if (req.user === undefined && req.get('Authorization') === undefined) return next();
  const user = authenticatedUserSchema.safeParse(req.user);
  if (!user.success) return next(new AppError('UNAUTHENTICATED', 401, 'Vui lòng đăng nhập'));
  if (user.data.role !== 'customer')
    return next(new AppError('FORBIDDEN', 403, 'Chức năng này chỉ dành cho khách đặt vé'));
  return next();
}
