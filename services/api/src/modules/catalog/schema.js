import { z } from 'zod';
import { genreIdSchema } from '../../../../../packages/shared/src/catalog/genre.schema.js';
import { movieStatusSchema } from '../../../../../packages/shared/src/catalog/movie.schema.js';
import { showtimeStatusSchema } from '../../../../../packages/shared/src/catalog/showtime.schema.js';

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

export const movieListQuerySchema = z.strictObject(
  {
    ...pagination,
    q: z
      .string({ error: 'Từ khóa phải là chuỗi.' })
      .trim()
      .min(1, 'Từ khóa không được để trống.')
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

export const showtimeListQuerySchema = z.strictObject(
  {
    ...pagination,
    status: showtimeStatusSchema.optional(),
    sort: z
      .enum(['startsAt:asc', 'startsAt:desc'], {
        error: 'Chỉ sắp xếp theo thời gian bắt đầu với chiều asc hoặc desc.',
      })
      .optional(),
  },
  { error: 'Tham số truy vấn không hợp lệ.' },
);
