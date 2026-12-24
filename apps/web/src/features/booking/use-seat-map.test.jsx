import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-error';
import { SEAT_POLL_INTERVAL_MS, selectLostSeatIds, useSeatMap } from './use-seat-map.js';

function createWrapper(queryClient) {
  const client =
    queryClient ??
    new QueryClient({
      defaultOptions: {
        queries: {
          retry: false,
        },
      },
    });
  return function Wrapper({ children }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

function makeSeatPayload({
  roomName = 'Phòng 1',
  rows = ['A'],
  seats = [{ id: 'a1', status: 'available' }],
  serverTime = '2026-12-20T12:30:00Z',
} = {}) {
  return {
    data: {
      showtimeId: 'show-1',
      roomName,
      rows,
      seats,
    },
    serverTime,
  };
}

async function flushTimers(ms = 0) {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });
}

async function flushPoll(ms) {
  await flushTimers(ms);
  // Fake timers clamp setTimeout(..., 0) of TanStack Query's notifyManager to 1ms.
  await flushTimers(1);
}

describe('useSeatMap', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('tải lần đầu và trả rows, seats, roomName, serverTime', async () => {
    const payload = makeSeatPayload({
      roomName: 'Phòng 2',
      rows: ['A', 'B'],
      seats: [
        { id: 'a1', status: 'available' },
        { id: 'b1', status: 'sold' },
      ],
      serverTime: '2026-12-20T12:31:00Z',
    });
    const fetchSeatMap = vi.fn().mockResolvedValue(payload);

    const { result } = renderHook(() => useSeatMap({ showtimeId: 'show-1', fetchSeatMap }), {
      wrapper: createWrapper(),
    });

    await flushTimers(0);

    expect(fetchSeatMap).toHaveBeenCalledTimes(1);
    expect(result.current.roomName).toBe('Phòng 2');
    expect(result.current.rows).toBe(payload.data.rows);
    expect(result.current.seats).toBe(payload.data.seats);
    expect(result.current.serverTime).toBe('2026-12-20T12:31:00Z');
    expect(result.current.isLoading).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it('polling gọi lại fetchSeatMap sau đúng intervalMs', async () => {
    const fetchSeatMap = vi.fn().mockResolvedValue(makeSeatPayload());

    renderHook(
      () => useSeatMap({ showtimeId: 'show-1', fetchSeatMap, intervalMs: SEAT_POLL_INTERVAL_MS }),
      { wrapper: createWrapper() },
    );

    await flushTimers(0);
    expect(fetchSeatMap).toHaveBeenCalledTimes(1);

    await flushTimers(SEAT_POLL_INTERVAL_MS - 1);
    expect(fetchSeatMap).toHaveBeenCalledTimes(1);

    await flushTimers(1);
    expect(fetchSeatMap).toHaveBeenCalledTimes(2);
  });

  it('dữ liệu mới từ lần poll sau thay thế dữ liệu cũ', async () => {
    const first = makeSeatPayload({ seats: [{ id: 'a1', status: 'available' }] });
    const second = makeSeatPayload({
      seats: [{ id: 'a1', status: 'sold' }],
      serverTime: '2026-12-20T12:30:05Z',
    });
    const fetchSeatMap = vi.fn().mockResolvedValueOnce(first).mockResolvedValueOnce(second);

    const { result } = renderHook(
      () => useSeatMap({ showtimeId: 'show-1', fetchSeatMap, intervalMs: 5000 }),
      { wrapper: createWrapper() },
    );

    await flushTimers(0);
    expect(result.current.seats[0].status).toBe('available');

    await flushPoll(5000);
    expect(result.current.seats[0].status).toBe('sold');
    expect(result.current.serverTime).toBe('2026-12-20T12:30:05Z');
  });

  it.each([404, 409])('lỗi HTTP %s thì dừng polling', async (status) => {
    const err = new ApiError({ status, code: status === 404 ? 'NOT_FOUND' : 'INVALID_STATE' });
    const fetchSeatMap = vi.fn().mockRejectedValue(err);

    const { result } = renderHook(
      () => useSeatMap({ showtimeId: 'show-1', fetchSeatMap, intervalMs: 5000 }),
      { wrapper: createWrapper() },
    );

    await flushTimers(0);
    expect(fetchSeatMap).toHaveBeenCalledTimes(1);
    expect(result.current.error).toBe(err);

    await flushTimers(20000);
    expect(fetchSeatMap).toHaveBeenCalledTimes(1);
  });

  it('lỗi khác (500) vẫn tiếp tục poll', async () => {
    const err = new ApiError({ status: 500, code: 'INTERNAL_ERROR' });
    const fetchSeatMap = vi
      .fn()
      .mockRejectedValueOnce(err)
      .mockResolvedValueOnce(makeSeatPayload());

    const { result } = renderHook(
      () => useSeatMap({ showtimeId: 'show-1', fetchSeatMap, intervalMs: 5000 }),
      { wrapper: createWrapper() },
    );

    await flushTimers(0);
    expect(fetchSeatMap).toHaveBeenCalledTimes(1);
    expect(result.current.error).toBe(err);

    await flushPoll(5000);
    expect(fetchSeatMap).toHaveBeenCalledTimes(2);
    expect(result.current.error).toBeNull();
  });

  it('onServerTime được gọi mỗi khi có response mới từ queryFn', async () => {
    const onServerTime = vi.fn();
    const fetchSeatMap = vi
      .fn()
      .mockResolvedValueOnce(makeSeatPayload({ serverTime: '2026-12-20T12:30:00Z' }))
      .mockResolvedValueOnce(makeSeatPayload({ serverTime: '2026-12-20T12:30:00Z' }))
      .mockResolvedValueOnce(makeSeatPayload({ serverTime: '2026-12-20T12:30:10Z' }));

    renderHook(
      () => useSeatMap({ showtimeId: 'show-1', fetchSeatMap, intervalMs: 5000, onServerTime }),
      { wrapper: createWrapper() },
    );

    await flushTimers(0);
    expect(onServerTime).toHaveBeenCalledTimes(1);
    expect(onServerTime).toHaveBeenLastCalledWith('2026-12-20T12:30:00Z');

    await flushPoll(5000);
    expect(onServerTime).toHaveBeenCalledTimes(2);
    expect(onServerTime).toHaveBeenLastCalledWith('2026-12-20T12:30:00Z');

    await flushPoll(5000);
    expect(onServerTime).toHaveBeenCalledTimes(3);
    expect(onServerTime).toHaveBeenLastCalledWith('2026-12-20T12:30:10Z');
  });

  it('unmount rồi mount lại cùng QueryClient không gọi onServerTime từ cache', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    const wrapper = createWrapper(queryClient);

    let resolveSecond;
    const secondPromise = new Promise((resolve) => {
      resolveSecond = resolve;
    });
    const fetchSeatMap = vi
      .fn()
      .mockResolvedValueOnce(makeSeatPayload({ serverTime: '2026-12-20T12:30:00Z' }))
      .mockReturnValueOnce(secondPromise);

    const firstOnServerTime = vi.fn();
    const first = renderHook(
      () =>
        useSeatMap({
          showtimeId: 'show-1',
          fetchSeatMap,
          intervalMs: 5000,
          onServerTime: firstOnServerTime,
        }),
      { wrapper },
    );

    await flushTimers(0);
    expect(firstOnServerTime).toHaveBeenCalledTimes(1);
    expect(firstOnServerTime).toHaveBeenLastCalledWith('2026-12-20T12:30:00Z');

    first.unmount();

    const secondOnServerTime = vi.fn();
    const second = renderHook(
      () =>
        useSeatMap({
          showtimeId: 'show-1',
          fetchSeatMap,
          intervalMs: 5000,
          onServerTime: secondOnServerTime,
        }),
      { wrapper },
    );

    // Dữ liệu cache đã có ngay nhưng callback không được gọi với serverTime cũ.
    expect(second.result.current.serverTime).toBe('2026-12-20T12:30:00Z');
    expect(secondOnServerTime).not.toHaveBeenCalled();

    await act(async () => {
      resolveSecond(makeSeatPayload({ serverTime: '2026-12-20T12:30:08Z' }));
      await Promise.resolve();
    });
    await flushTimers(1);

    expect(secondOnServerTime).toHaveBeenCalledTimes(1);
    expect(secondOnServerTime).toHaveBeenLastCalledWith('2026-12-20T12:30:08Z');
  });

  it('QueryClient mặc định retry 3, lỗi 404 vẫn chỉ fetch 1 lần và có error ngay', async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: 3 } },
    });
    const err = new ApiError({ status: 404, code: 'NOT_FOUND' });
    const fetchSeatMap = vi.fn().mockRejectedValue(err);

    const { result } = renderHook(
      () => useSeatMap({ showtimeId: 'show-1', fetchSeatMap, intervalMs: 5000 }),
      { wrapper: createWrapper(queryClient) },
    );

    await flushTimers(0);
    expect(fetchSeatMap).toHaveBeenCalledTimes(1);
    expect(result.current.error).toBe(err);

    await flushTimers(20000);
    expect(fetchSeatMap).toHaveBeenCalledTimes(1);
  });

  it('unmount thì dừng polling', async () => {
    const fetchSeatMap = vi.fn().mockResolvedValue(makeSeatPayload());

    const { unmount } = renderHook(
      () => useSeatMap({ showtimeId: 'show-1', fetchSeatMap, intervalMs: 5000 }),
      { wrapper: createWrapper() },
    );

    await flushTimers(0);
    expect(fetchSeatMap).toHaveBeenCalledTimes(1);

    unmount();

    await flushTimers(15000);
    expect(fetchSeatMap).toHaveBeenCalledTimes(1);
  });

  it('truyền AbortSignal xuống fetchSeatMap', async () => {
    const fetchSeatMap = vi.fn().mockResolvedValue(makeSeatPayload());

    renderHook(() => useSeatMap({ showtimeId: 'show-1', fetchSeatMap }), {
      wrapper: createWrapper(),
    });

    await flushTimers(0);

    expect(fetchSeatMap).toHaveBeenCalledWith(
      expect.objectContaining({
        showtimeId: 'show-1',
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it('không chạy khi showtimeId rỗng', async () => {
    const fetchSeatMap = vi.fn().mockResolvedValue(makeSeatPayload());

    const { result } = renderHook(() => useSeatMap({ showtimeId: '', fetchSeatMap }), {
      wrapper: createWrapper(),
    });

    await flushTimers(10000);

    expect(fetchSeatMap).not.toHaveBeenCalled();
    expect(result.current.rows).toEqual([]);
    expect(result.current.seats).toEqual([]);
    expect(result.current.roomName).toBe('');
  });

  it('giữ nguyên tham chiếu rows và seats khi re-render mà dữ liệu chưa đổi', async () => {
    const fetchSeatMap = vi.fn().mockResolvedValue(makeSeatPayload());

    const { result, rerender } = renderHook(
      ({ intervalMs }) => useSeatMap({ showtimeId: 'show-1', fetchSeatMap, intervalMs }),
      { wrapper: createWrapper(), initialProps: { intervalMs: 5000 } },
    );

    const initialRows = result.current.rows;
    const initialSeats = result.current.seats;

    rerender({ intervalMs: 6000 });
    expect(result.current.rows).toBe(initialRows);
    expect(result.current.seats).toBe(initialSeats);

    await flushTimers(0);
    const loadedRows = result.current.rows;
    const loadedSeats = result.current.seats;

    rerender({ intervalMs: 7000 });
    expect(result.current.rows).toBe(loadedRows);
    expect(result.current.seats).toBe(loadedSeats);
  });
});

describe('selectLostSeatIds', () => {
  const seats = [
    { id: 'a1', status: 'available' },
    { id: 'a2', status: 'heldByMe' },
    { id: 'a3', status: 'held' },
    { id: 'a4', status: 'sold' },
  ];

  it('coi ghế sold, held và không còn trong danh sách là đã mất', () => {
    expect(selectLostSeatIds(seats, ['a4', 'a3', 'missing-1'])).toEqual(['a4', 'a3', 'missing-1']);
  });

  it('không coi ghế available và heldByMe là đã mất', () => {
    expect(selectLostSeatIds(seats, ['a1', 'a2'])).toEqual([]);
  });

  it('giữ đúng thứ tự chọn khi lọc ghế đã mất', () => {
    expect(selectLostSeatIds(seats, ['missing', 'a1', 'a4', 'a2', 'a3'])).toEqual([
      'missing',
      'a4',
      'a3',
    ]);
  });

  it('trả mảng rỗng khi không có ghế nào đang chọn hoặc không mất ghế nào', () => {
    expect(selectLostSeatIds(seats, [])).toEqual([]);
    expect(selectLostSeatIds([], ['a1'])).toEqual(['a1']);
  });
});
