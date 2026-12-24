import { z } from 'zod';
import { seatTypeSchema } from './schema.js';

export const showtimeFormatSchema = z.enum(['2D', '3D', 'IMAX'], {
  error: 'Định dạng chiếu không hợp lệ.',
});

export const dayTypeSchema = z.enum(['weekday', 'weekend'], {
  error: 'Loại ngày không hợp lệ.',
});

const priceRuleIdSchema = z.uuid({ error: 'Mã quy tắc giá phải là UUID hợp lệ.' }).toLowerCase();
const cinemaIdSchema = z.uuid({ error: 'Mã cụm rạp phải là UUID hợp lệ.' }).toLowerCase();

const priceRuleFields = {
  cinemaId: cinemaIdSchema.nullable(),
  format: showtimeFormatSchema,
  seatType: seatTypeSchema,
  dayType: dayTypeSchema,
  price: z
    .int32({ error: 'Giá vé phải là số nguyên.' })
    .positive('Giá vé phải lớn hơn 0.')
    .meta({ type: 'integer', minimum: 1, maximum: 2_147_483_647 }),
};

export const createPriceRuleSchema = z.strictObject(
  {
    ...priceRuleFields,
    cinemaId: cinemaIdSchema.nullable().default(null),
  },
  { error: 'Dữ liệu quy tắc giá không hợp lệ.' },
);

// Explicit null switches a rule back to default scope. Omitted fields stay unchanged.
export const updatePriceRuleSchema = z
  .strictObject(priceRuleFields, { error: 'Dữ liệu quy tắc giá không hợp lệ.' })
  .partial()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'Cần cung cấp ít nhất một trường để cập nhật quy tắc giá.',
  })
  .meta({ minProperties: 1 });

export const priceRuleSchema = z.strictObject(
  {
    id: priceRuleIdSchema,
    ...priceRuleFields,
  },
  { error: 'Dữ liệu quy tắc giá không hợp lệ.' },
);
