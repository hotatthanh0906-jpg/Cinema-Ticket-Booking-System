import { z } from 'zod';
import { validateSeatLayout } from './seat-layout.js';

function requiredText(label) {
  const message = `${label} không được để trống.`;
  return z.string({ error: message }).trim().min(1, message);
}

function patchSchema(schema) {
  return schema
    .partial()
    .refine((data) => Object.values(data).some((value) => value !== undefined), {
      message: 'Cần cung cấp ít nhất một trường để cập nhật.',
    });
}

export const createCinemaSchema = z.strictObject(
  {
    name: requiredText('Tên cụm rạp'),
    address: requiredText('Địa chỉ'),
    city: requiredText('Thành phố'),
    phone: requiredText('Số điện thoại').optional(),
  },
  { error: 'Dữ liệu cụm rạp không hợp lệ.' },
);

export const updateCinemaSchema = patchSchema(createCinemaSchema);

export const createRoomSchema = z.strictObject(
  {
    name: requiredText('Tên phòng'),
    // Omit status on create to use the database default. PATCH must not reactivate a room.
    status: z.enum(['active', 'inactive'], { error: 'Trạng thái phòng không hợp lệ.' }).optional(),
  },
  { error: 'Dữ liệu phòng không hợp lệ.' },
);

export const updateRoomSchema = patchSchema(createRoomSchema);

export const seatTypeSchema = z.enum(['standard', 'vip', 'couple'], {
  error: 'Loại ghế không hợp lệ.',
});

const spanError = 'Ghế phải chiếm 1 hoặc 2 ô.';
export const seatSchema = z.strictObject(
  {
    row: requiredText('Hàng ghế').toUpperCase(),
    number: z
      .int32({ error: 'Số ghế phải là số nguyên.' })
      .positive('Số ghế phải lớn hơn 0.')
      .meta({ type: 'integer', minimum: 1, maximum: 2_147_483_647 }),
    type: seatTypeSchema,
    colSpan: z.int({ error: spanError }).min(1, spanError).max(2, spanError),
  },
  { error: 'Dữ liệu ghế không hợp lệ.' },
);

export const replaceSeatsSchema = z.strictObject(
  {
    seats: z
      .array(seatSchema, { error: 'Cần cung cấp danh sách ghế.' })
      .min(1, 'Sơ đồ phải có ít nhất một ghế.')
      .superRefine((seats, context) => {
        for (const issue of validateSeatLayout(seats)) {
          context.addIssue({ code: 'custom', ...issue });
        }
      }),
  },
  { error: 'Dữ liệu sơ đồ ghế không hợp lệ.' },
);
