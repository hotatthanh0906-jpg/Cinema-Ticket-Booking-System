import { z } from 'zod';
import { emailSchema } from '@cinema/shared/auth';

export const lookupFormSchema = z.object({
  code: z
    .string({ error: 'Vui lòng nhập mã đặt chỗ' })
    .trim()
    .toUpperCase()
    .min(1, { error: 'Vui lòng nhập mã đặt chỗ' })
    .max(32, { error: 'Mã đặt chỗ không hợp lệ' }),
  email: emailSchema,
});
