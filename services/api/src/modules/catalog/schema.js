import { z } from 'zod';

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
