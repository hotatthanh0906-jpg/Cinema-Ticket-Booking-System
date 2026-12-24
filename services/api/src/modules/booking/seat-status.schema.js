import { z } from 'zod';

export const seatStatusParamsSchema = z.object({
  params: z.object({
    id: z.string().uuid('Mã suất chiếu phải là UUID hợp lệ'),
  }),
});

export const seatItemSchema = z.object({
  id: z.string().uuid(),
  row: z.string(),
  number: z.number().int().positive(),
  colSpan: z.number().int().min(1).max(2),
  type: z.enum(['standard', 'vip', 'couple']),
  status: z.enum(['available', 'held', 'heldByMe', 'sold']),
  price: z.number().int().nonnegative(),
});

export const seatStatusResponseSchema = z.object({
  data: z.object({
    showtimeId: z.string().uuid(),
    roomName: z.string(),
    rows: z.array(z.string()),
    seats: z.array(seatItemSchema),
  }),
  serverTime: z.string().datetime(),
});

export const seatStatusErrorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.array(
      z.object({
        field: z.string(),
        message: z.string(),
      }),
    ),
    requestId: z.string(),
  }),
});
