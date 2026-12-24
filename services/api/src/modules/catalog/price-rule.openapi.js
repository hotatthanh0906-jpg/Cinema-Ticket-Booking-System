import { z } from 'zod';
import { authErrors, failure, invalid, json, paginationMeta } from './openapi.js';
import {
  createPriceRuleSchema,
  idParamsSchema,
  priceRuleListQuerySchema,
  priceRuleSchema,
  updatePriceRuleSchema,
} from './schema.js';

const item = z.object({ data: priceRuleSchema });
const list = z.object({ data: z.array(priceRuleSchema), meta: paginationMeta });
const missing = failure('Không tìm thấy quy tắc giá (NOT_FOUND).');
const invalidRule = failure('Dữ liệu không hợp lệ hoặc cụm rạp không tồn tại (VALIDATION_ERROR).');
const readErrors = {
  401: authErrors[401],
  403: failure('Chỉ quản lý có phạm vi rạp hợp lệ và quản trị viên được xem bảng giá.'),
  422: invalid,
};

export function registerPriceRulePaths(registry) {
  const path = '/api/v1/price-rules';
  const byId = `${path}/{id}`;
  const security = [{ bearerAuth: [] }];

  registry.registerPath({
    method: 'get',
    path,
    security,
    operationId: 'listPriceRules',
    summary: 'Danh sách quy tắc giá',
    description:
      'Quản lý chỉ xem quy tắc của rạp mình cùng quy tắc mặc định (cinemaId là null). Quản trị viên xem toàn bộ. Hỗ trợ phân trang và sắp xếp theo price, format, seatType hoặc dayType, trùng thì xếp theo id.',
    request: { query: priceRuleListQuerySchema },
    responses: {
      200: { description: 'Danh sách quy tắc giá, có phân trang.', content: json(list) },
      ...readErrors,
    },
  });

  registry.registerPath({
    method: 'post',
    path,
    security,
    operationId: 'createPriceRule',
    summary: 'Tạo quy tắc giá',
    description:
      'Chỉ quản trị viên. Bỏ qua cinemaId để mặc định null (quy tắc chung). Giá là số nguyên dương VND.',
    request: { body: { required: true, content: json(createPriceRuleSchema) } },
    responses: {
      201: {
        description: 'Đã tạo quy tắc giá.',
        content: json(item),
        headers: {
          Location: { description: 'Đường dẫn quy tắc giá vừa tạo.', schema: { type: 'string' } },
        },
      },
      ...authErrors,
      409: failure('Quy tắc giá cho tổ hợp này đã tồn tại (INVALID_STATE).'),
      422: invalidRule,
    },
  });

  registry.registerPath({
    method: 'patch',
    path: byId,
    security,
    operationId: 'updatePriceRule',
    summary: 'Cập nhật quy tắc giá',
    description:
      'Chỉ quản trị viên. Bỏ qua trường để giữ nguyên, gửi cinemaId là null để chuyển về quy tắc mặc định. Không cho đổi tổ hợp nếu bị trùng hoặc làm suất đang mở bán thiếu giá ghế sau khi dự phòng.',
    request: {
      params: idParamsSchema,
      body: { required: true, content: json(updatePriceRuleSchema) },
    },
    responses: {
      200: { description: 'Quy tắc giá sau khi cập nhật.', content: json(item) },
      ...authErrors,
      404: missing,
      409: failure(
        'Tổ hợp quy tắc giá bị trùng hoặc chuyển giá làm suất đang mở bán thiếu giá ghế (INVALID_STATE).',
      ),
      422: invalidRule,
    },
  });

  registry.registerPath({
    method: 'delete',
    path: byId,
    security,
    operationId: 'deletePriceRule',
    summary: 'Xóa quy tắc giá',
    description:
      'Chỉ quản trị viên. Từ chối nếu việc xóa làm suất đang mở bán thiếu giá ghế sau khi dự phòng về quy tắc mặc định.',
    request: { params: idParamsSchema },
    responses: {
      204: { description: 'Đã xóa quy tắc giá.' },
      ...authErrors,
      404: missing,
      409: failure('Không thể xóa vì có suất đang mở bán sẽ thiếu giá ghế (INVALID_STATE).'),
      422: invalid,
    },
  });
}
