import { z } from 'zod';
import { emailSchema, phoneSchema } from '@cinema/shared/auth';

const requiredPhoneSchema = phoneSchema.refine(
  (value) => typeof value === 'string' && value.length > 0,
  { error: 'Vui lòng nhập số điện thoại' },
);

export const bookingContactSchema = z.object(
  {
    fullName: z
      .string({ error: 'Vui lòng nhập họ tên' })
      .trim()
      .min(1, { error: 'Họ tên không được để trống' })
      .max(120, { error: 'Họ tên không được vượt quá 120 ký tự' }),
    email: emailSchema,
    phone: requiredPhoneSchema,
  },
  { error: 'Thông tin liên hệ không hợp lệ' },
);

export const bookingComboItemSchema = z.object(
  {
    comboId: z.uuid({ error: 'Mã combo không hợp lệ' }),
    quantity: z
      .number({ error: 'Số lượng combo phải là số nguyên' })
      .int({ error: 'Số lượng combo phải là số nguyên' })
      .min(1, { error: 'Số lượng combo phải lớn hơn hoặc bằng 1' })
      .max(20, { error: 'Số lượng mỗi combo tối đa 20' }),
  },
  { error: 'Thông tin combo không hợp lệ' },
);

export const createBookingBodySchema = z
  .object(
    {
      holdId: z.uuid({ error: 'Mã giữ ghế không hợp lệ' }),
      contact: bookingContactSchema,
      combos: z.array(bookingComboItemSchema).max(20).default([]),
    },
    { error: 'Dữ liệu đặt chỗ không hợp lệ' },
  )
  .superRefine((data, ctx) => {
    const seen = new Set();
    for (let i = 0; i < data.combos.length; i += 1) {
      const id = data.combos[i].comboId;
      if (seen.has(id)) {
        ctx.addIssue({
          code: 'custom',
          path: ['combos', i, 'comboId'],
          message: 'Danh sách combo không được trùng lặp',
        });
      }
      seen.add(id);
    }
  });

export const createBookingSchema = z.object({
  body: createBookingBodySchema,
});

export const getBookingSchema = z.object({
  params: z.object({
    id: z.uuid({ error: 'Mã đặt chỗ không hợp lệ' }),
  }),
});
