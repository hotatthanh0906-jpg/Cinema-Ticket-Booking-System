import { z } from 'zod';
import { seatStatusErrorResponseSchema, seatStatusResponseSchema } from './seat-status.schema.js';

function jsonContent(schema) {
  return { 'application/json': { schema } };
}

function errorResponse(description) {
  return {
    description,
    content: jsonContent(seatStatusErrorResponseSchema),
  };
}

/**
 * Đăng ký đặc tả OpenAPI 3.1 cho endpoint `GET /api/v1/showtimes/{id}/seats`.
 */
export function registerSeatStatusOpenApi(registry) {
  registry.registerPath({
    method: 'get',
    path: '/api/v1/showtimes/{id}/seats',
    operationId: 'getShowtimeSeats',
    tags: ['Booking'],
    summary: 'Lấy sơ đồ ghế và trạng thái từng ghế của một suất chiếu',
    security: [],
    request: {
      params: z.object({
        id: z.string().uuid(),
      }),
      headers: z.object({
        'X-Guest-Token': z.string().max(256).optional(),
      }),
    },
    responses: {
      200: {
        description: 'Sơ đồ ghế kèm trạng thái và giá vé số nguyên VND.',
        headers: {
          'Cache-Control': {
            description: 'Luôn đặt `no-store` để tránh lưu cache trạng thái ghế.',
            schema: { type: 'string', enum: ['no-store'] },
          },
        },
        content: jsonContent(seatStatusResponseSchema),
      },
      404: errorResponse('NOT_FOUND: Không tìm thấy suất chiếu.'),
      409: errorResponse('INVALID_STATE: Suất chiếu không còn mở bán hoặc đã bắt đầu.'),
      422: errorResponse('VALIDATION_ERROR: Mã suất chiếu không phải UUID hợp lệ.'),
      500: errorResponse('INTERNAL_ERROR: Lỗi máy chủ.'),
    },
  });
}
