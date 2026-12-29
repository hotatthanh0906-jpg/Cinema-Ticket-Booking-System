import { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import { checkInSchema, showtimeAttendeesSchema } from '@cinema/shared/operations';
import { authorize } from '../../middlewares/authorize.js';
import { scopeToCinema } from '../../middlewares/scope-to-cinema.js';
import { validate } from '../../middlewares/validate.js';
import { AppError } from '../../utils/app-error.js';

export function createCheckInRateLimiter({ windowMs = 60 * 1000, max = 60 } = {}) {
  return rateLimit({
    windowMs,
    max,
    standardHeaders: 'draft-7',
    legacyHeaders: false,
    keyGenerator: (req) => (req.user?.id ? `staff:${req.user.id}` : ipKeyGenerator(req.ip || '')),
    handler: (_req, _res, next) => {
      next(new AppError('RATE_LIMITED', 429, 'Quá nhiều yêu cầu soát vé, vui lòng thử lại sau'));
    },
  });
}

export function createOperationsRoutes({
  authenticate,
  checkInController,
  checkInRateLimiter = createCheckInRateLimiter(),
}) {
  const router = Router();
  const guard = [authenticate, authorize('staff', 'manager', 'admin'), scopeToCinema];

  router.post(
    '/check-ins',
    ...guard,
    checkInRateLimiter,
    validate(checkInSchema),
    checkInController.checkIn,
  );
  router.get(
    '/showtimes/:id/attendees',
    ...guard,
    validate(showtimeAttendeesSchema),
    checkInController.listAttendees,
  );

  return router;
}
