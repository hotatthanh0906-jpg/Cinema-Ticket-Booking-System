import { z } from 'zod';
import { authErrors, failure, invalid, json, paginationMeta } from './openapi.js';
import {
  cinemaIdParamsSchema,
  createRoomSchema,
  idParamsSchema,
  replaceSeatsSchema,
  roomListQuerySchema,
  seatSchema,
  updateRoomSchema,
} from './schema.js';

const room = createRoomSchema.required().extend({ id: z.uuid(), cinemaId: z.uuid() });
const seat = seatSchema.extend({ id: z.uuid() });
const item = z.object({ data: room });
const detail = z.object({ data: room.extend({ seats: z.array(seat) }) });
const list = z.object({ data: z.array(room), meta: paginationMeta });
const missingCinema = failure('Không tìm thấy cụm rạp (NOT_FOUND).');
const missingRoom = failure('Không tìm thấy phòng chiếu (NOT_FOUND).');
const duplicate = failure('Tên phòng đã tồn tại trong cụm rạp (INVALID_STATE).');
const readErrors = {
  401: authErrors[401],
  403: failure('Chỉ quản lý và quản trị viên được xem phòng.'),
  422: invalid,
};

export function registerRoomPaths(registry) {
  const path = '/api/v1/cinemas/{cinemaId}/rooms';
  const byId = '/api/v1/rooms/{id}';
  const security = [{ bearerAuth: [] }];
  const scope = 'Quản lý chỉ xem được phòng thuộc rạp của mình. Truy cập ngoài phạm vi trả 404.';
  registry.registerPath({
    method: 'get',
    path,
    security,
    operationId: 'listRooms',
    summary: 'Danh sách phòng của rạp',
    description: scope,
    request: { params: cinemaIdParamsSchema, query: roomListQuerySchema },
    responses: {
      200: { description: 'Danh sách phòng phân trang.', content: json(list) },
      ...readErrors,
      404: missingCinema,
    },
  });
  registry.registerPath({
    method: 'post',
    path,
    security,
    operationId: 'createRoom',
    summary: 'Tạo phòng chiếu',
    request: {
      params: cinemaIdParamsSchema,
      body: { required: true, content: json(createRoomSchema) },
    },
    responses: {
      201: {
        description: 'Đã tạo phòng.',
        content: json(item),
        headers: {
          Location: { description: 'Đường dẫn tới phòng mới.', schema: { type: 'string' } },
        },
      },
      ...authErrors,
      404: missingCinema,
      409: duplicate,
      422: invalid,
    },
  });
  registry.registerPath({
    method: 'get',
    path: byId,
    security,
    operationId: 'getRoom',
    summary: 'Chi tiết phòng và sơ đồ ghế',
    description: scope,
    request: { params: idParamsSchema },
    responses: {
      200: { description: 'Phòng và toàn bộ ghế theo hàng, số ghế.', content: json(detail) },
      ...readErrors,
      404: missingRoom,
    },
  });
  registry.registerPath({
    method: 'patch',
    path: byId,
    security,
    operationId: 'updateRoom',
    summary: 'Đổi tên hoặc trạng thái phòng',
    request: {
      params: idParamsSchema,
      body: { required: true, content: json(updateRoomSchema.meta({ minProperties: 1 })) },
    },
    responses: {
      200: { description: 'Phòng sau cập nhật.', content: json(item) },
      ...authErrors,
      404: missingRoom,
      409: duplicate,
      422: invalid,
    },
  });
  registry.registerPath({
    method: 'delete',
    path: byId,
    security,
    operationId: 'deleteRoom',
    summary: 'Xóa phòng chưa có suất chiếu',
    request: { params: idParamsSchema },
    responses: {
      204: { description: 'Đã xóa phòng và sơ đồ ghế.' },
      ...authErrors,
      404: missingRoom,
      409: failure('Phòng đã có suất chiếu hoặc dữ liệu liên kết (INVALID_STATE).'),
      422: invalid,
    },
  });
  registry.registerPath({
    method: 'put',
    path: `${byId}/seats`,
    security,
    operationId: 'replaceRoomSeats',
    summary: 'Thay toàn bộ sơ đồ ghế của phòng',
    description:
      'Chỉ admin. Gửi ít nhất một ghế. number là cột bắt đầu, tính từ 1. Ghế đôi chiếm 2 cột liên tiếp, các ghế khác chiếm 1 cột. Các ghế cùng hàng không được chồng cột.',
    request: {
      params: idParamsSchema,
      body: { required: true, content: json(replaceSeatsSchema) },
    },
    responses: {
      200: { description: 'Phòng và sơ đồ ghế sau khi lưu.', content: json(detail) },
      ...authErrors,
      404: missingRoom,
      422: invalid,
      409: failure(
        'Phòng đang mở bán, đã bán vé hoặc thay đổi ảnh hưởng ghế có dữ liệu liên kết (INVALID_STATE).',
      ),
    },
  });
}
