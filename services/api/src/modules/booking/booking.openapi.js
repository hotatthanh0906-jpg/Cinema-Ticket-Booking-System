import { z } from 'zod';
import {
  adminBookingsListResponseSchema,
  bookingErrorResponseSchema,
  bookingResponseSchema,
  cancelBookingParamsSchema,
  cancelBookingResponseSchema,
  createBookingBodySchema,
  createPaymentSchema,
  getBookingSchema,
  guestBookingLookupResponseSchema,
  guestLookupBodySchema,
  listAdminBookingsQuerySchema,
  listMyBookingsQuerySchema,
  myBookingsListResponseSchema,
  paymentResponseSchema,
  simulatePaymentBodySchema,
  simulatePaymentSchema,
  staffCancelBookingBodySchema,
} from './booking.schema.js';

function jsonContent(schema) {
  return { 'application/json': { schema } };
}

function errorResponse(description) {
  return {
    description,
    content: jsonContent(bookingErrorResponseSchema),
  };
}

const guestTokenHeader = z.object({
  'X-Guest-Token': z.string().max(256).optional(),
});

/**
 * Đăng ký đặc tả OpenAPI 3.1 cho các endpoint đặt chỗ & thanh toán:
 * - `POST /api/v1/bookings`
 * - `GET /api/v1/bookings/{id}`
 * - `POST /api/v1/bookings/{id}/payments`
 * - `POST /api/v1/bookings/{id}/payments/{paymentId}/simulate`
 */
export function registerBookingOpenApi(registry) {
  registry.registerPath({
    method: 'post',
    path: '/api/v1/bookings',
    operationId: 'createBooking',
    tags: ['Booking'],
    summary: 'Tạo đặt chỗ ở trạng thái pending_payment từ holdId',
    security: [],
    request: {
      headers: guestTokenHeader,
      body: {
        required: true,
        content: jsonContent(createBookingBodySchema),
      },
    },
    responses: {
      201: {
        description: 'Tạo đặt chỗ thành công.',
        headers: {
          'Cache-Control': {
            description: 'Luôn đặt `no-store`.',
            schema: { type: 'string', enum: ['no-store'] },
          },
          Location: {
            description: 'Đường dẫn chi tiết đặt chỗ mới tạo.',
            schema: { type: 'string' },
          },
        },
        content: jsonContent(bookingResponseSchema),
      },
      200: {
        description: 'Đặt chỗ đã tồn tại cho cùng holdId (idempotent).',
        content: jsonContent(bookingResponseSchema),
      },
      401: errorResponse('UNAUTHENTICATED: Thiếu danh tính người dùng hoặc X-Guest-Token.'),
      403: errorResponse('FORBIDDEN: Chỉ guest hoặc customer mới được đặt vé.'),
      404: errorResponse('NOT_FOUND: Không tìm thấy holdId hoặc không thuộc người gọi.'),
      409: errorResponse('HOLD_EXPIRED / INVALID_STATE: Hold hết hạn hoặc suất không mở bán.'),
      422: errorResponse('VALIDATION_ERROR: Dữ liệu hoặc combo không hợp lệ.'),
      429: {
        description: 'RATE_LIMITED: Vượt giới hạn tạo đặt chỗ.',
        headers: {
          'Retry-After': {
            description: 'Số giây cần chờ trước khi thử lại.',
            schema: { type: 'string' },
          },
        },
        content: jsonContent(bookingErrorResponseSchema),
      },
      500: errorResponse('INTERNAL_ERROR: Lỗi máy chủ.'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/bookings/{id}',
    operationId: 'getBookingById',
    tags: ['Booking'],
    summary: 'Lấy chi tiết đặt chỗ và danh sách vé (nếu đã confirmed)',
    security: [],
    request: {
      params: getBookingSchema.shape.params,
      headers: guestTokenHeader,
    },
    responses: {
      200: {
        description: 'Chi tiết đặt chỗ.',
        headers: {
          'Cache-Control': {
            description: 'Luôn đặt `no-store`.',
            schema: { type: 'string', enum: ['no-store'] },
          },
        },
        content: jsonContent(bookingResponseSchema),
      },
      401: errorResponse('UNAUTHENTICATED: Thiếu danh tính người dùng hoặc X-Guest-Token.'),
      403: errorResponse('FORBIDDEN: Staff không được xem chi tiết đặt chỗ.'),
      404: errorResponse('NOT_FOUND: Không tìm thấy hoặc ngoài phạm vi quyền xem.'),
      422: errorResponse('VALIDATION_ERROR: Mã đặt chỗ không phải UUID hợp lệ.'),
      500: errorResponse('INTERNAL_ERROR: Lỗi máy chủ.'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/bookings/{id}/payments',
    operationId: 'createBookingPayment',
    tags: ['Booking'],
    summary: 'Khởi tạo giao dịch thanh toán cho đặt chỗ pending_payment',
    security: [],
    request: {
      params: createPaymentSchema.shape.params,
      headers: guestTokenHeader,
    },
    responses: {
      201: {
        description: 'Tạo giao dịch thanh toán thành công.',
        content: jsonContent(paymentResponseSchema),
      },
      200: {
        description: 'Tái dùng giao dịch thanh toán đang ở trạng thái pending.',
        content: jsonContent(paymentResponseSchema),
      },
      401: errorResponse('UNAUTHENTICATED: Thiếu danh tính người dùng hoặc X-Guest-Token.'),
      403: errorResponse('FORBIDDEN: Chỉ guest hoặc customer mới được thanh toán.'),
      404: errorResponse('NOT_FOUND: Không tìm thấy đặt chỗ hoặc sai chủ.'),
      409: errorResponse(
        'HOLD_EXPIRED / INVALID_STATE: Đặt chỗ hết hạn hoặc không còn chờ thanh toán.',
      ),
      422: errorResponse('VALIDATION_ERROR: Mã đặt chỗ không phải UUID hợp lệ.'),
      429: {
        description: 'RATE_LIMITED: Vượt giới hạn tạo giao dịch thanh toán.',
        headers: {
          'Retry-After': {
            description: 'Số giây cần chờ trước khi thử lại.',
            schema: { type: 'string' },
          },
        },
        content: jsonContent(bookingErrorResponseSchema),
      },
      500: errorResponse('INTERNAL_ERROR: Lỗi máy chủ hoặc dịch vụ thanh toán.'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/bookings/{id}/payments/{paymentId}/simulate',
    operationId: 'simulateBookingPayment',
    tags: ['Booking'],
    summary: 'Mô phỏng kết quả thanh toán (kết quả chính thức đến qua webhook)',
    security: [],
    request: {
      params: simulatePaymentSchema.shape.params,
      headers: guestTokenHeader,
      body: {
        required: true,
        content: jsonContent(simulatePaymentBodySchema),
      },
    },
    responses: {
      202: {
        description: 'Đã gửi yêu cầu mô phỏng thanh toán; trạng thái vẫn là pending chờ webhook.',
        content: jsonContent(paymentResponseSchema),
      },
      401: errorResponse('UNAUTHENTICATED: Thiếu danh tính người dùng hoặc X-Guest-Token.'),
      403: errorResponse('FORBIDDEN: Chỉ guest hoặc customer mới được mô phỏng thanh toán.'),
      404: errorResponse('NOT_FOUND: Không tìm thấy đặt chỗ hoặc giao dịch thanh toán.'),
      409: errorResponse(
        'HOLD_EXPIRED / INVALID_STATE: Đặt chỗ/giao dịch không còn chờ thanh toán.',
      ),
      422: errorResponse('VALIDATION_ERROR: Tham số hoặc outcome không hợp lệ.'),
      500: errorResponse('INTERNAL_ERROR: Lỗi máy chủ hoặc dịch vụ thanh toán.'),
    },
  });

  const noStoreHeader = {
    'Cache-Control': {
      description: 'Luôn đặt `no-store`.',
      schema: { type: 'string', enum: ['no-store'] },
    },
  };

  registry.registerPath({
    method: 'post',
    path: '/api/v1/guest/bookings/lookup',
    operationId: 'lookupGuestBooking',
    tags: ['Booking'],
    summary: 'Khách vãng lai tra cứu đặt chỗ bằng mã và email (thông tin bị che)',
    security: [],
    request: {
      body: {
        required: true,
        content: jsonContent(guestLookupBodySchema),
      },
    },
    responses: {
      200: {
        description: 'Thông tin đặt chỗ đã che email và số điện thoại.',
        headers: noStoreHeader,
        content: jsonContent(guestBookingLookupResponseSchema),
      },
      404: errorResponse('NOT_FOUND: Sai mã đặt chỗ hoặc sai email (thông báo giống hệt nhau).'),
      422: errorResponse('VALIDATION_ERROR: Mã đặt chỗ hoặc email không hợp lệ.'),
      429: {
        description: 'RATE_LIMITED: Vượt giới hạn 5 lần/phút/IP.',
        headers: {
          ...noStoreHeader,
          'Retry-After': {
            description: 'Số giây cần chờ trước khi thử lại.',
            schema: { type: 'string' },
          },
        },
        content: jsonContent(bookingErrorResponseSchema),
      },
      500: errorResponse('INTERNAL_ERROR: Lỗi máy chủ.'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/guest/bookings/cancel',
    operationId: 'cancelGuestBooking',
    tags: ['Booking'],
    summary: 'Khách vãng lai hủy đặt chỗ bằng mã và email',
    security: [],
    request: {
      body: {
        required: true,
        content: jsonContent(guestLookupBodySchema),
      },
    },
    responses: {
      200: {
        description: 'Hủy đặt chỗ thành công (hoặc nhả ghế/chuyển expired nếu pending_payment).',
        headers: noStoreHeader,
        content: jsonContent(guestBookingLookupResponseSchema),
      },
      404: errorResponse('NOT_FOUND: Sai mã đặt chỗ hoặc sai email (thông báo giống hệt nhau).'),
      409: errorResponse(
        'CANCELLATION_NOT_ALLOWED: Dưới 4 giờ trước giờ chiếu, đã soát vé hoặc trạng thái không hợp lệ.',
      ),
      422: errorResponse('VALIDATION_ERROR: Mã đặt chỗ hoặc email không hợp lệ.'),
      429: {
        description: 'RATE_LIMITED: Vượt giới hạn 5 lần/phút/IP.',
        headers: {
          ...noStoreHeader,
          'Retry-After': {
            description: 'Số giây cần chờ trước khi thử lại.',
            schema: { type: 'string' },
          },
        },
        content: jsonContent(bookingErrorResponseSchema),
      },
      500: errorResponse('INTERNAL_ERROR: Lỗi máy chủ.'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/me/bookings',
    operationId: 'listMyBookings',
    tags: ['Booking'],
    summary: 'Lịch sử đặt vé của customer đang đăng nhập',
    security: [{ BearerAuth: [] }],
    request: {
      query: listMyBookingsQuerySchema.shape.query,
    },
    responses: {
      200: {
        description: 'Danh sách lịch sử đặt vé có phân trang.',
        headers: noStoreHeader,
        content: jsonContent(myBookingsListResponseSchema),
      },
      401: errorResponse('UNAUTHENTICATED: Chưa đăng nhập.'),
      403: errorResponse('FORBIDDEN: Chỉ dành cho customer.'),
      422: errorResponse('VALIDATION_ERROR: Tham số truy vấn không hợp lệ.'),
      500: errorResponse('INTERNAL_ERROR: Lỗi máy chủ.'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/me/bookings/{id}',
    operationId: 'getMyBookingById',
    tags: ['Booking'],
    summary: 'Chi tiết đặt chỗ của customer đang đăng nhập',
    security: [{ BearerAuth: [] }],
    request: {
      params: getBookingSchema.shape.params,
    },
    responses: {
      200: {
        description: 'Chi tiết đặt chỗ.',
        headers: noStoreHeader,
        content: jsonContent(bookingResponseSchema),
      },
      401: errorResponse('UNAUTHENTICATED: Chưa đăng nhập.'),
      403: errorResponse('FORBIDDEN: Chỉ dành cho customer.'),
      404: errorResponse('NOT_FOUND: Không tìm thấy đặt chỗ hoặc không phải của bạn.'),
      422: errorResponse('VALIDATION_ERROR: Mã đặt chỗ không hợp lệ.'),
      500: errorResponse('INTERNAL_ERROR: Lỗi máy chủ.'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/me/bookings/{id}/cancel',
    operationId: 'cancelMyBooking',
    tags: ['Booking'],
    summary: 'Customer hủy đặt chỗ của chính mình theo chính sách',
    security: [{ BearerAuth: [] }],
    request: {
      params: cancelBookingParamsSchema.shape.params,
    },
    responses: {
      200: {
        description: 'Hủy đặt chỗ thành công.',
        headers: noStoreHeader,
        content: jsonContent(cancelBookingResponseSchema),
      },
      401: errorResponse('UNAUTHENTICATED: Chưa đăng nhập.'),
      403: errorResponse('FORBIDDEN: Chỉ dành cho customer.'),
      404: errorResponse('NOT_FOUND: Không tìm thấy đặt chỗ hoặc không phải của bạn.'),
      409: errorResponse(
        'CANCELLATION_NOT_ALLOWED: Dưới 4 giờ trước giờ chiếu, đã soát vé hoặc trạng thái không hợp lệ.',
      ),
      422: errorResponse('VALIDATION_ERROR: Mã đặt chỗ không hợp lệ.'),
      500: errorResponse('INTERNAL_ERROR: Lỗi máy chủ.'),
    },
  });

  registry.registerPath({
    method: 'get',
    path: '/api/v1/bookings',
    operationId: 'listAdminBookings',
    tags: ['Booking'],
    summary: 'Danh sách đặt chỗ cho manager (rạp mình) và admin',
    security: [{ BearerAuth: [] }],
    request: {
      query: listAdminBookingsQuerySchema.shape.query,
    },
    responses: {
      200: {
        description: 'Danh sách đặt chỗ có phân trang và bộ lọc.',
        headers: noStoreHeader,
        content: jsonContent(adminBookingsListResponseSchema),
      },
      401: errorResponse('UNAUTHENTICATED: Chưa đăng nhập.'),
      403: errorResponse('FORBIDDEN: Chỉ dành cho manager hoặc admin.'),
      404: errorResponse('NOT_FOUND: Manager lọc cụm rạp ngoài phạm vi.'),
      422: errorResponse('VALIDATION_ERROR: Tham số lọc hoặc phân trang không hợp lệ.'),
      500: errorResponse('INTERNAL_ERROR: Lỗi máy chủ.'),
    },
  });

  registry.registerPath({
    method: 'post',
    path: '/api/v1/bookings/{id}/cancel',
    operationId: 'cancelBookingByStaff',
    tags: ['Booking'],
    summary: 'Manager (rạp mình) hoặc admin hủy hộ khách theo chính sách',
    security: [{ BearerAuth: [] }],
    request: {
      params: cancelBookingParamsSchema.shape.params,
      body: {
        required: false,
        content: jsonContent(staffCancelBookingBodySchema),
      },
    },
    responses: {
      200: {
        description: 'Hủy hộ khách thành công.',
        headers: noStoreHeader,
        content: jsonContent(cancelBookingResponseSchema),
      },
      401: errorResponse('UNAUTHENTICATED: Chưa đăng nhập.'),
      403: errorResponse('FORBIDDEN: Chỉ dành cho manager hoặc admin.'),
      404: errorResponse('NOT_FOUND: Không tìm thấy hoặc ngoài phạm vi cụm rạp.'),
      409: errorResponse(
        'INVALID_STATE: Trạng thái đặt chỗ đã thay đổi so với expectedStatus; hoặc CANCELLATION_NOT_ALLOWED: Dưới 4 giờ trước giờ chiếu, đã soát vé hoặc trạng thái không hợp lệ.',
      ),
      422: errorResponse('VALIDATION_ERROR: Mã đặt chỗ hoặc expectedStatus không hợp lệ.'),
      500: errorResponse('INTERNAL_ERROR: Lỗi máy chủ.'),
    },
  });
}
