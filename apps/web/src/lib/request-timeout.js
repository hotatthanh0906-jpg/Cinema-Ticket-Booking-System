import { ApiError } from '@/lib/api-error';

export const REQUEST_TIMEOUT_MS = 15_000;

// Keep the deadline active while reading the body, not only until headers arrive.
export async function withRequestTimeout(operation, signal, timeoutMs = REQUEST_TIMEOUT_MS) {
  signal?.throwIfAborted();

  const controller = new AbortController();
  const forwardAbort = () => controller.abort(signal.reason);
  signal?.addEventListener('abort', forwardAbort, { once: true });

  let rejectAbort;
  const canceled = new Promise((_, reject) => {
    rejectAbort = () => reject(controller.signal.reason);
    controller.signal.addEventListener('abort', rejectAbort, { once: true });
  });
  const timer = setTimeout(() => {
    controller.abort(new ApiError({ message: 'Yêu cầu quá thời gian chờ. Vui lòng thử lại.' }));
  }, timeoutMs);

  try {
    return await Promise.race([operation(controller.signal), canceled]);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', forwardAbort);
    controller.signal.removeEventListener('abort', rejectAbort);
  }
}
