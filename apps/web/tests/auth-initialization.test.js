import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { initializeAuth } from '@/lib/api';
import {
  getAccessToken,
  getAuthVersion,
  setAccessToken,
  clearAccessToken,
} from '@/lib/auth';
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

describe('Khởi tạo phiên đăng nhập', () => {
  it('gộp lời gọi khởi tạo và nhận token từ refresh', async () => {
    const previousVersion = getAuthVersion();

    fetch.mockResolvedValueOnce(
      Response.json({ data: { accessToken: 'test-only-restored-token' } }),
    );

    const first = initializeAuth();
    const second = initializeAuth();

    expect(first).toBe(second);

    await expect(Promise.all([first, second])).resolves.toEqual([
      'test-only-restored-token',
      'test-only-restored-token',
    ]);

    expect(getAccessToken()).toBe('test-only-restored-token');
    expect(getAuthVersion()).not.toBe(previousVersion);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/auth/refresh',
      expect.objectContaining({
        method: 'POST',
        credentials: 'include',
      }),
    );
  });

  it('dùng token hiện có mà không gọi refresh', async () => {
    setAccessToken('test-only-existing-token');

    await expect(initializeAuth()).resolves.toBe('test-only-existing-token');

    expect(fetch).not.toHaveBeenCalled();
  });

  it('trả null khi không còn phiên refresh hợp lệ', async () => {
    fetch.mockResolvedValueOnce(
      Response.json(
        {
          error: {
            code: 'UNAUTHENTICATED',
            message: 'Bạn chưa đăng nhập.',
            details: [],
          },
        },
        { status: 401 },
      ),
    );

    await expect(initializeAuth()).resolves.toBeNull();

    expect(getAccessToken()).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('báo lỗi mạng và cho phép khởi tạo lại', async () => {
    fetch
      .mockRejectedValueOnce(new TypeError('test-only-network-error'))
      .mockResolvedValueOnce(
        Response.json({ data: { accessToken: 'test-only-recovered-token' } }),
      );

    await expect(initializeAuth()).rejects.toMatchObject({
      name: 'ApiError',
      status: 0,
    });

    await expect(initializeAuth()).resolves.toBe('test-only-recovered-token');

    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it('không khôi phục phiên sau khi người dùng đã đăng xuất', async () => {
    let finishRequest;

    fetch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishRequest = resolve;
        }),
    );

    const pending = initializeAuth();

    clearAccessToken();

    finishRequest(
      Response.json({ data: { accessToken: 'test-only-stale-token' } }),
    );

    await expect(pending).rejects.toMatchObject({
      name: 'AbortError',
    });

    expect(getAccessToken()).toBeNull();
  });
});