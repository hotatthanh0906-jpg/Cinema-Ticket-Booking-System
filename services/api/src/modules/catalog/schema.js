import { z } from 'zod';
import { genreIdSchema } from '../../../../../packages/shared/src/catalog/genre.schema.js';
import { movieStatusSchema } from '../../../../../packages/shared/src/catalog/movie.schema.js';
import {
  showtimeFormatSchema,
  showtimeStatusSchema,
} from '../../../../../packages/shared/src/catalog/showtime.schema.js';
import { normalizeSearch } from './normalize-search.js';

export {
  createGenreSchema,
  updateGenreSchema,
  genreSchema,
} from '../../../../../packages/shared/src/catalog/genre.schema.js';
export {
  createMovieSchema,
  updateMovieSchema,
  movieSchema,
} from '../../../../../packages/shared/src/catalog/movie.schema.js';
export {
  createPriceRuleSchema,
  updatePriceRuleSchema,
  priceRuleSchema,
} from '../../../../../packages/shared/src/catalog/price-rule.schema.js';
export {
  createComboSchema,
  updateComboSchema,
  comboSchema,
} from '../../../../../packages/shared/src/catalog/combo.schema.js';
export {
  createShowtimeSchema,
  updateShowtimeSchema,
  showtimeStatusPatchSchema,
  showtimeSchema,
  showtimeDetailSchema,
  showtimeFormatSchema,
  languageModeSchema,
  showtimeStatusSchema,
} from '../../../../../packages/shared/src/catalog/showtime.schema.js';

export {
  createCinemaSchema,
  updateCinemaSchema,
  createRoomSchema,
  updateRoomSchema,
  seatSchema,
  replaceSeatsSchema,
} from '../../../../../packages/shared/src/catalog/schema.js';

const uuid = z.uuid({ error: 'Mã định danh phải là UUID hợp lệ.' });
export const idParamsSchema = z.strictObject({ id: uuid }, { error: 'Tham số không hợp lệ.' });
export const cinemaIdParamsSchema = z.strictObject(
  { cinemaId: uuid },
  { error: 'Tham số không hợp lệ.' },
);

// Local adapter until the shared pagination schema from slice 1 is available.
const pageError = 'Tham số phân trang phải là số nguyên dương.';
const pageValue = z.string({ error: pageError }).regex(/^[1-9]\d*$/, pageError);
const positiveInteger = z.coerce.number({ error: pageError }).int(pageError).positive(pageError);
const pagination = {
  page: pageValue
    .pipe(positiveInteger)
    .default(1)
    .meta({ type: 'integer', minimum: 1, default: 1 }),
  pageSize: pageValue
    .pipe(positiveInteger.max(100, 'Mỗi trang tối đa 100 mục.'))
    .default(20)
    .meta({ type: 'integer', minimum: 1, maximum: 100, default: 20 }),
};

function listQuery(columns) {
  const sorts = columns.flatMap((column) => [`${column}:asc`, `${column}:desc`]);
  return z.strictObject(
    {
      ...pagination,
      sort: z.enum(sorts, { error: 'Cột hoặc chiều sắp xếp không hợp lệ.' }).optional(),
    },
    { error: 'Tham số truy vấn không hợp lệ.' },
  );
}

export const cinemaListQuerySchema = listQuery(['name', 'city']);
export const roomListQuerySchema = listQuery(['name', 'status']);
export const priceRuleListQuerySchema = listQuery(['price', 'format', 'seatType', 'dayType']);
export const comboListQuerySchema = listQuery(['name', 'price']);

export const genreListQuerySchema = z.strictObject(pagination, {
  error: 'Tham số truy vấn không hợp lệ.',
});

const noNul = (value) => !value.includes('\0');
const nulError = 'Từ khóa không được chứa ký tự NUL.';

export const movieListQuerySchema = z.strictObject(
  {
    ...pagination,
    q: z
      .string({ error: 'Từ khóa phải là chuỗi.' })
      .trim()
      .refine(noNul, nulError)
      .refine(
        (value) => Array.from(normalizeSearch(value)).length >= 1,
        'Từ khóa không được để trống.',
      )
      .meta({ minLength: 1 })
      .optional(),
    genreId: genreIdSchema.optional(),
    status: movieStatusSchema.optional(),
    sort: z
      .enum(['releaseDate:asc', 'releaseDate:desc', 'title:asc', 'title:desc'], {
        error: 'Chỉ sắp xếp theo ngày khởi chiếu hoặc tên phim với chiều asc hoặc desc.',
      })
      .optional(),
  },
  { error: 'Tham số truy vấn không hợp lệ.' },
);

export const suggestionQuerySchema = z.strictObject(
  {
    q: z
      .string({ error: 'Từ khóa tìm kiếm là bắt buộc.' })
      .trim()
      .refine(noNul, nulError)
      .refine(
        (value) => Array.from(normalizeSearch(value)).length >= 2,
        'Từ khóa tìm kiếm phải có ít nhất 2 ký tự.',
      )
      .meta({ minLength: 2 }),
  },
  { error: 'Tham số truy vấn không hợp lệ.' },
);

const showtimeDateSchema = z.iso
  .date({ error: 'Ngày chiếu phải có dạng YYYY-MM-DD và là ngày hợp lệ.' })
  .refine((value) => !value.startsWith('0000-'), 'Năm chiếu phải lớn hơn 0.');

const timeError = 'Giờ phải có dạng HH:mm (từ 00:00 đến 23:59).';
const showtimeTimeSchema = z
  .string({ error: timeError })
  .regex(/^(?:[01]\d|2[0-3]):[0-5]\d$/, timeError);

export const showtimeListQuerySchema = z
  .strictObject(
    {
      ...pagination,
      movieId: z.uuid({ error: 'Mã phim phải là UUID hợp lệ.' }).toLowerCase().optional(),
      cinemaId: z.uuid({ error: 'Mã cụm rạp phải là UUID hợp lệ.' }).toLowerCase().optional(),
      date: showtimeDateSchema.optional(),
      format: showtimeFormatSchema.optional(),
      timeFrom: showtimeTimeSchema.optional(),
      timeTo: showtimeTimeSchema.optional(),
      status: showtimeStatusSchema.optional(),
      sort: z
        .enum(['startsAt:asc', 'startsAt:desc'], {
          error: 'Chỉ sắp xếp theo thời gian bắt đầu với chiều asc hoặc desc.',
        })
        .optional(),
    },
    { error: 'Tham số truy vấn không hợp lệ.' },
  )
  .superRefine((data, context) => {
    if (data.timeFrom !== undefined && data.timeTo !== undefined && data.timeFrom > data.timeTo) {
      context.addIssue({
        code: 'custom',
        path: ['timeTo'],
        message: 'Giờ kết thúc phải lớn hơn hoặc bằng giờ bắt đầu.',
      });
    }
  });
