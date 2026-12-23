export class ApiError extends Error {
  constructor({
    status = 0,
    code = null,
    message = 'Không thể thực hiện yêu cầu. Vui lòng thử lại.',
    details = [],
    requestId = null,
  } = {}) {
    super(message);

    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = Array.isArray(details) ? details : [];
    this.requestId = requestId;
  }
}

function nonEmptyString(value) {
  return typeof value === 'string' && value.trim() !== '' ? value : null;
}

export function toApiError(response, payload) {
  const error = payload?.error;

  const details = Array.isArray(error?.details)
    ? error.details
        .filter(
          (detail) => typeof detail?.field === 'string' && typeof detail?.message === 'string',
        )
        .map(({ field, message, seatId }) => ({
          field,
          message,
          ...(typeof seatId === 'string' ? { seatId } : {}),
        }))
    : [];

  return new ApiError({
    status: response.status,
    code: nonEmptyString(error?.code),
    message: nonEmptyString(error?.message) ?? undefined,
    details,
    requestId:
      nonEmptyString(error?.requestId) ?? nonEmptyString(response.headers.get('X-Request-Id')),
  });
}
