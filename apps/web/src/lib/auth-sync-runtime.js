import { ApiError } from '@/lib/api-error';
import { clearAccessToken, getAccessToken } from '@/lib/auth';
import { createRefreshCoordinator } from '@/lib/auth-refresh-coordinator';

let runtime = null;

function createRuntime() {
  let coordinator;
  let knownSessionId;
  let closed = false;

  try {
    coordinator = createRefreshCoordinator();
    knownSessionId = coordinator.getSessionId();
  } catch {
    coordinator?.close();

    throw new ApiError({
      message: 'Không thể khởi tạo đồng bộ phiên đăng nhập.',
    });
  }

  function synchronize(cancelCurrent = false) {
    const nextSessionId = coordinator.getSessionId();

    if (knownSessionId === null) {
      knownSessionId = nextSessionId;
      return nextSessionId;
    }

    if (nextSessionId === knownSessionId) {
      return nextSessionId;
    }

    knownSessionId = nextSessionId;
    coordinator.reset();
    clearAccessToken();

    if (cancelCurrent) {
      throw new DOMException('Phiên đăng nhập đã thay đổi.', 'AbortError');
    }

    return nextSessionId;
  }

  function handleStorage(event) {
    if (closed) {
      return;
    }

    try {
      if (event.storageArea === globalThis.localStorage) {
        synchronize();
      }
    } catch {
      coordinator.reset();
      clearAccessToken();
    }
  }

  window.addEventListener('storage', handleStorage);

  function handleFailure(error) {
    if (error instanceof ApiError || error?.name === 'AbortError') throw error;
    coordinator.reset();
    if (getAccessToken() !== null) clearAccessToken();
    throw new ApiError({ message: 'Không thể đồng bộ phiên trên trình duyệt.' });
  }

  return {
    getSessionId() {
      try {
        return synchronize(true);
      } catch (error) {
        return handleFailure(error);
      }
    },

    assertSession(sessionId) {
      coordinator.assertSession(sessionId);
    },

    refresh(network, onToken = () => {}) {
      synchronize(true);
      return coordinator
        .refresh(network, (token, sessionId) => {
          coordinator.assertSession(sessionId);
          knownSessionId = sessionId;
          onToken(token);
        })
        .catch(handleFailure);
    },

    runSessionOperation(operation, onSuccess = () => {}) {
      synchronize(true);
      return coordinator
        .runSessionOperation(operation, (response, sessionId) => {
          coordinator.assertSession(sessionId);
          knownSessionId = sessionId;
          onSuccess(response, sessionId);
        })
        .catch(handleFailure);
    },

    close() {
      if (closed) {
        return;
      }

      closed = true;
      window.removeEventListener('storage', handleStorage);
      coordinator.close();
    },
  };
}

export function getAuthSyncRuntime() {
  if (
    typeof window === 'undefined' ||
    globalThis.isSecureContext !== true ||
    typeof globalThis.navigator?.locks?.request !== 'function' ||
    typeof globalThis.BroadcastChannel !== 'function' ||
    typeof globalThis.crypto?.randomUUID !== 'function'
  ) {
    return null;
  }

  if (!runtime) {
    runtime = createRuntime();
  }

  return runtime;
}

export function disposeAuthSyncRuntime() {
  const previous = runtime;
  runtime = null;
  previous?.close();
}
