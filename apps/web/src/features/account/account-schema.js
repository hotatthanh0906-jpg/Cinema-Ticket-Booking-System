import { z } from 'zod';
import { authUserSchema, registerBodySchema, phoneSchema } from '@cinema/shared/auth';

export const profileSchema = authUserSchema.extend({ phone: z.string().nullable() });
export const updateProfileSchema = z.strictObject({
  fullName: registerBodySchema.shape.fullName,
  phone: phoneSchema,
});
export const bookingHistorySchema = z.object({
  data: z.array(
    z.object({
      id: z.uuid(),
      code: z.string().min(1),
      status: z.enum(['pending_payment', 'confirmed', 'expired', 'cancelled']),
      totalAmount: z.number().int().nonnegative(),
      createdAt: z.iso.datetime({ offset: true }),
    }),
  ),
  meta: z.object({
    page: z.number().int().positive(),
    pageSize: z.number().int().positive().max(100),
    total: z.number().int().nonnegative(),
    totalPages: z.number().int().nonnegative(),
  }),
});
