import { z } from 'zod';
import { authErrors, failure, invalid, json, paginationMeta } from './openapi.js';
import {
  createMovieSchema,
  idParamsSchema,
  movieListQuerySchema,
  movieSchema,
  suggestionQuerySchema,
  updateMovieSchema,
} from './schema.js';

const item = z.object({ data: movieSchema });
const list = z.object({ data: z.array(movieSchema), meta: paginationMeta });
const suggestion = z.object({
  id: z.uuid({ error: 'Mã phim phải là UUID hợp lệ.' }),
  title: z.string(),
  posterUrl: z.string().nullable(),
});
const suggestions = z.object({ data: z.array(suggestion).max(8) });
const missing = failure('Không tìm thấy phim (NOT_FOUND).');
const invalidMovie = failure(
  'Dữ liệu không hợp lệ hoặc thể loại không tồn tại (VALIDATION_ERROR).',
);
const html = (description) => ({
  description,
  content: { 'text/html': { schema: z.string() } },
});

export function registerMoviePaths(registry) {
  const path = '/api/v1/movies';
  const byId = `${path}/{id}`;
  const security = [{ BearerAuth: [] }];
  registry.registerPath({
    method: 'get',
    path,
    security: [],
    operationId: 'listMovies',
    summary: 'Tìm và lọc phim',
    description:
      'Tìm theo tên không phân biệt dấu. Mặc định lấy mọi trạng thái, ngày khởi chiếu mới nhất trước.',
    request: { query: movieListQuerySchema },
    responses: {
      200: {
        description: 'Danh sách phim kèm đầy đủ thể loại, có phân trang.',
        content: json(list),
      },
      422: invalid,
    },
  });
  registry.registerPath({
    method: 'get',
    path: byId,
    security: [],
    operationId: 'getMovie',
    summary: 'Xem chi tiết phim',
    request: { params: idParamsSchema },
    responses: {
      200: { description: 'Thông tin phim và các thể loại.', content: json(item) },
      404: missing,
      422: invalid,
    },
  });
  registry.registerPath({
    method: 'post',
    path,
    security,
    operationId: 'createMovie',
    summary: 'Tạo phim kèm thể loại',
    request: { body: { required: true, content: json(createMovieSchema) } },
    responses: {
      201: {
        description: 'Đã tạo phim và liên kết thể loại.',
        content: json(item),
        headers: {
          Location: { description: 'Đường dẫn phim vừa tạo.', schema: { type: 'string' } },
        },
      },
      ...authErrors,
      422: invalidMovie,
    },
  });
  registry.registerPath({
    method: 'patch',
    path: byId,
    security,
    operationId: 'updateMovie',
    summary: 'Cập nhật phim và thể loại',
    description:
      'Bỏ qua trường để giữ nguyên. Gửi null để xóa thông tin tùy chọn. genreIds thay toàn bộ danh sách.',
    request: { params: idParamsSchema, body: { required: true, content: json(updateMovieSchema) } },
    responses: {
      200: { description: 'Phim sau khi cập nhật.', content: json(item) },
      ...authErrors,
      404: missing,
      422: invalidMovie,
      409: failure('Không thể đổi thời lượng phim đã có suất chiếu (INVALID_STATE).'),
    },
  });
  registry.registerPath({
    method: 'delete',
    path: byId,
    security,
    operationId: 'deleteMovie',
    summary: 'Xóa phim chưa có suất chiếu',
    request: { params: idParamsSchema },
    responses: {
      204: { description: 'Đã xóa phim và các liên kết thể loại.' },
      ...authErrors,
      404: missing,
      422: invalid,
      409: failure('Không thể xóa phim đã có suất chiếu (INVALID_STATE).'),
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/api/v1/search/suggestions',
    security: [],
    operationId: 'suggestMovies',
    summary: 'Gợi ý tìm kiếm phim',
    description:
      'Tìm theo tên phim không phân biệt dấu trên mọi trạng thái. Trả tối đa 8 kết quả, sắp xếp theo tên chuẩn hóa rồi ID, không phân trang.',
    request: { query: suggestionQuerySchema },
    responses: {
      200: {
        description: 'Danh sách tối đa 8 gợi ý phim.',
        content: json(suggestions),
      },
      422: invalid,
    },
  });
  registry.registerPath({
    method: 'get',
    path: '/share/movies/{id}',
    security: [],
    operationId: 'getMovieSharePage',
    summary: 'Trang chia sẻ phim render phía server',
    description:
      'Trả về HTML công khai ngoài /api/v1 kèm thẻ Open Graph và liên kết tới trang chi tiết phim trên SPA.',
    request: { params: idParamsSchema },
    responses: {
      200: html('Trang HTML chia sẻ phim kèm thẻ Open Graph.'),
      404: html('Trang HTML thông báo không tìm thấy phim.'),
      422: html('Trang HTML thông báo mã phim không hợp lệ.'),
      500: html('Trang HTML thông báo lỗi hệ thống kèm mã yêu cầu.'),
    },
  });
}
