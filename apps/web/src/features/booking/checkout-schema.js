import { z } from 'zod';
import { emailSchema, phoneSchema } from '@cinema/shared/auth';

const requiredPhoneSchema = phoneSchema.refine(
  (value) => typeof value === 'string' && value.length > 0,
  { error: 'Vui lòng nhập số điện thoại' },
);

export const checkoutContactSchema = z.object({
  fullName: z
    .string({ error: 'Vui lòng nhập họ tên' })
    .trim()
    .min(1, { error: 'Họ tên không được để trống' })
    .max(120, { error: 'Họ tên không được vượt quá 120 ký tự' }),
  email: emailSchema,
  phone: requiredPhoneSchema,
});
