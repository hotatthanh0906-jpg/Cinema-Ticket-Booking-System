const LOCK_NAME = 'cinema.auth.session';

export function withAuthLock(callback) {
  const locks = globalThis.navigator?.locks;

  if (typeof locks?.request !== 'function') {
    return Promise.resolve().then(() => callback());
  }

  const controller = new AbortController();
  const timer = setTimeout(() => {
    controller.abort(new ApiError({ message: 'Chờ đồng bộ phiên quá lâu. Vui lòng thử lại.' }));
  }, REQUEST_TIMEOUT_MS);

  return locks
    .request(LOCK_NAME, { mode: 'exclusive', signal: controller.signal }, () => callback())
    .finally(() => clearTimeout(timer));
}
import { ApiError } from '@/lib/api-error';
import { REQUEST_TIMEOUT_MS } from '@/lib/request-timeout';
