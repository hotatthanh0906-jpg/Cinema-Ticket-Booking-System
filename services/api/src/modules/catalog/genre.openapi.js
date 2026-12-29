import { z } from 'zod';
import { authErrors, failure, invalid, json, paginationMeta } from './openapi.js';
import {
  createGenreSchema,
  genreListQuerySchema,
  genreSchema,
  idParamsSchema,
  updateGenreSchema,
} from './schema.js';

const item = z.object({ data: genreSchema });
const list = z.object({ data: z.array(genreSchema), meta: paginationMeta });
const missing = failure('Không tìm thấy thể loại (NOT_FOUND).');
const duplicate = failure('Tên thể loại đã tồn tại (INVALID_STATE).');

export function registerGenrePaths(registry) {
  const path = '/api/v1/genres';
  const byId = `${path}/{id}`;
  const security = [{ BearerAuth: [] }];
  registry.registerPath({
    method: 'get',
    path,
    security: [],
    operationId: 'listGenres',
    summary: 'Danh sách thể loại',
    request: { query: genreListQuerySchema },
    responses: {
      200: { description: 'Thể loại theo tên tăng dần, có phân trang.', content: json(list) },
      422: invalid,
    },
  });
  registry.registerPath({
    method: 'post',
    path,
    security,
    operationId: 'createGenre',
    summary: 'Tạo thể loại',
    request: { body: { required: true, content: json(createGenreSchema) } },
    responses: {
      201: {
        description: 'Đã tạo thể loại.',
        content: json(item),
        headers: {
          Location: { description: 'Đường dẫn tài nguyên vừa tạo.', schema: { type: 'string' } },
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
    security,
    operationId: 'updateGenre',
    summary: 'Đổi tên thể loại',
    request: { params: idParamsSchema, body: { required: true, content: json(updateGenreSchema) } },
    responses: {
      200: { description: 'Thể loại sau khi đổi tên.', content: json(item) },
      ...authErrors,
      404: missing,
      409: duplicate,
      422: invalid,
    },
  });
  registry.registerPath({
    method: 'delete',
    path: byId,
    security,
    operationId: 'deleteGenre',
    summary: 'Xóa thể loại chưa dùng',
    request: { params: idParamsSchema },
    responses: {
      204: { description: 'Đã xóa thể loại.' },
      ...authErrors,
      404: missing,
      409: failure('Thể loại đang được phim sử dụng (INVALID_STATE).'),
      422: invalid,
    },
  });
}
