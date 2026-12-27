import { Router } from 'express';
import { validate } from '../../middlewares/validate.js';
import { hashOpaqueToken } from '../../utils/opaque-token.js';
import { seatStatusParamsSchema } from './seat-status.schema.js';

const MAX_GUEST_TOKEN_LENGTH = 256;

/**
 * Xác định danh tính người gọi để phân biệt ghế `heldByMe` với `held`.
 * Ưu tiên `req.user.id` nếu đã qua middleware `authenticate`, sau đó mới xét `X-Guest-Token`.
 * Không ném lỗi khi header sai kiểu hoặc vượt độ dài cho phép.
 */
export function defaultResolveActor(req) {
  if (typeof req?.user?.id === 'string' && req.user.id.length > 0) {
    return { type: 'user', userId: req.user.id };
  }

  const rawGuestToken =
    typeof req?.get === 'function' ? req.get('X-Guest-Token') : req?.headers?.['x-guest-token'];
  if (typeof rawGuestToken !== 'string') {
    return null;
  }

  const trimmed = rawGuestToken.trim();
  if (trimmed.length === 0 || trimmed.length > MAX_GUEST_TOKEN_LENGTH) {
    return null;
  }

  return {
    type: 'guest',
    guestTokenHash: hashOpaqueToken(trimmed),
  };
}

const passthroughMiddleware = (_req, _res, next) => next();

/**
 * Tạo router cho endpoint `GET /showtimes/:id/seats` (tiền tố `/api/v1` do app gắn).
 */
export function createSeatStatusRouter({
  seatStatusService,
  resolveActor = defaultResolveActor,
  optionalAuthenticate = passthroughMiddleware,
}) {
  const router = Router();

  router.get(
    '/showtimes/:id/seats',
    optionalAuthenticate,
    validate(seatStatusParamsSchema),
    async (req, res) => {
      const { id } = res.locals.validated.params;
      const actor = resolveActor(req);
      const result = await seatStatusService.getSeatStatus({ showtimeId: id, actor });

      res.set('Cache-Control', 'no-store');
      res.status(200).json(result);
    },
  );

  return router;
}
