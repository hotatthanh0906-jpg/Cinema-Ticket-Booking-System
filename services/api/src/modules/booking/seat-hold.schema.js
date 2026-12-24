import { z } from 'zod';
import { MAX_SEATS_PER_BOOKING } from '@cinema/shared/seat-rules';

export const createHoldRequestSchema = z.object({
  params: z.object({
    showtimeId: z.string().uuid('Mã suất chiếu phải là UUID hợp lệ.'),
  }),
  body: z.object({
    seatIds: z
      .array(z.string().uuid('Mã ghế phải là UUID hợp lệ.'))
      .min(1, 'Vui lòng chọn ít nhất 1 ghế.')
      .max(MAX_SEATS_PER_BOOKING, `Chỉ được chọn tối đa ${MAX_SEATS_PER_BOOKING} ghế mỗi lần.`),
  }),
});

export const releaseHoldParamsSchema = z.object({
  params: z.object({
    holdId: z.string().uuid('Mã giữ ghế phải là UUID hợp lệ.'),
  }),
});

export const createHoldResponseSchema = z.object({
  data: z.object({
    holdId: z.string().uuid(),
    seatIds: z.array(z.string().uuid()),
    seatAmount: z.number().int().nonnegative(),
    expiresAt: z.string().datetime(),
    guestToken: z.string().optional(),
  }),
});

export const holdErrorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.array(
      z.object({
        field: z.string(),
        message: z.string(),
        seatId: z.string().optional(),
      }),
    ),
    requestId: z.string().optional(),
  }),
});
