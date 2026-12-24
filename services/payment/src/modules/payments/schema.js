import { z } from 'zod';

const uuidSchema = z.string().uuid('ID phải là UUID hợp lệ');

export const createPaymentSchema = z.object({
  body: z.object({
    bookingId: z.string().uuid('bookingId phải là UUID hợp lệ'),
    amount: z
      .number({ message: 'Số tiền phải là số nguyên VND' })
      .int('Số tiền phải là số nguyên VND')
      .positive('Số tiền phải lớn hơn 0'),
    currency: z.literal('VND', { message: 'Chỉ hỗ trợ đơn vị tiền tệ VND' }).default('VND'),
  }),
  query: z.object({}).passthrough(),
  params: z.object({}),
});

export const getPaymentSchema = z.object({
  body: z.undefined().optional(),
  query: z.object({}).passthrough(),
  params: z.object({
    id: uuidSchema,
  }),
});

export const simulatePaymentSchema = z.object({
  body: z.object({
    outcome: z.enum(['success', 'failed'], {
      message: 'outcome phải là success hoặc failed',
    }),
    failureReason: z.string().trim().min(1).max(255).optional(),
  }),
  query: z.object({}).passthrough(),
  params: z.object({
    id: uuidSchema,
  }),
});

export const refundPaymentSchema = z.object({
  body: z.object({
    amount: z
      .number({ message: 'Số tiền hoàn phải là số nguyên VND' })
      .int('Số tiền hoàn phải là số nguyên VND')
      .positive('Số tiền hoàn phải lớn hơn 0'),
  }),
  query: z.object({}).passthrough(),
  params: z.object({
    id: uuidSchema,
  }),
});
