import { z } from 'zod';
import { authErrors, failure, invalid, json, paginationMeta } from './openapi.js';
import {
  cinemaListQuerySchema,
  createCinemaSchema,
  idParamsSchema,
  updateCinemaSchema,
} from './schema.js';

// Seeded cinemas can have no address or phone even though new API requests require an address.
const cinema = z.object({
  id: z.uuid(),
  name: z.string(),
  address: z.string().nullable(),
  city: z.string().nullable(),
  phone: z.string().nullable(),
});
const item = z.object({ data: cinema });
const list = z.object({ data: z.array(cinema), meta: paginationMeta });
const missing = failure('Không tìm thấy cụm rạp (NOT_FOUND).');
const duplicate = failure('Tên cụm rạp đã tồn tại (INVALID_STATE).');

export function registerCinemaPaths(registry) {
  const path = '/api/v1/cinemas';
  const byId = `${path}/{id}`;
  const security = [{ BearerAuth: [] }];
  const params = idParamsSchema;
  registry.registerPath({
    method: 'get',
    path,
    operationId: 'listCinemas',
    summary: 'Danh sách cụm rạp',
    security: [],
    request: { query: cinemaListQuerySchema },
    responses: { 200: { description: 'Danh sách phân trang.', content: json(list) }, 422: invalid },
  });
  registry.registerPath({
    method: 'get',
    path: byId,
    operationId: 'getCinema',
    summary: 'Chi tiết cụm rạp',
    security: [],
    request: { params },
    responses: {
      200: { description: 'Cụm rạp.', content: json(item) },
      404: missing,
      422: invalid,
    },
  });
  registry.registerPath({
    method: 'post',
    path,
    operationId: 'createCinema',
    summary: 'Tạo cụm rạp',
    security,
    request: { body: { required: true, content: json(createCinemaSchema) } },
    responses: {
      201: {
        description: 'Đã tạo cụm rạp.',
        content: json(item),
        headers: {
          Location: { description: 'Đường dẫn tới cụm rạp mới.', schema: { type: 'string' } },
        },
      },
      ...authErrors,
      409: duplicate,
      422: invalid,
    },
  });
  registry.registerPath({
    method: 'patch',
    path: byId,
    operationId: 'updateCinema',
    summary: 'Cập nhật cụm rạp',
    security,
    request: {
      params,
      body: { required: true, content: json(updateCinemaSchema.meta({ minProperties: 1 })) },
    },
    responses: {
      200: { description: 'Cụm rạp sau cập nhật.', content: json(item) },
      ...authErrors,
      404: missing,
      409: duplicate,
      422: invalid,
    },
  });
  registry.registerPath({
    method: 'delete',
    path: byId,
    operationId: 'deleteCinema',
    summary: 'Xóa cụm rạp',
    security,
    request: { params },
    responses: {
      204: { description: 'Đã xóa cụm rạp.' },
      ...authErrors,
      404: missing,
      409: failure('Cụm rạp đang có dữ liệu liên kết (INVALID_STATE).'),
      422: invalid,
    },
  });
}
