import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch } from '@/lib/api';
import { setAccessToken, clearAccessToken } from '@/lib/auth';
import { getGuestToken, setGuestToken, clearGuestToken } from '@/lib/guest-token';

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

describe('apiFetch: gọi HTTP và đọc response', () => {
  it.each([
    [409, 'SEAT_UNAVAILABLE'],
    [422, 'INVALID_SEAT_SELECTION'],
  ])('đưa seatId tới nơi gọi khi API giữ ghế trả %s %s', async (status, code) => {
    const details = [
      { field: 'seatIds', seatId: 'test-seat-a1', message: 'Không thể chọn ghế A1.' },
    ];
    fetch.mockResolvedValueOnce(
      Response.json(
        {
          error: {
            code,
            message: 'Lựa chọn ghế không hợp lệ.',
            details,
            requestId: 'test-seat-request',
          },
        },
        { status },
      ),
    );
    await expect(
      apiFetch('/showtimes/test-showtime/holds', {
        method: 'POST',
        json: { seatIds: ['test-seat-a1'] },
      }),
    ).rejects.toMatchObject({ status, code, details, requestId: 'test-seat-request' });
  });

  it('giữ danh tính guest qua đăng nhập và đăng xuất, tách khỏi access token', async () => {
    setGuestToken('test-only-guest');
    fetch.mockResolvedValueOnce(Response.json({ data: { accessToken: 'test-only-customer' } }));
    await apiFetch('/auth/login', {
      method: 'POST',
      json: {
        email: 'test@example.test',
        password: 'TestOnly123',
      },
    });
    expect(getGuestToken()).toBe('test-only-guest');

    fetch.mockResolvedValueOnce(Response.json({ data: { id: 'test-only-profile' } }));
    await apiFetch('/users/me');
    const authenticatedHeaders = fetch.mock.calls.at(-1)[1].headers;
    expect(authenticatedHeaders.get('Authorization')).toBe('Bearer test-only-customer');
    expect(authenticatedHeaders.get('X-Guest-Token')).toBe('test-only-guest');

    fetch.mockResolvedValueOnce(new Response(null, { status: 204 }));
    await apiFetch('/auth/logout', { method: 'POST' });
    expect(getGuestToken()).toBe('test-only-guest');
    fetch.mockResolvedValueOnce(Response.json({ data: [] }));
    await apiFetch('/movies');
    const guestHeaders = fetch.mock.calls.at(-1)[1].headers;
    expect(guestHeaders.has('Authorization')).toBe(false);
    expect(guestHeaders.get('X-Guest-Token')).toBe('test-only-guest');
  });

  it('gọi đúng URL tương đối và giữ dữ liệu phân trang', async () => {
    const payload = {
      data: [{ id: 'test-movie', title: 'Phim thử nghiệm' }],
      meta: {
        page: 2,
        pageSize: 20,
        total: 21,
        totalPages: 2,
      },
    };

    fetch.mockResolvedValueOnce(Response.json(payload));

    await expect(apiFetch('/movies?page=2')).resolves.toEqual(payload);

    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/movies?page=2',
      expect.objectContaining({
        credentials: 'include',
        redirect: 'error',
      }),
    );
  });

  it('trả null khi response là 204', async () => {
    fetch.mockResolvedValueOnce(new Response(null, { status: 204 }));

    await expect(apiFetch('/auth/logout', { method: 'POST' })).resolves.toBeNull();

    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/auth/logout',
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('chuyển lỗi HTTP 422 thành ApiError', async () => {
    const payload = {
      error: {
        code: 'VALIDATION_ERROR',
        message: 'Dữ liệu không hợp lệ.',
        details: [{ field: 'page', message: 'Trang phải lớn hơn hoặc bằng 1.' }],
        requestId: 'test-request-422',
      },
    };

    fetch.mockResolvedValueOnce(Response.json(payload, { status: 422 }));

    await expect(apiFetch('/movies?page=0')).rejects.toMatchObject({
      name: 'ApiError',
      status: 422,
      code: 'VALIDATION_ERROR',
      message: payload.error.message,
      details: payload.error.details,
      requestId: 'test-request-422',
    });
  });

  it('gửi JSON với đúng method và Content-Type', async () => {
    const json = { token: 'test-only-verification-token' };

    fetch.mockResolvedValueOnce(new Response(null, { status: 204 }));

    await apiFetch('/auth/verify-email', {
      method: 'POST',
      json,
    });

    const [url, requestOptions] = fetch.mock.calls[0];

    expect(url).toBe('/api/v1/auth/verify-email');
    expect(requestOptions.method).toBe('POST');
    expect(requestOptions.headers.get('Content-Type')).toBe('application/json');
    expect(JSON.parse(requestOptions.body)).toEqual(json);
    expect(requestOptions).not.toHaveProperty('json');
  });

  it('từ chối khi truyền đồng thời json và body', async () => {
    await expect(
      apiFetch('/auth/verify-email', {
        method: 'POST',
        json: { token: 'test-only-verification-token' },
        body: 'another-body',
      }),
    ).rejects.toThrow('Chỉ truyền một trong hai tùy chọn json hoặc body.');

    expect(fetch).not.toHaveBeenCalled();
  });

  it.each(['GET', 'HEAD'])('từ chối body JSON với method %s', async (method) => {
    await expect(
      apiFetch('/movies', {
        method,
        json: { q: 'Phim thử nghiệm' },
      }),
    ).rejects.toThrow('GET và HEAD không được có body JSON.');

    expect(fetch).not.toHaveBeenCalled();
  });

  it('không thêm header token khi chưa có danh tính', async () => {
    fetch.mockResolvedValueOnce(Response.json({ data: [] }));

    await apiFetch('/movies');

    const [, requestOptions] = fetch.mock.calls[0];

    expect(requestOptions.headers.has('Authorization')).toBe(false);
    expect(requestOptions.headers.has('X-Guest-Token')).toBe(false);
  });

  it('gắn access token hiện tại và giữ header khác của nơi gọi', async () => {
    setAccessToken('test-only-current-token');

    fetch.mockResolvedValueOnce(Response.json({ data: {} }));

    await apiFetch('/users/me', {
      headers: new Headers({
        Authorization: 'Bearer test-only-old-token',
        'X-Request-Id': 'test-request-id',
      }),
    });

    const [, requestOptions] = fetch.mock.calls[0];

    expect(requestOptions.headers.get('Authorization')).toBe('Bearer test-only-current-token');
    expect(requestOptions.headers.get('X-Request-Id')).toBe('test-request-id');
  });

  it('gắn guest token đã lưu vào request', async () => {
    setGuestToken('test-only-guest-token');

    fetch.mockResolvedValueOnce(Response.json({ data: {} }));

    await apiFetch('/bookings/test-booking');

    const [, requestOptions] = fetch.mock.calls[0];

    expect(requestOptions.headers.get('X-Guest-Token')).toBe('test-only-guest-token');
    expect(requestOptions.headers.has('Authorization')).toBe(false);
  });

  it('đọc lại access token sau mỗi lần cập nhật hoặc xóa', async () => {
    fetch.mockImplementation(async () => Response.json({ data: [] }));

    setAccessToken('test-only-token-a');
    await apiFetch('/movies');

    setAccessToken('test-only-token-b');
    await apiFetch('/movies');

    clearAccessToken();
    await apiFetch('/movies');

    const authorizationHeaders = fetch.mock.calls.map(([, requestOptions]) =>
      requestOptions.headers.get('Authorization'),
    );

    expect(authorizationHeaders).toEqual([
      'Bearer test-only-token-a',
      'Bearer test-only-token-b',
      null,
    ]);
  });
});
