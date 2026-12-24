import { z } from 'zod';
import { genreIdSchema, genreSchema } from './genre.schema.js';

export const movieStatusSchema = z.enum(['coming_soon', 'now_showing', 'ended'], {
  error: 'Trạng thái phim không hợp lệ.',
});
export const ageRatingSchema = z.enum(['P', 'K', 'T13', 'T16', 'T18'], {
  error: 'Phân loại độ tuổi không hợp lệ.',
});

const genreIds = z
  .array(genreIdSchema, { error: 'Cần cung cấp danh sách mã thể loại.' })
  .min(1, 'Phim phải có ít nhất một thể loại.')
  .superRefine((ids, context) => {
    // UUIDs are already lowercased to match PostgreSQL equality.
    const seen = new Set();
    for (const [index, id] of ids.entries()) {
      if (seen.has(id)) {
        context.addIssue({ code: 'custom', path: [index], message: 'Mã thể loại bị trùng.' });
      }
      seen.add(id);
    }
  })
  .meta({ uniqueItems: true });

function text(label) {
  const message = `${label} không được để trống.`;
  return z.string({ error: message }).trim().min(1, message);
}

function isWebUrl(value) {
  return /^https?:\/\/(?!\/)[^\\\s]+$/i.test(value) && URL.canParse(value);
}

// Posters can also be served from a path in the web app. Exclude protocol-relative URLs.
const posterUrl = text('Đường dẫn poster').refine(
  (value) => isWebUrl(value) || /^\/(?!\/)[^\\\s]+$/u.test(value),
  'Poster phải là URL HTTP(S) hoặc đường dẫn bắt đầu bằng một dấu /.',
);
const trailerUrl = text('Đường dẫn trailer').refine(
  isWebUrl,
  'Trailer phải là URL HTTP(S) hợp lệ.',
);
const releaseDate = z.iso
  .date({ error: 'Ngày khởi chiếu phải có dạng YYYY-MM-DD và là ngày hợp lệ.' })
  .refine((value) => !value.startsWith('0000-'), 'Năm khởi chiếu phải lớn hơn 0.');

export const createMovieSchema = z.strictObject(
  {
    title: text('Tên phim'),
    durationMinutes: z
      .int32({ error: 'Thời lượng phải là số nguyên.' })
      .positive('Thời lượng phim phải lớn hơn 0 phút.')
      .meta({ type: 'integer', minimum: 1, maximum: 2_147_483_647 }),
    ageRating: ageRatingSchema,
    status: movieStatusSchema,
    genreIds,
    originalTitle: text('Tên gốc').nullish(),
    synopsis: text('Nội dung phim').nullish(),
    releaseDate: releaseDate.nullish(),
    posterUrl: posterUrl.nullish(),
    trailerUrl: trailerUrl.nullish(),
  },
  { error: 'Dữ liệu phim không hợp lệ.' },
);

// An explicit null clears an optional field. Omitted fields, including genreIds, stay unchanged.
export const updateMovieSchema = createMovieSchema
  .partial()
  .refine((data) => Object.values(data).some((value) => value !== undefined), {
    message: 'Cần cung cấp ít nhất một trường để cập nhật phim.',
  })
  .meta({ minProperties: 1 });

// Both list items and detail responses expose genres instead of the write-only genreIds.
export const movieSchema = createMovieSchema.omit({ genreIds: true }).extend({
  id: z.uuid({ error: 'Mã phim phải là UUID hợp lệ.' }),
  genres: z
    .array(genreSchema, { error: 'Danh sách thể loại không hợp lệ.' })
    .min(1, 'Phim phải có ít nhất một thể loại.'),
});
