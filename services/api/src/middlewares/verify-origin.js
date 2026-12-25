import { AppError } from '../utils/app-error.js';

export function createVerifyOrigin(allowedOrigins) {
  const origins = new Set(allowedOrigins);
  return function verifyOrigin(req, _res, next) {
    const origin = req.get('Origin');
    if (!origin || origin === 'null' || !origins.has(origin)) {
      return next(new AppError('ORIGIN_NOT_ALLOWED', 403, 'Nguồn yêu cầu không được phép'));
    }
    return next();
  };
}
