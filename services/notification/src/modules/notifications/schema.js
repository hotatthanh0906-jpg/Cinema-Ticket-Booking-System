import { z } from 'zod';

const emailSchema = z.string().trim().email('Email không đúng định dạng');
const nonEmptyText = (label) => z.string().trim().min(1, `${label} là bắt buộc`).max(200);

export const emailVerificationSchema = z.object({
  body: z.object({
    to: emailSchema,
    fullName: nonEmptyText('Họ tên'),
    verifyUrl: z.string().url('verifyUrl phải là URL hợp lệ'),
  }),
  query: z.object({}).passthrough(),
  params: z.object({}),
});

export const passwordResetSchema = z.object({
  body: z.object({
    to: emailSchema,
    fullName: nonEmptyText('Họ tên'),
    resetUrl: z.string().url('resetUrl phải là URL hợp lệ'),
  }),
  query: z.object({}).passthrough(),
  params: z.object({}),
});

export const bookingConfirmationSchema = z.object({
  body: z.object({
    to: emailSchema,
    booking: z.object({
      code: nonEmptyText('Mã đặt chỗ'),
      movieTitle: nonEmptyText('Tên phim'),
      cinemaName: nonEmptyText('Tên rạp'),
      roomName: nonEmptyText('Tên phòng'),
      startsAt: z.string().datetime({ offset: true, message: 'startsAt phải là ISO 8601' }),
      totalAmount: z.number().int().nonnegative('totalAmount phải là số nguyên VND không âm'),
    }),
    tickets: z
      .array(
        z.object({
          ticketCode: nonEmptyText('Mã vé'),
          seatLabel: nonEmptyText('Nhãn ghế'),
        }),
      )
      .min(1, 'Phải có ít nhất một vé'),
  }),
  query: z.object({}).passthrough(),
  params: z.object({}),
});

export const bookingCancellationSchema = z.object({
  body: z.object({
    to: emailSchema,
    booking: z.object({
      code: nonEmptyText('Mã đặt chỗ'),
      refundAmount: z.number().int().nonnegative('refundAmount phải là số nguyên VND không âm'),
    }),
  }),
  query: z.object({}).passthrough(),
  params: z.object({}),
});
