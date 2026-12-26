import { z } from 'zod';
import { authUserSchema, phoneSchema, registerBodySchema } from '@cinema/shared/auth';

export const updateMeBodySchema = z
  .strictObject({
    fullName: registerBodySchema.shape.fullName.optional(),
    phone: phoneSchema,
  })
  .refine((input) => Object.keys(input).length > 0, {
    message: 'Vui lòng cung cấp thông tin cần đổi',
  });

export const profileResponseSchema = z.strictObject({
  data: authUserSchema.extend({ phone: z.string().nullable() }),
});

export const readMeSchema = z.object({ query: z.strictObject({}), params: z.strictObject({}) });
export const updateMeSchema = readMeSchema.extend({ body: updateMeBodySchema });
