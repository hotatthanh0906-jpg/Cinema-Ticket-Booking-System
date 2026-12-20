import { describe, expect, it } from 'vitest';
import { ApiError, toApiError } from '@/lib/api-error';

describe('Chuyển response lỗi thành ApiError', () => {
  it('giữ đúng status và lỗi từng trường của response 422', () => {
    const response = new Response(null, { status: 422 });
    const payload = {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Dữ liệu không hợp lệ.',
        details: [
          { field: 'email', message: 'Email không đúng định dạng.' },
        ],
        requestId: 'test-request-body',
      },
    };

    const error = toApiError(response, payload);

    expect(error).toBeInstanceOf(Error);
    expect(error).toBeInstanceOf(ApiError);
    expect(error).toMatchObject({
      name: 'ApiError',
      status: 422,
      code: 'VALIDATION_ERROR',
      message: 'Dữ liệu không hợp lệ.',
      details: payload.error.details,
      requestId: 'test-request-body',
    });
  });

  it('lấy requestId từ header khi body thiếu', () => {
    const response = new Response(null, {
      status: 404,
      headers: { 'X-Request-Id': 'test-request-header' },
    });

    const error = toApiError(response, {
      error: { code: 'NOT_FOUND', message: 'Không tìm thấy.' },
    });

    expect(error.requestId).toBe('test-request-header');
  });

  it('ưu tiên requestId trong body nếu cả hai nơi đều có', () => {
    const response = new Response(null, {
      status: 404,
      headers: { 'X-Request-Id': 'test-request-header' },
    });

    const error = toApiError(response, {
      error: {
        code: 'NOT_FOUND',
        message: 'Không tìm thấy.',
        requestId: 'test-request-body',
      },
    });

    expect(error.requestId).toBe('test-request-body');
  });

  it.each([
    null,
    '<html>Bad Gateway</html>',
    {},
    {
      error: {
        code: 123,
        message: '   ',
        details: {},
        requestId: 456,
      },
    },
  ])('dùng giá trị dự phòng khi body không hợp lệ: %j', (payload) => {
    const response = new Response(null, { status: 502 });
    const error = toApiError(response, payload);

    expect(error).toMatchObject({
      status: 502,
      code: null,
      message: 'Không thể thực hiện yêu cầu. Vui lòng thử lại.',
      details: [],
      requestId: null,
    });
  });

  it('loại phần tử details sai cấu trúc', () => {
    const response = new Response(null, { status: 422 });

    const error = toApiError(response, {
      error: {
        details: [
          null,
          { field: 'email' },
          { field: 123, message: 'Không hợp lệ.' },
          { field: 'email', message: 'Email không hợp lệ.' },
        ],
      },
    });

    expect(error.details).toEqual([
      { field: 'email', message: 'Email không hợp lệ.' },
    ]);
  });

  it('không sửa dữ liệu gốc khi thay đổi details của lỗi', () => {
    const response = new Response(null, { status: 422 });
    const payload = {
      error: {
        details: [
          { field: 'email', message: 'Thông báo gốc.' },
        ],
      },
    };

    const error = toApiError(response, payload);
    error.details[0].message = 'Thông báo đã đổi.';

    expect(payload.error.details[0].message).toBe('Thông báo gốc.');
  });
});