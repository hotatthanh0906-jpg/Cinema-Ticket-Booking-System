import { z } from 'zod';
import { resetPasswordBodySchema, changePasswordBodySchema } from '@cinema/shared/auth';

const confirmPassword = z.string().min(1, 'Vui lòng nhập lại mật khẩu');
const confirm = (schema) =>
  schema
    .extend({ confirmPassword })
    .refine((input) => input.newPassword === input.confirmPassword, {
      path: ['confirmPassword'],
      message: 'Mật khẩu nhập lại không khớp',
    });
export const resetPasswordFormSchema = confirm(resetPasswordBodySchema);
export const changePasswordFormSchema = confirm(changePasswordBodySchema);
