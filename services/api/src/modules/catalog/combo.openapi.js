import { z } from 'zod';
import { authErrors, failure, invalid, json, paginationMeta } from './openapi.js';
import {
  comboListQuerySchema,
  comboSchema,
  createComboSchema,
  idParamsSchema,
  updateComboSchema,
} from './schema.js';

const item = z.object({ data: comboSchema });
const list = z.object({ data: z.array(comboSchema), meta: paginationMeta });
const missing = failure('Không tìm thấy combo (NOT_FOUND).');

export function registerComboPaths(registry) {
  const path = '/api/v1/combos';
  const byId = `${path}/{id}`;
  const security = [{ bearerAuth: [] }];

  registry.registerPath({
    method: 'get',
    path,
    security: [],
    operationId: 'listCombos',
    summary: 'Danh sách combo đang bán',
    description:
      'Công khai, chỉ trả combo đang kích hoạt (isActive là true). Hỗ trợ phân trang và sắp xếp theo name hoặc price, mặc định name:asc, trùng thì xếp theo id.',
    request: { query: comboListQuerySchema },
    responses: {
      200: { description: 'Danh sách combo đang bán, có phân trang.', content: json(list) },
      422: invalid,
    },
  });

  registry.registerPath({
    method: 'post',
    path,
    security,
    operationId: 'createCombo',
    summary: 'Tạo combo',
    description:
      'Chỉ quản trị viên. Bỏ qua isActive để mặc định true. Giá là số nguyên không âm VND.',
    request: { body: { required: true, content: json(createComboSchema) } },
    responses: {
      201: {
        description: 'Đã tạo combo.',
        content: json(item),
        headers: {
          Location: { description: 'Đường dẫn combo vừa tạo.', schema: { type: 'string' } },
        },
      },
      ...authErrors,
      422: invalid,
    },
  });

  registry.registerPath({
    method: 'patch',
    path: byId,
    security,
    operationId: 'updateCombo',
    summary: 'Cập nhật combo',
    description:
      'Chỉ quản trị viên. Bỏ qua trường để giữ nguyên, kể cả isActive. Gửi null để xóa description hoặc imageUrl.',
    request: {
      params: idParamsSchema,
      body: { required: true, content: json(updateComboSchema) },
    },
    responses: {
      200: { description: 'Combo sau khi cập nhật.', content: json(item) },
      ...authErrors,
      404: missing,
      422: invalid,
    },
  });

  registry.registerPath({
    method: 'delete',
    path: byId,
    security,
    operationId: 'deleteCombo',
    summary: 'Xóa combo chưa được đặt',
    description:
      'Chỉ quản trị viên. Không thể xóa cứng combo đã được đặt trong đơn hàng, cần tắt kích hoạt qua PATCH.',
    request: { params: idParamsSchema },
    responses: {
      204: { description: 'Đã xóa combo.' },
      ...authErrors,
      404: missing,
      409: failure('Combo đã được đặt, hãy tắt kích hoạt thay vì xóa (INVALID_STATE).'),
      422: invalid,
    },
  });
}
