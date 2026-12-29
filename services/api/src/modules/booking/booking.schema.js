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

export const bookingStatusSchema = z.enum(['pending_payment', 'confirmed', 'cancelled', 'expired']);

export const bookingCodeSchema = z
  .string({ error: 'Vui lòng nhập mã đặt chỗ' })
  .trim()
  .toUpperCase()
  .min(1, { error: 'Mã đặt chỗ không được để trống' })
  .max(32, { error: 'Mã đặt chỗ không hợp lệ' });

export const guestLookupBodySchema = z.object(
  {
    code: bookingCodeSchema,
    email: emailSchema,
  },
  { error: 'Dữ liệu tra cứu không hợp lệ' },
);

export const guestLookupSchema = z.object({
  body: guestLookupBodySchema,
});

export const guestCancelSchema = z.object({
  body: guestLookupBodySchema,
});

export const cancelBookingParamsSchema = z.object({
  params: z.object({
    id: z.uuid({ error: 'Mã đặt chỗ không hợp lệ' }),
  }),
});

export const staffCancelBookingBodySchema = z.object({
  expectedStatus: z
    .enum(['pending_payment', 'confirmed'], {
      error: 'expectedStatus phải là pending_payment hoặc confirmed',
    })
    .optional(),
});

export const staffCancelBookingSchema = z.object({
  params: cancelBookingParamsSchema.shape.params,
  body: staffCancelBookingBodySchema.optional(),
});

const paginationPageSchema = z.coerce
  .number({ error: 'page phải là số nguyên dương' })
  .int({ error: 'page phải là số nguyên dương' })
  .min(1, { error: 'page phải lớn hơn hoặc bằng 1' })
  .default(1);

const paginationPageSizeSchema = z.coerce
  .number({ error: 'pageSize phải là số nguyên từ 1 đến 100' })
  .int({ error: 'pageSize phải là số nguyên từ 1 đến 100' })
  .min(1, { error: 'pageSize phải lớn hơn hoặc bằng 1' })
  .max(100, { error: 'pageSize tối đa 100' })
  .default(20);

export const listMyBookingsQuerySchema = z.object({
  query: z.object({
    page: paginationPageSchema,
    pageSize: paginationPageSizeSchema,
    sort: z.enum(['createdAt:desc', 'createdAt:asc']).default('createdAt:desc'),
  }),
});

export const listAdminBookingsQuerySchema = z.object({
  query: z.object({
    cinemaId: z.uuid({ error: 'cinemaId không hợp lệ' }).optional(),
    showtimeId: z.uuid({ error: 'showtimeId không hợp lệ' }).optional(),
    status: bookingStatusSchema.optional(),
    code: bookingCodeSchema.optional(),
    from: z.iso.datetime({ offset: true, error: 'from phải là ISO 8601 có múi giờ' }).optional(),
    to: z.iso.datetime({ offset: true, error: 'to phải là ISO 8601 có múi giờ' }).optional(),
    page: paginationPageSchema,
    pageSize: paginationPageSizeSchema,
    sort: z
      .enum(['createdAt:desc', 'createdAt:asc', 'totalAmount:desc', 'totalAmount:asc'])
      .default('createdAt:desc'),
  }),
});

export const paginationMetaSchema = z.object({
  page: z.number().int().positive(),
  pageSize: z.number().int().positive().max(100),
  total: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
});

export const cancelBookingResponseSchema = z.strictObject({
  data: bookingResponseSchema.shape.data
    .extend({
      refundAmount: z.number().int().nonnegative(),
      cancelledAt: z.iso.datetime({ offset: true }).nullable(),
    })
    .strict(),
});

export const guestBookingLookupResponseSchema = z.object({
  data: bookingResponseSchema.shape.data.extend({
    contactEmail: z.string(),
    contactPhone: z.string(),
    refundAmount: z.number().int().nonnegative(),
    cancelledAt: z.iso.datetime({ offset: true }).nullable(),
  }),
});

export const myBookingsListResponseSchema = z.object({
  data: z.array(
    z.object({
      id: z.uuid(),
      code: z.string().min(1),
      status: bookingStatusSchema,
      totalAmount: z.number().int().nonnegative(),
      createdAt: z.iso.datetime({ offset: true }),
    }),
  ),
  meta: paginationMetaSchema,
});

export const adminBookingsListResponseSchema = z.object({
  data: z.array(
    z.object({
      id: z.uuid(),
      code: z.string().min(1),
      status: bookingStatusSchema,
      totalAmount: z.number().int().nonnegative(),
      refundAmount: z.number().int().nonnegative(),
      contactName: z.string(),
      contactEmail: z.string(),
      contactPhone: z.string(),
      showtimeId: z.uuid(),
      cinemaId: z.uuid(),
      createdAt: z.iso.datetime({ offset: true }),
      cancelledAt: z.iso.datetime({ offset: true }).nullable(),
    }),
  ),
  meta: paginationMetaSchema,
});
