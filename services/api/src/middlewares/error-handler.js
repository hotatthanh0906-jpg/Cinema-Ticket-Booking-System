import { AppError } from '../utils/app-error.js';

export function errorHandler(err, req, res, next) {
  if (res.headersSent) {
    return next(err);
  }

  let error = err;

  if (err?.type === 'entity.parse.failed' && err.status === 400) {
    error = new AppError(
      'BAD_REQUEST',
      400,
      'JSON không đúng cú pháp',
    );
  } else if (err?.type === 'entity.too.large' && err.status === 413) {
    error = new AppError(
      'PAYLOAD_TOO_LARGE',
      413,
      'Dữ liệu gửi lên vượt quá kích thước cho phép',
    );
  }

  const isClientError =
    error instanceof AppError &&
    Number.isInteger(error.status) &&
    error.status >= 400 &&
    error.status < 500;

  const status = isClientError ? error.status : 500;

  if (status === 500) {
    req.log?.error(
      {
        requestId: req.id,
        errorCode: 'INTERNAL_ERROR',
        errorType: error instanceof Error ? error.name : 'UnknownError',
      },
      'Lỗi máy chủ ngoài dự kiến',
    );
  }

  return res.status(status).json({
    error: {
      code: isClientError ? error.code : 'INTERNAL_ERROR',
      message: isClientError ? error.message : 'Đã xảy ra lỗi máy chủ',
      details: isClientError ? error.details : [],
      requestId: req.id,
    },
  });
}