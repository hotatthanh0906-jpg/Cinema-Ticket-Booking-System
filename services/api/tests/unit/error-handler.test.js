import { describe, expect, it, vi } from 'vitest';
import { errorHandler } from '../../src/middlewares/error-handler.js';
import { AppError } from '../../src/utils/app-error.js';

function runErrorHandler(error, headersSent = false) {
  const req = { id: 'test-request-id' };
  const res = {
    headersSent,
    status: vi.fn().mockReturnThis(),
    json: vi.fn().mockReturnThis(),
  };
  const next = vi.fn();

  errorHandler(error, req, res, next);

  return { res, next };
}

describe('errorHandler', () => {
  it('trả lỗi nghiệp vụ đúng định dạng', () => {
    const error = new AppError(
      'EMAIL_TAKEN',
      409,
      'Email đã được sử dụng',
    );

    const { res, next } = runErrorHandler(error);

    expect(res.status).toHaveBeenCalledWith(409);
    expect(res.json).toHaveBeenCalledWith({
      error: {
        code: 'EMAIL_TAKEN',
        message: 'Email đã được sử dụng',
        details: [],
        requestId: 'test-request-id',
      },
    });
    expect(next).not.toHaveBeenCalled();
  });

  it('giữ lại chi tiết lỗi từng trường', () => {
    const details = [
      { field: 'email', message: 'Email không đúng định dạng' },
    ];

    const error = new AppError(
      'VALIDATION_ERROR',
      422,
      'Dữ liệu không hợp lệ',
      details,
    );

    const { res } = runErrorHandler(error);

    expect(res.status).toHaveBeenCalledWith(422);
    expect(res.json).toHaveBeenCalledWith({
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Dữ liệu không hợp lệ',
        details,
        requestId: 'test-request-id',
      },
    });
  });

  it.each([
    ['lỗi JavaScript', new Error('Thông tin chẩn đoán nội bộ')],
    [
      'AppError 500',
      new AppError('INTERNAL_ERROR', 500, 'Thông tin chẩn đoán nội bộ'),
    ],
    [
      'object lỗi có status nhưng không phải AppError',
      { status: 403, code: 'FORBIDDEN', message: 'Thông tin nội bộ' },
    ],
    [
      'AppError có status ngoài khoảng lỗi',
      new AppError('VALIDATION_ERROR', 200, 'Status không hợp lệ'),
    ],
    [
      'AppError có status không nguyên',
      new AppError('VALIDATION_ERROR', 422.5, 'Status không hợp lệ'),
    ],
  ])('che thông tin nội bộ khi gặp %s', (_name, error) => {
    const { res, next } = runErrorHandler(error);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.json).toHaveBeenCalledWith({
      error: {
        code: 'INTERNAL_ERROR',
        message: 'Đã xảy ra lỗi máy chủ',
        details: [],
        requestId: 'test-request-id',
      },
    });
    expect(next).not.toHaveBeenCalled();
  });

  it('chuyển tiếp lỗi nếu response đã gửi header', () => {
    const error = new Error('Lỗi khi đang gửi response');
    const { res, next } = runErrorHandler(error, true);

    expect(next).toHaveBeenCalledTimes(1);
    expect(next).toHaveBeenCalledWith(error);
    expect(res.status).not.toHaveBeenCalled();
    expect(res.json).not.toHaveBeenCalled();
  });
});

  it.each([
    [
      'entity.parse.failed',
      400,
      'BAD_REQUEST',
      'JSON không đúng cú pháp',
    ],
    [
      'entity.too.large',
      413,
      'PAYLOAD_TOO_LARGE',
      'Dữ liệu gửi lên vượt quá kích thước cho phép',
    ],
  ])('chuẩn hóa lỗi %s', (type, status, code, message) => {
    const error = Object.assign(
      new Error('Thông tin kỹ thuật nội bộ'),
      {
        type,
        status,
        body: 'Nội dung request mẫu',
      },
    );

    const { res, next } = runErrorHandler(error);

    expect(res.status).toHaveBeenCalledWith(status);
    expect(res.json).toHaveBeenCalledWith({
      error: {
        code,
        message,
        details: [],
        requestId: 'test-request-id',
      },
    });
    expect(next).not.toHaveBeenCalled();
  });