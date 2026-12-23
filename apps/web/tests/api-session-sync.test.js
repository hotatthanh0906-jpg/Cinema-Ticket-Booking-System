import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch, refreshAccessToken } from '@/lib/api';
import { getAccessToken, getAuthVersion, setAccessToken, clearAccessToken } from '@/lib/auth';
import { getAuthSyncRuntime, disposeAuthSyncRuntime } from '@/lib/auth-sync-runtime';
import { readAuthSyncState, writeAuthSyncState } from '@/lib/auth-sync-state';
import { createRefreshCoordinator } from '@/lib/auth-refresh-coordinator';
import { installAuthSyncEnvironment, deferred } from './helpers/auth-sync-environment';

let environment;
const peers = [];
const tokenResponse = (token = 'test-only-refreshed') =>
  Response.json({ data: { accessToken: token } });

beforeEach(() => {
  disposeAuthSyncRuntime();
  localStorage.removeItem('cinema.auth.sync');
  clearAccessToken();
  environment = installAuthSyncEnvironment();
  vi.stubGlobal('fetch', vi.fn());
  writeAuthSyncState({ sessionId: 'test-session-a', refreshId: null });
});

afterEach(() => {
  vi.restoreAllMocks();
  disposeAuthSyncRuntime();
  for (const peer of peers.splice(0)) peer.close();
  localStorage.removeItem('cinema.auth.sync');
  clearAccessToken();
  vi.unstubAllGlobals();
});

describe('API và bộ điều phối phiên', () => {
  it.each(['/auth/logout', '/auth/change-password', '/auth/reset-password'])(
    '%s đợi refresh hoàn tất và xóa token cũ',
    async (path) => {
      setAccessToken('test-only-old');
      const started = deferred();
      const response = deferred();
      fetch.mockImplementation(async (url) => {
        if (url.endsWith('/refresh')) {
          started.resolve();
          return response.promise;
        }
        return new Response(null, { status: 204 });
      });

      const refreshing = refreshAccessToken();
      const settledRefresh = Promise.allSettled([refreshing]);
      await started.promise;
      const endingSession = apiFetch(path, { method: 'POST' });
      expect(fetch).toHaveBeenCalledTimes(1);
      response.resolve(tokenResponse());
      await endingSession;
      await settledRefresh;
      expect(getAccessToken()).toBeNull();
      expect(fetch.mock.calls.map(([url]) => url)).toEqual([
        '/api/v1/auth/refresh',
        `/api/v1${path}`,
      ]);
      expect(readAuthSyncState().sessionId).not.toBe('test-session-a');
    },
  );

  it('đăng nhập sau refresh giữ token tài khoản mới', async () => {
    setAccessToken('test-only-old');
    const started = deferred();
    const response = deferred();
    fetch.mockImplementation(async (url) => {
      if (url.endsWith('/refresh')) {
        started.resolve();
        return response.promise;
      }
      return tokenResponse('test-only-new-login');
    });
    const refreshing = Promise.allSettled([refreshAccessToken()]);
    await started.promise;
    const login = apiFetch('/auth/login', {
      method: 'POST',
      json: {
        email: 'test-only@example.com',
        password: 'test-only-password-123',
      },
    });
    response.resolve(tokenResponse());
    await login;
    await refreshing;
    expect(getAccessToken()).toBe('test-only-new-login');
  });

  it('hai bộ điều phối dùng một response refresh qua kênh thật của ứng dụng', async () => {
    const started = deferred();
    const response = deferred();
    fetch.mockImplementation(() => {
      started.resolve();
      return response.promise;
    });
    const peer = createRefreshCoordinator();
    peers.push(peer);
    const first = refreshAccessToken();
    await started.promise;
    const peerNetwork = vi.fn().mockResolvedValue('test-only-unexpected');
    const second = peer.refresh(peerNetwork);
    response.resolve(tokenResponse());
    await expect(Promise.all([first, second])).resolves.toEqual([
      'test-only-refreshed',
      'test-only-refreshed',
    ]);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(peerNetwork).not.toHaveBeenCalled();
  });

  it('lời gọi trực tiếp endpoint refresh cũng tham gia gộp yêu cầu', async () => {
    fetch.mockResolvedValue(tokenResponse());
    await expect(
      Promise.all([refreshAccessToken(), apiFetch('/auth/refresh', { method: 'POST' })]),
    ).resolves.toEqual(['test-only-refreshed', { data: { accessToken: 'test-only-refreshed' } }]);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each(['headers', 'body'])(
    'loại dữ liệu cũ khi tab khác đổi phiên trong lúc chờ %s',
    async (phase) => {
      setAccessToken('test-only-old');
      const started = deferred();
      const finish = deferred();
      fetch.mockImplementation(() => {
        started.resolve();
        return phase === 'headers'
          ? finish.promise
          : {
              status: 200,
              ok: true,
              headers: new Headers(),
              json: () => finish.promise,
            };
      });
      const pending = apiFetch('/users/me');
      const rejected = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
      await started.promise;
      await Promise.resolve();
      writeAuthSyncState({ sessionId: 'test-session-b', refreshId: null });
      finish.resolve(
        phase === 'headers'
          ? Response.json({ data: { fullName: 'Old user' } })
          : { data: { fullName: 'Old user' } },
      );
      await rejected;
      expect(getAccessToken()).toBeNull();
    },
  );

  it('giữ phiên nếu đăng nhập bị từ chối', async () => {
    setAccessToken('test-only-existing');
    const version = getAuthVersion();
    fetch.mockResolvedValue(
      Response.json(
        {
          error: {
            code: 'INVALID_CREDENTIALS',
            message: 'Thông tin đăng nhập không hợp lệ.',
          },
        },
        { status: 401 },
      ),
    );
    await expect(apiFetch('/auth/login', { method: 'POST' })).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
    });
    expect(getAuthVersion()).toBe(version);
    expect(getAccessToken()).toBe('test-only-existing');
    expect(readAuthSyncState().sessionId).toBe('test-session-a');
  });

  it('xóa token cũ nếu đăng nhập trả payload hỏng', async () => {
    setAccessToken('test-only-existing');
    fetch.mockResolvedValue(Response.json({ data: {} }));
    await expect(apiFetch('/auth/login', { method: 'POST' })).rejects.toMatchObject({
      name: 'ApiError',
    });
    expect(getAccessToken()).toBeNull();
  });

  it('đóng runtime đang refresh không cho response muộn ghi token', async () => {
    const started = deferred();
    const response = deferred();
    fetch.mockImplementation(() => {
      started.resolve();
      return response.promise;
    });
    const rejected = expect(refreshAccessToken()).rejects.toMatchObject({ name: 'AbortError' });
    await started.promise;
    disposeAuthSyncRuntime();
    response.resolve(tokenResponse());
    await rejected;
    expect(getAccessToken()).toBeNull();
    expect(environment.channels.size).toBe(0);
  });

  it('từ chối an toàn nếu localStorage bị chặn, không lộ lỗi nội bộ', async () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new DOMException('test-only-private-browser-detail', 'SecurityError');
    });
    await expect(apiFetch('/users/me')).rejects.toMatchObject({
      name: 'ApiError',
      message: 'Không thể khởi tạo đồng bộ phiên đăng nhập.',
    });
    expect(fetch).not.toHaveBeenCalled();
    expect(environment.channels.size).toBe(0);
  });

  it('hết quota khi ghi metadata xóa token cũ và trả lỗi đã chuẩn hóa', async () => {
    setAccessToken('test-only-existing');
    getAuthSyncRuntime();
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('test-only-internal-quota', 'QuotaExceededError');
    });
    fetch.mockResolvedValue(new Response(null, { status: 204 }));
    await expect(apiFetch('/auth/logout', { method: 'POST' })).rejects.toMatchObject({
      name: 'ApiError',
      message: 'Không thể đồng bộ phiên trên trình duyệt.',
    });
    expect(getAccessToken()).toBeNull();
  });
});
