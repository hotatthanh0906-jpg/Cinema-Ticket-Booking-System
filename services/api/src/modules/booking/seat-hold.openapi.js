import { z } from 'zod';
import {
  createHoldRequestSchema,
  createHoldResponseSchema,
  holdErrorResponseSchema,
  releaseHoldParamsSchema,
} from './seat-hold.schema.js';

function jsonContent(schema) {
  return { 'application/json': { schema } };
}

function errorResponse(description) {
  return {
    description,
    content: jsonContent(holdErrorResponseSchema),
  };
}

/**
 * Đăng ký đặc tả OpenAPI 3.1 cho các endpoint giữ/nhả ghế:
 * - `POST /api/v1/showtimes/{showtimeId}/holds`
 * - `DELETE /api/v1/holds/{holdId}`
 */
export function registerSeatHoldOpenApi(registry) {
  registry.registerPath({
    method: 'post',
    path: '/api/v1/showtimes/{showtimeId}/holds',
    operationId: 'createSeatHold',
    tags: ['Booking'],
    summary: 'Giữ ghế trong 10 phút cho suất chiếu đang mở bán',
    security: [],
    request: {
      params: createHoldRequestSchema.shape.params,
      headers: z.object({
        'X-Guest-Token': z.string().max(256).optional(),
      }),
      body: {
        required: true,
        content: jsonContent(createHoldRequestSchema.shape.body),
      },
    },
    responses: {
      201: {
        description: 'Giữ ghế thành công.',
        headers: {
          'Cache-Control': {
            description: 'Luôn đặt `no-store`.',
            schema: { type: 'string', enum: ['no-store'] },
          },
        },
        content: jsonContent(createHoldResponseSchema),
      },
      404: errorResponse('NOT_FOUND: Không tìm thấy suất chiếu.'),
      409: errorResponse(
        'SEAT_UNAVAILABLE: Ghế đã được giữ hoặc bán; INVALID_STATE: Suất không mở bán.',
      ),
      422: errorResponse(
        'VALIDATION_ERROR / INVALID_SEAT_SELECTION: Dữ liệu hoặc quy tắc chọn ghế không hợp lệ.',
      ),
      429: {
        description: 'RATE_LIMITED: Vượt giới hạn giữ ghế.',
        headers: {
          'Retry-After': {
            description: 'Số giây cần chờ trước khi thử lại.',
            schema: { type: 'string' },
          },
        },
        content: jsonContent(holdErrorResponseSchema),
      },
      500: errorResponse('INTERNAL_ERROR: Lỗi máy chủ.'),
    },
  });

  registry.registerPath({
    method: 'delete',
    path: '/api/v1/holds/{holdId}',
    operationId: 'releaseSeatHold',
    tags: ['Booking'],
    summary: 'Nhả lần giữ ghế của chính mình (chưa gắn đặt chỗ)',
    security: [],
    request: {
      params: releaseHoldParamsSchema.shape.params,
      headers: z.object({
        'X-Guest-Token': z.string().max(256).optional(),
      }),
    },
    responses: {
      204: {
        description: 'Nhả ghế thành công, không có body.',
      },
      401: errorResponse('UNAUTHENTICATED: Thiếu danh tính người dùng hoặc X-Guest-Token.'),
      404: errorResponse(
        'NOT_FOUND: Không tìm thấy lần giữ, không phải của bạn hoặc đã gắn đặt chỗ.',
      ),
      422: errorResponse('VALIDATION_ERROR: Mã giữ ghế không phải UUID hợp lệ.'),
      500: errorResponse('INTERNAL_ERROR: Lỗi máy chủ.'),
    },
  });
}
