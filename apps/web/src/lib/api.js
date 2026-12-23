import { ApiError, toApiError } from '@/lib/api-error';
import { getAccessToken, getAuthVersion, setAccessToken, clearAccessToken } from '@/lib/auth';
import { getGuestToken } from '@/lib/guest-token';
import { getAuthSyncRuntime, disposeAuthSyncRuntime } from '@/lib/auth-sync-runtime';
import { withRequestTimeout } from '@/lib/request-timeout';

let refreshRequest = null;
let authInitializationRequest = null;

function buildApiPath(path) {
  if (typeof path !== 'string' || !path.startsWith('/') || path.startsWith('//')) {
    throw new TypeError('Đường dẫn API phải bắt đầu bằng một dấu /.');
  }

  const url = new URL(`/api/v1${path}`, window.location.origin);

  if (url.origin !== window.location.origin || !url.pathname.startsWith('/api/v1/') || url.hash) {
    throw new TypeError('Đường dẫn API không hợp lệ.');
  }

  return `${url.pathname}${url.search}`;
}

function assertAuthVersion(version) {
  if (getAuthVersion() !== version) {
    throw new DOMException('Phiên đăng nhập đã thay đổi.', 'AbortError');
  }
}

export async function apiFetch(path, options = {}) {
  const apiPath = buildApiPath(path);
  if (
    apiPath.split('?')[0] === '/api/v1/auth/refresh' &&
    (options.method ?? 'GET').toUpperCase() === 'POST'
  ) {
    const accessToken = await waitForRefresh(options.signal);
    return { data: { accessToken } };
  }

  return requestApi(path, options);
}

async function waitForRefresh(signal) {
  signal?.throwIfAborted();

  if (!signal) {
    return refreshAccessToken();
  }

  let onAbort;

  const canceled = new Promise((_, reject) => {
    onAbort = () => reject(signal.reason);
    signal.addEventListener('abort', onAbort, { once: true });
  });

  try {
    return await Promise.race([refreshAccessToken(), canceled]);
  } finally {
    signal.removeEventListener('abort', onAbort);
  }
}

async function requestApi(path, options = {}, allowRefresh = true) {
  const apiPath = buildApiPath(path);
  const sync = getAuthSyncRuntime();
  let sessionId = sync?.getSessionId() ?? null;
  let version = getAuthVersion();
  const { json, ...requestOptions } = options;
  const { signal } = requestOptions;
  const method = (requestOptions.method ?? 'GET').toUpperCase();
  const pathname = apiPath.split('?')[0];

  const changesSession =
    method === 'POST' &&
    [
      '/api/v1/auth/login',
      '/api/v1/auth/logout',
      '/api/v1/auth/change-password',
      '/api/v1/auth/reset-password',
    ].includes(pathname);

  function assertCurrentSession() {
    assertAuthVersion(version);

    if (sync) {
      const currentSessionId = sync.getSessionId();
      if (sessionId !== null || accessToken !== null) {
        sync.assertSession(sessionId);
      } else {
        // Anonymous requests may overlap the first metadata initialization.
        sessionId = currentSessionId;
      }
    }
  }

  signal?.throwIfAborted();

  const headers = new Headers(requestOptions.headers);
  headers.set('Accept', 'application/json');

  const accessToken = getAccessToken();

  if (accessToken) {
    headers.set('Authorization', `Bearer ${accessToken}`);
  }

  let guestToken;
  try {
    guestToken = getGuestToken();
  } catch {
    throw new ApiError({ message: 'Không thể truy cập phiên khách trên trình duyệt.' });
  }

  if (guestToken) {
    headers.set('X-Guest-Token', guestToken);
  }

  let body = requestOptions.body;

  if (json !== undefined) {
    if (body !== undefined && body !== null) {
      throw new TypeError('Chỉ truyền một trong hai tùy chọn json hoặc body.');
    }

    if (method === 'GET' || method === 'HEAD') {
      throw new TypeError('GET và HEAD không được có body JSON.');
    }

    body = JSON.stringify(json);

    if (body === undefined) {
      throw new TypeError('Dữ liệu JSON không hợp lệ.');
    }

    headers.set('Content-Type', 'application/json');
  }

  function sendRequest() {
    assertCurrentSession();
    return withRequestTimeout(async (requestSignal) => {
      let response;
      try {
        response = await fetch(apiPath, {
          ...requestOptions,
          method,
          body,
          headers,
          signal: requestSignal,
          credentials: 'include',
          redirect: 'error',
        });
      } catch (error) {
        if (requestSignal.aborted) throw requestSignal.reason;
        if (error?.name === 'AbortError') throw error;
        throw new ApiError({ message: 'Không thể kết nối máy chủ. Vui lòng thử lại.' });
      }

      requestSignal.throwIfAborted();
      assertCurrentSession();
      const payload =
        response.status === 204
          ? null
          : await response.json().catch((error) => {
              if (requestSignal.aborted) throw requestSignal.reason;
              if (error?.name === 'AbortError') throw error;
              return null;
            });
      requestSignal.throwIfAborted();
      assertCurrentSession();
      return { response, payload };
    }, signal);
  }

  let result;
  function commitSession(response, nextSessionId = null) {
    sessionId = nextSessionId;
    assertAuthVersion(version);
    if (pathname === '/api/v1/auth/login') {
      const token = result.payload?.data?.accessToken;
      if (typeof token !== 'string' || token.trim() === '') {
        clearAccessToken();
        throw new ApiError({
          status: response.status,
          message: 'Phản hồi đăng nhập không hợp lệ.',
        });
      }
      setAccessToken(token);
    } else {
      clearAccessToken();
    }
    version = getAuthVersion();
  }

  if (sync && changesSession) {
    await sync.runSessionOperation(async () => {
      result = await sendRequest();
      return result.response;
    }, commitSession);
  } else {
    result = await sendRequest();
    if (changesSession && result.response.ok) commitSession(result.response);
  }

  const { response, payload } = result;
  assertCurrentSession();
  if (response.status === 204) return null;

  if (!response.ok) {
    const error = toApiError(response, payload);

    const isTokenError =
      error.status === 401 &&
      ['UNAUTHENTICATED', 'TOKEN_EXPIRED', 'INVALID_TOKEN'].includes(error.code);

    const canRefresh =
      allowRefresh &&
      isTokenError &&
      (!pathname.startsWith('/api/v1/auth/') || pathname === '/api/v1/auth/change-password') &&
      !(body instanceof ReadableStream);

    if (!canRefresh) {
      if (!allowRefresh && isTokenError && getAccessToken() === accessToken) {
        clearAccessToken();
      }

      throw error;
    }

    signal?.throwIfAborted();

    if (getAccessToken() === accessToken) {
      await waitForRefresh(signal);
    }

    assertCurrentSession();
    signal?.throwIfAborted();

    return requestApi(
      path,
      {
        ...requestOptions,
        method,
        body,
        headers,
      },
      false,
    );
  }

  if (
    payload === null ||
    typeof payload !== 'object' ||
    Array.isArray(payload) ||
    !Object.hasOwn(payload, 'data')
  ) {
    throw new ApiError({
      status: response.status,
      message: 'Phản hồi từ máy chủ không hợp lệ.',
      requestId: response.headers.get('X-Request-Id') || null,
    });
  }

  return payload;
}

export function refreshAccessToken() {
  const version = getAuthVersion();

  if (refreshRequest?.version === version) {
    return refreshRequest.promise;
  }

  const request = { version, promise: null };

  async function refreshNetwork() {
    assertAuthVersion(version);

    const payload = await requestApi('/auth/refresh', {
      method: 'POST',
    });

    assertAuthVersion(version);

    const token = payload?.data?.accessToken;

    if (typeof token !== 'string' || token.trim() === '') {
      throw new ApiError({
        message: 'Phản hồi làm mới phiên không hợp lệ.',
      });
    }

    return token;
  }

  async function runRefresh() {
    const sync = getAuthSyncRuntime();
    const acceptToken = (token) => {
      assertAuthVersion(version);
      setAccessToken(token, { newSession: false });
    };

    if (sync) {
      return sync.refresh(refreshNetwork, acceptToken);
    }

    const token = await refreshNetwork();
    acceptToken(token);
    return token;
  }

  request.promise = runRefresh()
    .then((token) => {
      getAuthSyncRuntime()?.getSessionId();
      assertAuthVersion(version);

      return token;
    })
    .catch((error) => {
      assertAuthVersion(version);

      if (error instanceof ApiError && error.status === 401 && getAccessToken() !== null) {
        clearAccessToken();
      }

      throw error;
    })
    .finally(() => {
      if (refreshRequest === request) {
        refreshRequest = null;
      }
    });

  refreshRequest = request;
  return request.promise;
}

export function initializeAuth() {
  try {
    getAuthSyncRuntime()?.getSessionId();
  } catch (error) {
    return Promise.reject(error);
  }
  const version = getAuthVersion();

  if (authInitializationRequest?.version === version) {
    return authInitializationRequest.promise;
  }

  const currentToken = getAccessToken();

  if (currentToken !== null) {
    return Promise.resolve(currentToken);
  }

  const request = { version, promise: null };

  request.promise = refreshAccessToken()
    .then((token) => {
      getAuthSyncRuntime()?.getSessionId();
      assertAuthVersion(version);
      setAccessToken(token);
      return token;
    })
    .catch((error) => {
      if (error instanceof ApiError && error.status === 401) {
        return null;
      }

      throw error;
    })
    .finally(() => {
      if (authInitializationRequest === request) {
        authInitializationRequest = null;
      }
    });

  authInitializationRequest = request;
  return request.promise;
}

if (import.meta.hot) {
  import.meta.hot.dispose(disposeAuthSyncRuntime);
}
