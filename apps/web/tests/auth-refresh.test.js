import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch, refreshAccessToken } from '@/lib/api';
import { getAccessToken, setAccessToken, clearAccessToken } from '@/lib/auth';
import { clearGuestToken } from '@/lib/guest-token';

beforeEach(() => {
  clearAccessToken();
  clearGuestToken();
  vi.stubGlobal('fetch', vi.fn());
});

afterEach(() => {
  clearAccessToken();
  clearGuestToken();
  vi.unstubAllGlobals();
});

describe('Làm mới access token', () => {
  it('gộp các lời gọi đồng thời và lưu token mới', async () => {
    fetch.mockResolvedValueOnce(Response.json({ data: { accessToken: 'test-only-new-token' } }));

    const first = refreshAccessToken();
    const second = refreshAccessToken();

    expect(first).toBe(second);

    await expect(Promise.all([first, second])).resolves.toEqual([
      'test-only-new-token',
      'test-only-new-token',
    ]);

    expect(getAccessToken()).toBe('test-only-new-token');
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/auth/refresh',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
      }),
    );
  });

  it.each(['logout', 'login'])('bỏ response refresh cũ sau thao tác %s', async (action) => {
    setAccessToken('test-only-old-token');

    let finishRequest;

    fetch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishRequest = resolve;
        }),
    );

    const pending = refreshAccessToken();

    if (action === 'logout') {
      clearAccessToken();
    } else {
      setAccessToken('test-only-new-login');
    }

    finishRequest(Response.json({ data: { accessToken: 'test-only-stale-token' } }));

    await expect(pending).rejects.toMatchObject({
      name: 'AbortError',
    });

    expect(getAccessToken()).toBe(action === 'logout' ? null : 'test-only-new-login');
  });

  it('xóa access token khi refresh bị từ chối với 401', async () => {
    setAccessToken('test-only-old-token');

    fetch.mockResolvedValueOnce(
      Response.json(
        {
          error: {
            code: 'REFRESH_REUSED',
            message: 'Phiên đăng nhập không còn hợp lệ.',
            details: [],
          },
        },
        { status: 401 },
      ),
    );

    await expect(refreshAccessToken()).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      code: 'REFRESH_REUSED',
    });

    expect(getAccessToken()).toBeNull();
  });

  it('giữ token khi lỗi mạng và cho phép refresh lại', async () => {
    setAccessToken('test-only-old-token');

    fetch
      .mockRejectedValueOnce(new TypeError('test-only-network-error'))
      .mockResolvedValueOnce(Response.json({ data: { accessToken: 'test-only-recovered-token' } }));

    await expect(refreshAccessToken()).rejects.toMatchObject({
      name: 'ApiError',
      status: 0,
    });

    expect(getAccessToken()).toBe('test-only-old-token');

    await expect(refreshAccessToken()).resolves.toBe('test-only-recovered-token');

    expect(getAccessToken()).toBe('test-only-recovered-token');
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('refresh rồi thử lại request bằng token mới', async () => {
    setAccessToken('test-only-old-token');

    fetch
      .mockResolvedValueOnce(
        Response.json(
          { error: { code: 'TOKEN_EXPIRED', message: 'Token đã hết hạn.' } },
          { status: 401 },
        ),
      )
      .mockResolvedValueOnce(
        Response.json({ data: { accessToken: 'test-only-new-token' } }),
      )
      .mockResolvedValueOnce(Response.json({ data: { id: 'test-user' } }));

    await expect(apiFetch('/users/me')).resolves.toEqual({
      data: { id: 'test-user' },
    });

    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/users/me',
      '/api/v1/auth/refresh',
      '/api/v1/users/me',
    ]);

    expect(fetch.mock.calls[0][1].headers.get('Authorization'))
      .toBe('Bearer test-only-old-token');
    expect(fetch.mock.calls[2][1].headers.get('Authorization'))
      .toBe('Bearer test-only-new-token');
  });

  it('dừng và xóa token nếu lần thử lại vẫn bị từ chối', async () => {
    setAccessToken('test-only-old-token');

    const unauthorized = () =>
      Response.json(
        { error: { code: 'INVALID_TOKEN', message: 'Token không hợp lệ.' } },
        { status: 401 },
      );

    fetch
      .mockResolvedValueOnce(unauthorized())
      .mockResolvedValueOnce(
        Response.json({ data: { accessToken: 'test-only-new-token' } }),
      )
      .mockResolvedValueOnce(unauthorized());

    await expect(apiFetch('/users/me')).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      code: 'INVALID_TOKEN',
    });

    expect(fetch).toHaveBeenCalledTimes(3);
    expect(getAccessToken()).toBeNull();
  });
  it.each([
    {
      path: '/auth/login',
      code: 'INVALID_CREDENTIALS',
      json: {
        email: 'test-only@example.com',
        password: 'test-only-password-123',
      },
    },
    {
      path: '/auth/refresh',
      code: 'UNAUTHENTICATED',
    },
    {
      path: '/auth/logout',
      code: 'UNAUTHENTICATED',
    },
  ])('không tự refresh khi $path bị từ chối', async ({ path, code, json }) => {
    fetch.mockResolvedValueOnce(
      Response.json(
        {
          error: {
            code,
            message: 'Thông tin xác thực không hợp lệ.',
            details: [],
          },
        },
        { status: 401 },
      ),
    );

    await expect(
      apiFetch(path, {
        method: 'POST',
        json,
      }),
    ).rejects.toMatchObject({
      name: 'ApiError',
      status: 401,
      code,
    });

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch.mock.calls[0][0]).toBe(`/api/v1${path}`);
  });

  it('refresh cho change-password và giữ nguyên body khi thử lại', async () => {
    setAccessToken('test-only-old-token');

    const json = {
      currentPassword: 'test-only-current-password-123',
      newPassword: 'test-only-new-password-456',
    };

    fetch
      .mockResolvedValueOnce(
        Response.json(
          {
            error: {
              code: 'TOKEN_EXPIRED',
              message: 'Token đã hết hạn.',
              details: [],
            },
          },
          { status: 401 },
        ),
      )
      .mockResolvedValueOnce(
        Response.json({ data: { accessToken: 'test-only-new-token' } }),
      )
      .mockResolvedValueOnce(new Response(null, { status: 204 }));

    await expect(
      apiFetch('/auth/change-password', {
        method: 'POST',
        json,
      }),
    ).resolves.toBeNull();

    expect(fetch.mock.calls.map(([url]) => url)).toEqual([
      '/api/v1/auth/change-password',
      '/api/v1/auth/refresh',
      '/api/v1/auth/change-password',
    ]);

    const firstRequest = fetch.mock.calls[0][1];
    const retriedRequest = fetch.mock.calls[2][1];

    expect(retriedRequest.method).toBe('POST');
    expect(retriedRequest.body).toBe(firstRequest.body);
    expect(JSON.parse(retriedRequest.body)).toEqual(json);
    expect(retriedRequest.headers.get('Authorization'))
      .toBe('Bearer test-only-new-token');
  });
});
