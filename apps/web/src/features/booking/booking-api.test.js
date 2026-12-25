import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-error';
import { clearGuestToken } from '@/lib/guest-token';
import { bookingApi, createBookingApi, guestTokenStore } from './booking-api.js';

describe('createBookingApi', () => {
  beforeEach(() => {
    clearGuestToken();
  });

  it('fetchSeatMap gọi GET đúng đường dẫn, truyền signal và trả nguyên payload', async () => {
    const payload = {
      data: {
        showtimeId: 'show-1',
        roomName: 'Phòng 1',
        rows: ['A'],
        seats: [],
      },
      serverTime: '2026-12-20T12:30:00Z',
    };
    const fetcher = vi.fn().mockResolvedValue(payload);
    const controller = new AbortController();
    const api = createBookingApi(fetcher);

    const result = await api.fetchSeatMap({ showtimeId: 'show-1', signal: controller.signal });

    expect(fetcher).toHaveBeenCalledWith('/showtimes/show-1/seats', {
      method: 'GET',
      signal: controller.signal,
    });
    expect(result).toBe(payload);
  });

  it('fetchSeatMap mã hóa showtimeId bằng encodeURIComponent', async () => {
    const fetcher = vi.fn().mockResolvedValue({ data: {}, serverTime: '2026-12-20T12:30:00Z' });
    const api = createBookingApi(fetcher);

    await api.fetchSeatMap({ showtimeId: 'show/1?a=2#top' });

    expect(fetcher).toHaveBeenCalledWith(
      '/showtimes/show%2F1%3Fa%3D2%23top/seats',
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('createHold gọi POST đúng đường dẫn với JSON seatIds và trả payload.data', async () => {
    const holdData = {
      holdId: 'hold-1',
      seatIds: ['s1', 's2'],
      seatAmount: 190000,
      expiresAt: '2026-12-20T12:40:00Z',
      guestToken: 'guest-token-1',
    };
    const fetcher = vi.fn().mockResolvedValue({ data: holdData });
    const api = createBookingApi(fetcher);

    const result = await api.createHold({ showtimeId: 'show-1', seatIds: ['s1', 's2'] });

    expect(fetcher).toHaveBeenCalledWith('/showtimes/show-1/holds', {
      method: 'POST',
      json: { seatIds: ['s1', 's2'] },
    });
    expect(result).toBe(holdData);
  });

  it('createHold mã hóa showtimeId bằng encodeURIComponent', async () => {
    const fetcher = vi.fn().mockResolvedValue({ data: { holdId: 'h1' } });
    const api = createBookingApi(fetcher);

    await api.createHold({ showtimeId: 'id with space/1', seatIds: ['s1'] });

    expect(fetcher).toHaveBeenCalledWith('/showtimes/id%20with%20space%2F1/holds', {
      method: 'POST',
      json: { seatIds: ['s1'] },
    });
  });

  it('releaseHold gọi DELETE đúng đường dẫn và mã hóa holdId', async () => {
    const fetcher = vi.fn().mockResolvedValue(null);
    const api = createBookingApi(fetcher);

    const result = await api.releaseHold('hold/1?x=2');

    expect(fetcher).toHaveBeenCalledWith('/holds/hold%2F1%3Fx%3D2', {
      method: 'DELETE',
    });
    expect(result).toBeUndefined();
  });

  it('lỗi ApiError từ fetcher đi nguyên ra ngoài ở cả ba hàm', async () => {
    const conflictError = new ApiError({
      status: 409,
      code: 'SEAT_UNAVAILABLE',
      message: 'Ghế đã được giữ',
      details: [{ field: 'seatIds', seatId: 's1', message: 'Ghế A1 đã được giữ' }],
      requestId: 'req-409',
    });
    const fetcher = vi.fn().mockRejectedValue(conflictError);
    const api = createBookingApi(fetcher);

    await expect(api.fetchSeatMap({ showtimeId: 'show-1' })).rejects.toBe(conflictError);
    await expect(api.createHold({ showtimeId: 'show-1', seatIds: ['s1'] })).rejects.toBe(
      conflictError,
    );
    await expect(api.releaseHold('hold-1')).rejects.toBe(conflictError);
  });

  it('bookingApi mặc định xuất đủ ba phương thức', () => {
    expect(typeof bookingApi.fetchSeatMap).toBe('function');
    expect(typeof bookingApi.createHold).toBe('function');
    expect(typeof bookingApi.releaseHold).toBe('function');
  });

  it('guestTokenStore đọc và ghi token qua sessionStorage', () => {
    expect(guestTokenStore.get()).toBeNull();

    guestTokenStore.set('guest-abc-123');

    expect(guestTokenStore.get()).toBe('guest-abc-123');
    expect(sessionStorage.getItem('cinema.guestToken')).toBe('guest-abc-123');
  });
});
