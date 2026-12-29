import { z } from 'zod';

export const checkInBodySchema = z.object({
  ticketCode: z
    .string({ message: 'Mã vé là bắt buộc' })
    .trim()
    .min(1, 'Mã vé không được để trống')
    .max(64, 'Mã vé không hợp lệ'),
});

export const checkInSchema = z.object({
  body: checkInBodySchema,
  query: z.object({}).passthrough(),
  params: z.object({}),
});

export const showtimeAttendeesParamsSchema = z.object({
  id: z.string().uuid('Mã suất chiếu phải là UUID hợp lệ'),
});

export const showtimeAttendeesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['valid', 'checked_in']).optional(),
});

export const showtimeAttendeesSchema = z.object({
  body: z.undefined().optional(),
  query: showtimeAttendeesQuerySchema,
  params: showtimeAttendeesParamsSchema,
});
