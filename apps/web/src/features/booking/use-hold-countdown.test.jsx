import { act, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useParams } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BookingProvider, useBooking } from './booking-provider.jsx';
import { CheckoutPage } from './checkout-page.jsx';
import { formatCountdown, useHoldCountdown } from './use-hold-countdown.js';

function createDeps(nowFn) {
  let token = null;
  return {
    bookingApi: {
      createHold: vi.fn(),
      releaseHold: vi.fn(),
    },
    guestTokenStore: {
      get: () => token,
      set: (next) => {
        token = next;
      },
    },
    now: nowFn,
  };
}

function createWrapper({ deps, showtimeId = 'show-1' }) {
  return function Wrapper({ children }) {
    return (
      <BookingProvider
        showtimeId={showtimeId}
        bookingApi={deps.bookingApi}
        guestTokenStore={deps.guestTokenStore}
        now={deps.now}
      >
        {children}
      </BookingProvider>
    );
  };
}

describe('formatCountdown', () => {
  it('định dạng đúng mm:ss và làm tròn lên từng giây', () => {
    expect(formatCountdown(600_000)).toBe('10:00');
    expect(formatCountdown(599_001)).toBe('10:00');
    expect(formatCountdown(599_000)).toBe('09:59');
    expect(formatCountdown(1)).toBe('00:01');
    expect(formatCountdown(0)).toBe('00:00');
    expect(formatCountdown(-5000)).toBe('00:00');
  });
});

describe('useHoldCountdown & CheckoutPage', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('tính thời gian còn lại theo giờ server khi đồng hồ client bị lệch', async () => {
    // Client chạy chậm hơn server 2 phút.
    let clientNow = Date.parse('2026-12-20T12:00:00.000Z');
    const serverNow = '2026-12-20T12:02:00.000Z';
    const expiresAt = '2026-12-20T12:07:00.000Z'; // còn đúng 5 phút theo giờ server

    const deps = createDeps(() => clientNow);
    deps.bookingApi.createHold.mockResolvedValue({
      holdId: 'hold-1',
      seatIds: ['a1'],
      expiresAt,
    });

    const { result } = renderHook(
      () => ({
        booking: useBooking(),
        countdown: useHoldCountdown(),
      }),
      { wrapper: createWrapper({ deps }) },
    );

    act(() => {
      result.current.booking.syncServerTime(serverNow);
      result.current.booking.selectSeats(['a1']);
    });
    await act(async () => {
      await result.current.booking.requestHold();
    });

    expect(result.current.countdown.formatted).toBe('05:00');

    await act(async () => {
      clientNow += 10_000;
      await vi.advanceTimersByTimeAsync(10_000);
    });

    expect(result.current.countdown.formatted).toBe('04:50');
  });

  it('hết hạn thì tự gọi holdExpired (hold về idle), giữ nguyên showtimeId', async () => {
    let currentTime = Date.parse('2026-12-20T12:00:00.000Z');
    const deps = createDeps(() => currentTime);
    deps.bookingApi.createHold.mockResolvedValue({
      holdId: 'hold-expire',
      seatIds: ['a1'],
      expiresAt: '2026-12-20T12:00:03.000Z',
    });

    const { result } = renderHook(
      () => ({
        booking: useBooking(),
        countdown: useHoldCountdown(),
      }),
      { wrapper: createWrapper({ deps, showtimeId: 'show-99' }) },
    );

    act(() => {
      result.current.booking.selectSeats(['a1']);
    });
    await act(async () => {
      await result.current.booking.requestHold();
    });

    expect(result.current.countdown.formatted).toBe('00:03');

    await act(async () => {
      currentTime += 3000;
      await vi.advanceTimersByTimeAsync(3000);
    });

    expect(result.current.booking.state.hold.status).toBe('idle');
    expect(result.current.booking.state.showtimeId).toBe('show-99');
    expect(result.current.countdown.isExpired).toBe(true);
    expect(result.current.countdown.formatted).toBe('00:00');
  });

  it('tab ẩn rồi mở lại (visibilitychange) cập nhật và hết hạn ngay lập tức', async () => {
    let currentTime = Date.parse('2026-12-20T12:00:00.000Z');
    const deps = createDeps(() => currentTime);
    deps.bookingApi.createHold.mockResolvedValue({
      holdId: 'hold-vis',
      seatIds: ['a1'],
      expiresAt: '2026-12-20T12:05:00.000Z',
    });

    const { result } = renderHook(
      () => ({
        booking: useBooking(),
        countdown: useHoldCountdown({ intervalMs: 60_000 }),
      }),
      { wrapper: createWrapper({ deps }) },
    );

    act(() => {
      result.current.booking.selectSeats(['a1']);
    });
    await act(async () => {
      await result.current.booking.requestHold();
    });

    expect(result.current.countdown.formatted).toBe('05:00');

    // Mô phỏng đồng hồ trôi 6 phút khi tab ẩn (interval 60s chưa kịp chạy).
    await act(async () => {
      currentTime += 6 * 60_000;
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(result.current.booking.state.hold.status).toBe('idle');
    expect(result.current.countdown.isExpired).toBe(true);
  });

  it('unmount sẽ dọn interval và gỡ listener visibilitychange', async () => {
    const clearIntervalSpy = vi.spyOn(globalThis, 'clearInterval');
    const removeListenerSpy = vi.spyOn(document, 'removeEventListener');

    let currentTime = Date.parse('2026-12-20T12:00:00.000Z');
    const deps = createDeps(() => currentTime);
    deps.bookingApi.createHold.mockResolvedValue({
      holdId: 'hold-unmount',
      seatIds: ['a1'],
      expiresAt: '2026-12-20T12:10:00.000Z',
    });

    const { result, unmount } = renderHook(
      () => ({
        booking: useBooking(),
        countdown: useHoldCountdown(),
      }),
      { wrapper: createWrapper({ deps }) },
    );

    act(() => {
      result.current.booking.selectSeats(['a1']);
    });
    await act(async () => {
      await result.current.booking.requestHold();
    });

    unmount();

    expect(clearIntervalSpy).toHaveBeenCalled();
    expect(removeListenerSpy).toHaveBeenCalledWith('visibilitychange', expect.any(Function));

    clearIntervalSpy.mockRestore();
    removeListenerSpy.mockRestore();
  });

  it('CheckoutPage hiện mm:ss, khi hết giờ báo lỗi và bấm quay lại đúng suất', async () => {
    vi.useRealTimers();
    const user = userEvent.setup();
    let currentTime = Date.parse('2026-12-20T12:00:00.000Z');
    const deps = createDeps(() => currentTime);
    deps.bookingApi.createHold.mockResolvedValue({
      holdId: 'hold-page',
      seatIds: ['a1'],
      expiresAt: '2026-12-20T12:00:05.000Z',
    });

    function HoldTrigger() {
      const booking = useBooking();
      return (
        <button
          type="button"
          onClick={async () => {
            booking.selectSeats(['a1']);
            await booking.requestHold();
          }}
        >
          Tạo hold giả
        </button>
      );
    }

    function SeatTarget() {
      const { showtimeId } = useParams();
      return <h2>Chọn ghế suất {showtimeId}</h2>;
    }

    render(
      <BookingProvider
        showtimeId="show-42"
        bookingApi={deps.bookingApi}
        guestTokenStore={deps.guestTokenStore}
        now={deps.now}
      >
        <MemoryRouter initialEntries={['/checkout']}>
          <HoldTrigger />
          <Routes>
            <Route path="/checkout" element={<CheckoutPage />} />
            <Route path="/showtimes/:showtimeId/seats" element={<SeatTarget />} />
          </Routes>
        </MemoryRouter>
      </BookingProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Tạo hold giả' }));

    expect(await screen.findByRole('timer')).toHaveTextContent('00:05');

    // Hết giờ thông qua visibilitychange.
    await act(async () => {
      currentTime += 6000;
      document.dispatchEvent(new Event('visibilitychange'));
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Đã hết thời gian giữ ghế. Vui lòng chọn lại ghế.',
    );

    await user.click(screen.getByRole('button', { name: 'Quay lại chọn ghế' }));
    expect(
      await screen.findByRole('heading', { name: 'Chọn ghế suất show-42' }),
    ).toBeInTheDocument();
  });
});
