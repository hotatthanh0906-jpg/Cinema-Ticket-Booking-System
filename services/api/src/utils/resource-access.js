import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { authenticatedUserSchema } from '@cinema/shared/auth';
import { AppError } from './app-error.js';
import { hashOpaqueToken } from './opaque-token.js';

const uuidSchema = z.uuid();
function uuid(value) {
  return uuidSchema.safeParse(value).success ? value.toLowerCase() : undefined;
}
function notFound() {
  return new AppError('NOT_FOUND', 404, 'Không tìm thấy tài nguyên');
}
function checkedScope(cinemaScope) {
  if (cinemaScope === null) return null;
  const scope = uuid(cinemaScope);
  if (!scope) throw new Error('Chưa cấu hình phạm vi rạp hợp lệ');
  return scope;
}

export function assertCinemaScope(cinemaScope, targetCinemaId) {
  const scope = checkedScope(cinemaScope);
  const target = uuid(targetCinemaId);
  if (!target || (scope !== null && target !== scope)) throw notFound();
}

// column is a server-owned identifier, never a value from body/query/params.
export function applyCinemaScope(query, cinemaScope, column) {
  const scope = checkedScope(cinemaScope);
  if (typeof column !== 'string' || !/^[a-zA-Z_]\w*(?:\.[a-zA-Z_]\w*)?$/.test(column)) {
    throw new Error('Cột phạm vi rạp không hợp lệ');
  }
  return scope === null ? query : query.where(column, scope);
}

export function assertResourceOwner(req, resource) {
  if (!resource || typeof resource !== 'object' || Array.isArray(resource)) throw notFound();
  if (req.user !== undefined) {
    const user = authenticatedUserSchema.safeParse(req.user);
    if (
      !user.success ||
      user.data.role !== 'customer' ||
      !uuid(resource.userId) ||
      uuid(resource.userId) !== uuid(user.data.id)
    )
      throw notFound();
    return resource;
  }
  // Do not turn an unverified Authorization header into guest ownership.
  if (req.get('Authorization') !== undefined || resource.userId != null) throw notFound();
  const guestToken = req.get('X-Guest-Token');
  const hash = resource.guestTokenHash;
  if (
    typeof guestToken !== 'string' ||
    guestToken.trim().length === 0 ||
    typeof hash !== 'string' ||
    !/^[a-fA-F0-9]{64}$/.test(hash)
  )
    throw notFound();
  const expected = Buffer.from(hash, 'hex');
  const actual = Buffer.from(hashOpaqueToken(guestToken), 'hex');
  if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) throw notFound();
  return resource;
}

// Read booking detail only. Do not use this administrative policy for payment/holds.
export function assertBookingReadAccess(req, booking) {
  const user = authenticatedUserSchema.safeParse(req.user);
  if (user.success && user.data.role === 'staff')
    throw new AppError('FORBIDDEN', 403, 'Bạn không có quyền xem chi tiết đặt chỗ');
  if (user.success && ['admin', 'manager'].includes(user.data.role)) {
    const scope = checkedScope(req.cinemaScope);
    if (
      (user.data.role === 'admin' && scope !== null) ||
      (user.data.role === 'manager' && scope !== uuid(user.data.cinemaId))
    ) {
      throw new Error('Phạm vi rạp không khớp danh tính đã xác thực');
    }
    if (!booking || typeof booking !== 'object' || Array.isArray(booking)) throw notFound();
    assertCinemaScope(scope, booking.cinemaId);
    return booking;
  }
  return assertResourceOwner(req, booking);
}
