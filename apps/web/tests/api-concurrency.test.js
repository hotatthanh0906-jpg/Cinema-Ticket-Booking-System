import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '@/lib/api';
import { getAccessToken, setAccessToken, clearAccessToken } from '@/lib/auth';
import { clearGuestToken } from '@/lib/guest-token';

function createDeferred() {
  let resolve;

  const promise = new Promise((done) => {
    resolve = done;
  });

  return { promise, resolve };
}

function expiredResponse() {
  return Response.json(
    {
      error: {
        code: 'TOKEN_EXPIRED',
        message: 'Token đã hết hạn.',
        details: [],
      },
    },
    { status: 401 },
  );
}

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

describe('Các request cùng cần refresh', () => {
  it('chỉ refresh một lần cho hai request cùng nhận 401', async () => {
    setAccessToken('test-only-old-token');

    fetch.mockImplementation(async (url, options) => {
      if (url === '/api/v1/auth/refresh') {
        return Response.json({
          data: { accessToken: 'test-only-new-token' },
        });
      }

      if (options.headers.get('Authorization') === 'Bearer test-only-old-token') {
        return expiredResponse();
      }

      return Response.json({ data: { id: 'test-user' } });
    });

    const results = await Promise.all([
      apiFetch('/users/me'),
      apiFetch('/users/me'),
    ]);

    expect(results).toEqual([
      { data: { id: 'test-user' } },
      { data: { id: 'test-user' } },
    ]);

    const refreshCalls = fetch.mock.calls.filter(
      ([url]) => url === '/api/v1/auth/refresh',
    );

    expect(refreshCalls).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(5);
  });

  it('hủy một request đang chờ và vẫn hoàn thành request còn lại', async () => {
    setAccessToken('test-only-old-token');

    const refreshStarted = createDeferred();
    const refreshResponse = createDeferred();

    fetch.mockImplementation(async (url, options) => {
      if (url === '/api/v1/auth/refresh') {
        refreshStarted.resolve();
        return refreshResponse.promise;
      }

      if (options.headers.get('Authorization') === 'Bearer test-only-old-token') {
        return expiredResponse();
      }

      return Response.json({ data: { id: 'test-user' } });
    });

    const controller = new AbortController();

    const canceledRequest = apiFetch('/users/me', {
      signal: controller.signal,
    });
    const activeRequest = apiFetch('/users/me');

    const cancellation = expect(canceledRequest).rejects.toMatchObject({
      name: 'AbortError',
    });

    await refreshStarted.promise;
    controller.abort();

    await cancellation;

    expect(getAccessToken()).toBe('test-only-old-token');

    refreshResponse.resolve(
      Response.json({
        data: { accessToken: 'test-only-new-token' },
      }),
    );

    await expect(activeRequest).resolves.toEqual({
      data: { id: 'test-user' },
    });

    expect(getAccessToken()).toBe('test-only-new-token');

    const refreshCalls = fetch.mock.calls.filter(
      ([url]) => url === '/api/v1/auth/refresh',
    );

    expect(refreshCalls).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(4);
  });
});