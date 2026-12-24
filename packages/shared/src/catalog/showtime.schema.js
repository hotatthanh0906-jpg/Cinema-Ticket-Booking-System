import { z } from 'zod';

const ISO_DATETIME_WITH_OFFSET_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d{1,9})?(?:Z|[+-](?:0\d|1[0-5]):[0-5]\d)$/;

function uuidSchema(label) {
  return z.uuid({ error: `${label} phải là UUID hợp lệ.` }).toLowerCase();
}

const isoDateTimeError =
  'Thời gian phải đúng chuẩn ISO 8601 có giây và múi giờ hợp lệ (Z hoặc ±HH:MM).';

// Offsets can push the UTC instant outside years 1..9999 even when the local year is valid.
function hasSupportedUtcYear(value) {
  const year = new Date(value).getUTCFullYear();
  return year >= 1 && year <= 9999;
}

export const isoDateTimeSchema = z.iso
  .datetime({ offset: true, error: isoDateTimeError })
  .refine(
    (value) =>
      !value.startsWith('0000-') &&
      ISO_DATETIME_WITH_OFFSET_RE.test(value) &&
      Number.isFinite(Date.parse(value)) &&
      hasSupportedUtcYear(value),
    isoDateTimeError,
  );

export const showtimeFormatSchema = z.enum(['2D', '3D', 'IMAX'], {
  error: 'Định dạng suất chiếu không hợp lệ.',
});

export const languageModeSchema = z.enum(['subtitled', 'dubbed'], {
  error: 'Chế độ ngôn ngữ không hợp lệ.',
});

export const showtimeStatusSchema = z.enum(
  ['draft', 'on_sale', 'started', 'completed', 'cancelled'],
  { error: 'Trạng thái suất chiếu không hợp lệ.' },
);

export const createShowtimeSchema = z.strictObject(
  {
    movieId: uuidSchema('Mã phim'),
    roomId: uuidSchema('Mã phòng chiếu'),
    startsAt: isoDateTimeSchema,
    format: showtimeFormatSchema,
    languageMode: languageModeSchema,
  },
  { error: 'Dữ liệu suất chiếu không hợp lệ.' },
);

export const updateShowtimeSchema = createShowtimeSchema
  .partial()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'Cần cung cấp ít nhất một trường để cập nhật suất chiếu.',
  })
  .meta({ minProperties: 1 });

export const showtimeStatusPatchSchema = z.strictObject(
  {
    status: z.enum(['on_sale', 'cancelled'], {
      error: 'Trạng thái chuyển đổi chỉ chấp nhận on_sale hoặc cancelled.',
    }),
  },
  { error: 'Dữ liệu cập nhật trạng thái suất chiếu không hợp lệ.' },
);

export const showtimeSchema = z.strictObject({
  id: uuidSchema('Mã suất chiếu'),
  movieId: uuidSchema('Mã phim'),
  roomId: uuidSchema('Mã phòng chiếu'),
  cinemaId: uuidSchema('Mã cụm rạp'),
  startsAt: isoDateTimeSchema,
  endsAt: isoDateTimeSchema,
  format: showtimeFormatSchema,
  languageMode: languageModeSchema,
  status: showtimeStatusSchema,
});

export const showtimeDetailSchema = showtimeSchema.extend({
  movie: z.strictObject({
    id: uuidSchema('Mã phim'),
    title: z.string(),
  }),
  cinema: z.strictObject({
    id: uuidSchema('Mã cụm rạp'),
    name: z.string(),
  }),
  room: z.strictObject({
    id: uuidSchema('Mã phòng chiếu'),
    name: z.string(),
  }),
  minPrice: z
    .int32()
    .positive()
    .meta({ type: 'integer', minimum: 1, maximum: 2_147_483_647 })
    .nullable(),
});
