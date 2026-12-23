import { describe, expect, it, vi } from 'vitest';
import { createRefreshCookie } from '../../src/utils/refresh-cookie.js';

describe('refresh cookie', () => {
  const expiresAt = new Date('2030-01-08T00:00:00Z');
  it.each([true, false])('đặt cookie với secure=%s và đúng hạn', (cookieSecure) => {
    const res = { cookie: vi.fn() };
    createRefreshCookie({ cookieSecure }).setRefreshCookie(res, {
      token: 'test-only-token',
      expiresAt,
    });
    expect(res.cookie).toHaveBeenCalledWith('refresh_token', 'test-only-token', {
      httpOnly: true,
      secure: cookieSecure,
      sameSite: 'strict',
      path: '/api/v1/auth',
      expires: expiresAt,
    });
  });
  it.each([true, false])('xóa cookie đúng Path/cờ, secure=%s', (cookieSecure) => {
    const res = { clearCookie: vi.fn() };
    createRefreshCookie({ cookieSecure }).clearRefreshCookie(res);
    expect(res.clearCookie).toHaveBeenCalledWith('refresh_token', {
      httpOnly: true,
      secure: cookieSecure,
      sameSite: 'strict',
      path: '/api/v1/auth',
    });
  });
  it.each(['httpOnly', 'secure', 'sameSite', 'path'])(
    'đặt và xóa thống nhất thuộc tính %s',
    (key) => {
      const res = { cookie: vi.fn(), clearCookie: vi.fn() };
      const cookies = createRefreshCookie({ cookieSecure: true });
      cookies.setRefreshCookie(res, { token: 'test-only-token', expiresAt });
      cookies.clearRefreshCookie(res);
      expect(res.cookie.mock.calls[0][2][key]).toEqual(res.clearCookie.mock.calls[0][1][key]);
      expect(res.clearCookie.mock.calls[0][1]).not.toHaveProperty('expires');
      expect(res.clearCookie.mock.calls[0][1]).not.toHaveProperty('maxAge');
    },
  );
});
