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

export const createPaymentSchema = z.object({
  params: z.object({
    id: z.uuid({ error: 'Mã đặt chỗ không hợp lệ' }),
  }),
});

export const simulatePaymentBodySchema = z.object({
  outcome: z.enum(['success', 'failed'], {
    error: 'outcome phải là success hoặc failed',
  }),
});

export const simulatePaymentSchema = z.object({
  params: z.object({
    id: z.uuid({ error: 'Mã đặt chỗ không hợp lệ' }),
    paymentId: z.uuid({ error: 'Mã giao dịch thanh toán không hợp lệ' }),
  }),
  body: simulatePaymentBodySchema,
});

export const bookingErrorResponseSchema = z.object({
  error: z.object({
    code: z.string(),
    message: z.string(),
    details: z.array(
      z.object({
        field: z.string().optional(),
        message: z.string(),
      }),
    ),
    requestId: z.string().optional(),
  }),
});

export const bookingResponseSchema = z.object({
  data: z.object({
    id: z.uuid(),
    code: z.string(),
    status: z.enum(['pending_payment', 'confirmed', 'cancelled', 'expired']),
    expiresAt: z.string(),
    showtime: z.object({
      id: z.uuid(),
      movieTitle: z.string(),
      cinemaName: z.string(),
      roomName: z.string(),
      startsAt: z.string(),
      format: z.string(),
    }),
    seats: z.array(
      z.object({
        label: z.string(),
        type: z.string(),
        price: z.number().int().nonnegative(),
      }),
    ),
    combos: z.array(
      z.object({
        name: z.string(),
        quantity: z.number().int().positive(),
        unitPrice: z.number().int().nonnegative(),
      }),
    ),
    seatAmount: z.number().int().nonnegative(),
    comboAmount: z.number().int().nonnegative(),
    totalAmount: z.number().int().nonnegative(),
    tickets: z.array(
      z.object({
        ticketCode: z.string(),
        seatLabel: z.string(),
        status: z.string(),
      }),
    ),
  }),
});

export const paymentResponseSchema = z.object({
  data: z.object({
    paymentId: z.uuid(),
    status: z.string(),
  }),
});
