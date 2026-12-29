import { z } from 'zod';
import { authErrors, failure, invalid, json, paginationMeta } from './openapi.js';
import {
  createShowtimeSchema,
  idParamsSchema,
  showtimeDetailSchema,
  showtimeListQuerySchema,
  showtimeSchema,
  showtimeStatusPatchSchema,
  updateShowtimeSchema,
} from './schema.js';

const detail = z.object({ data: showtimeDetailSchema });
const list = z.object({ data: z.array(showtimeSchema), meta: paginationMeta });
const missing = failure('Không tìm thấy suất chiếu hoặc nằm ngoài phạm vi cụm rạp (NOT_FOUND).');
const invalidOrMissingMovie = failure(
  'Dữ liệu không hợp lệ hoặc phim không tồn tại (VALIDATION_ERROR).',
);
const manageErrors = {
  401: authErrors[401],
  403: failure('Chỉ quản lý trong cụm rạp hoặc quản trị viên được thao tác (FORBIDDEN).'),
};

export function registerShowtimePaths(registry) {
  const path = '/api/v1/showtimes';
  const byId = `${path}/{id}`;
  const security = [{ BearerAuth: [] }];
  const optionalSecurity = [{}, { BearerAuth: [] }];

  registry.registerPath({
    method: 'get',
    path,
    security: optionalSecurity,
    operationId: 'listShowtimes',
    summary: 'Danh sách suất chiếu',
    description:
      'Hỗ trợ lọc theo movieId, cinemaId, date (YYYY-MM-DD theo múi giờ Asia/Ho_Chi_Minh), format (2D, 3D, IMAX), timeFrom và timeTo (HH:mm, bao gồm trọn phút cuối). Khách vãng lai, khách hàng và nhân viên chỉ thấy suất đang mở bán hiệu lực; nhân viên và quản lý luôn bị giới hạn trong cụm rạp của mình ngay cả khi truyền cinemaId. Chỉ quản lý hoặc quản trị viên được lọc theo status. Sắp xếp theo startsAt (mặc định tăng dần) rồi id.',
    request: { query: showtimeListQuerySchema },
    responses: {
      200: { description: 'Danh sách suất chiếu phân trang.', content: json(list) },
      401: authErrors[401],
      403: failure('Không có quyền lọc theo trạng thái hoặc thiếu phạm vi cụm rạp (FORBIDDEN).'),
      422: invalid,
    },
  });

  registry.registerPath({
    method: 'get',
    path: byId,
    security: optionalSecurity,
    operationId: 'getShowtime',
    summary: 'Chi tiết suất chiếu',
    description:
      'Trả thông tin suất chiếu kèm phim, cụm rạp, phòng chiếu và giá thấp nhất (minPrice, có thể null nếu chưa có giá khi chưa mở bán). Khách vãng lai, khách hàng và nhân viên chỉ xem suất đang mở bán hiệu lực; nhân viên và quản lý ngoài cụm rạp trả 404.',
    request: { params: idParamsSchema },
    responses: {
      200: { description: 'Chi tiết suất chiếu.', content: json(detail) },
      401: authErrors[401],
      403: failure('Thiếu phạm vi cụm rạp hợp lệ (FORBIDDEN).'),
      404: missing,
      409: failure('Suất chiếu đang mở bán nhưng chưa cấu hình đủ quy tắc giá (INVALID_STATE).'),
      422: invalid,
    },
  });

  registry.registerPath({
    method: 'post',
    path,
    security,
    operationId: 'createShowtime',
    summary: 'Tạo suất chiếu nháp',
    description:
      'Tạo suất chiếu ở trạng thái draft. Quản lý chỉ tạo cho phòng thuộc cụm rạp của mình. Phòng chiếu đích phải đang hoạt động (active). Không cho phép trùng giờ trong cùng phòng, tính cả 15 phút dọn phòng.',
    request: { body: { required: true, content: json(createShowtimeSchema) } },
    responses: {
      201: {
        description: 'Đã tạo suất chiếu ở trạng thái draft.',
        content: json(detail),
        headers: {
          Location: { description: 'Đường dẫn suất chiếu vừa tạo.', schema: { type: 'string' } },
        },
      },
      ...manageErrors,
      404: failure('Không tìm thấy phòng chiếu hoặc phòng nằm ngoài phạm vi cụm rạp (NOT_FOUND).'),
      409: failure(
        'Phòng chiếu đích đang ngừng hoạt động (INVALID_STATE) hoặc suất chiếu chồng giờ với suất khác kể cả 15 phút dọn phòng (SHOWTIME_OVERLAP).',
      ),
      422: invalidOrMissingMovie,
    },
  });

  registry.registerPath({
    method: 'patch',
    path: byId,
    security,
    operationId: 'updateShowtime',
    summary: 'Cập nhật suất chiếu nháp',
    description:
      'Chỉ sửa được suất chiếu khi còn ở trạng thái draft và phòng chiếu đích đang hoạt động (active), kể cả khi giữ nguyên phòng; cho phép chuyển suất draft từ phòng inactive sang phòng active. Kiểm tra chồng giờ trong cùng phòng, tính cả 15 phút dọn phòng.',
    request: {
      params: idParamsSchema,
      body: { required: true, content: json(updateShowtimeSchema) },
    },
    responses: {
      200: { description: 'Suất chiếu sau khi cập nhật.', content: json(detail) },
      ...manageErrors,
      404: missing,
      409: failure(
        'Suất chiếu chồng giờ (SHOWTIME_OVERLAP), không còn ở trạng thái draft hoặc phòng chiếu đích đang ngừng hoạt động (INVALID_STATE).',
      ),
      422: invalidOrMissingMovie,
    },
  });

  registry.registerPath({
    method: 'patch',
    path: `${byId}/status`,
    security,
    operationId: 'changeShowtimeStatus',
    summary: 'Đổi trạng thái suất chiếu',
    description:
      'Chuyển trạng thái sang on_sale (yêu cầu phòng chiếu đang hoạt động, đã đủ quy tắc giá cho định dạng và giờ chiếu còn ở tương lai) hoặc cancelled (vẫn cho phép hủy khi phòng inactive). Tạm thời chặn hủy suất đã có vé bán với 409 INVALID_STATE.',
    request: {
      params: idParamsSchema,
      body: { required: true, content: json(showtimeStatusPatchSchema) },
    },
    responses: {
      200: { description: 'Suất chiếu sau khi đổi trạng thái.', content: json(detail) },
      ...manageErrors,
      404: missing,
      409: failure(
        'Chuyển trạng thái không hợp lệ, phòng chiếu đang ngừng hoạt động, thiếu quy tắc giá, giờ chiếu đã qua hoặc suất đã có vé bán (INVALID_STATE).',
      ),
      422: invalid,
    },
  });

  registry.registerPath({
    method: 'delete',
    path: byId,
    security,
    operationId: 'deleteShowtime',
    summary: 'Xóa suất chiếu nháp',
    description:
      'Chỉ xóa được suất chiếu đang ở trạng thái draft (vẫn cho phép xóa khi phòng chiếu đang ngừng hoạt động).',
    request: { params: idParamsSchema },
    responses: {
      204: { description: 'Đã xóa suất chiếu.' },
      ...manageErrors,
      404: missing,
      409: failure('Chỉ được xóa suất chiếu ở trạng thái draft (INVALID_STATE).'),
      422: invalid,
    },
  });
}
