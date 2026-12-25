import { z } from 'zod';
import {
  checkInBodySchema,
  showtimeAttendeesParamsSchema,
  showtimeAttendeesQuerySchema,
} from '@cinema/shared/operations';

export function registerOperationsOpenApi(registry) {
  registry.registerPath({
    method: 'post',
    path: '/api/v1/check-ins',
    operationId: 'checkInTicket',
    tags: ['Operations'],
    summary: 'Soát vé tại rạp theo mã vé (từ 60 phút trước giờ chiếu đến hết suất)',
    security: [{ bearerAuth: [] }],
    request: {
      body: {
        content: {
          'application/json': { schema: checkInBodySchema },
        },
      },
    },
    responses: {
      200: { description: 'Soát vé thành công' },
      401: { description: 'UNAUTHENTICATED: Chưa đăng nhập' },
      403: { description: 'FORBIDDEN: Không đủ quyền' },
      404: { description: 'NOT_FOUND: Không tìm thấy vé hoặc ngoài cụm rạp' },
      409: { description: 'TICKET_ALREADY_USED hoặc INVALID_STATE (ngoài khung giờ / vé hủy)' },
      422: { description: 'VALIDATION_ERROR: Dữ liệu không hợp lệ' },
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/showtimes/{id}/attendees',
    operationId: 'listShowtimeAttendees',
    tags: ['Operations'],
    summary: 'Danh sách khán giả và trạng thái soát vé của một suất chiếu',
    security: [{ bearerAuth: [] }],
    request: {
      params: showtimeAttendeesParamsSchema,
      query: showtimeAttendeesQuerySchema,
    },
    responses: {
      200: {
        description: 'Danh sách khán giả có phân trang và đã che thông tin liên hệ',
        content: {
          'application/json': {
            schema: z.object({
              data: z.array(z.unknown()),
              meta: z.object({
                page: z.number().int(),
                pageSize: z.number().int(),
                total: z.number().int(),
                totalPages: z.number().int(),
              }),
            }),
          },
        },
      },
      401: { description: 'UNAUTHENTICATED: Chưa đăng nhập' },
      403: { description: 'FORBIDDEN: Không đủ quyền' },
      404: { description: 'NOT_FOUND: Không tìm thấy suất chiếu hoặc ngoài cụm rạp' },
    },
  });
}
