import { act, renderHook } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { BookingProvider, useBooking } from './booking-provider.jsx';

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function createDeps(overrides = {}) {
  let token = overrides.initialToken ?? null;
  const guestTokenStore = overrides.guestTokenStore ?? {
    get: vi.fn(() => token),
    set: vi.fn((next) => {
      token = next;
    }),
  };
  const bookingApi = overrides.bookingApi ?? {
    createHold: vi.fn(),
    releaseHold: vi.fn().mockResolvedValue(undefined),
  };
  const now = overrides.now ?? vi.fn(() => Date.parse('2026-12-20T12:00:00Z'));

  return { guestTokenStore, bookingApi, now };
}

function renderBooking(options = {}) {
  const deps = createDeps(options);
  let currentShowtimeId = options.showtimeId ?? 'show-1';

  const result = renderHook(() => useBooking(), {
    wrapper: ({ children }) => (
      <BookingProvider
        showtimeId={currentShowtimeId}
        bookingApi={deps.bookingApi}
        guestTokenStore={deps.guestTokenStore}
        now={deps.now}
      >
        {children}
      </BookingProvider>
    ),
  });

  const rerenderShowtime = (nextShowtimeId) => {
    currentShowtimeId = nextShowtimeId;
    result.rerender();
  };

  return { ...result, rerenderShowtime, ...deps };
}

describe('BookingProvider & useBooking', () => {
  it('1. initializes state with guestToken from guestTokenStore.get()', () => {
    const { result, guestTokenStore } = renderBooking({ initialToken: 'guest-abc' });

    expect(guestTokenStore.get).toHaveBeenCalledTimes(1);
    expect(result.current.state.guestToken).toBe('guest-abc');
    expect(result.current.state.showtimeId).toBe('show-1');
    expect(result.current.state.hold.status).toBe('idle');
    expect(result.current.state.step).toBe('seats');
  });

  it('2. selectSeats updates selectedSeatIds', () => {
    const { result } = renderBooking();

    act(() => {
      result.current.selectSeats(['A1', 'A2']);
    });

    expect(result.current.state.selectedSeatIds).toEqual(['A1', 'A2']);
  });

  it('3. requestHold calls createHold with showtimeId and seatIds and sets hold active', async () => {
    const { result, bookingApi } = renderBooking();
    bookingApi.createHold.mockResolvedValueOnce({
      holdId: 'hold-1',
      seatIds: ['A1', 'A2'],
      expiresAt: '2026-12-20T12:10:00Z',
    });

    act(() => {
      result.current.selectSeats(['A1', 'A2']);
    });

    let outcome;
    await act(async () => {
      outcome = await result.current.requestHold();
    });

    expect(outcome).toEqual({ ok: true });
    expect(bookingApi.createHold).toHaveBeenCalledWith({
      showtimeId: 'show-1',
      seatIds: ['A1', 'A2'],
    });
    expect(result.current.state.hold.status).toBe('active');
    expect(result.current.state.hold.holdId).toBe('hold-1');
    expect(result.current.state.hold.seatIds).toEqual(['A1', 'A2']);
  });

  it('4. calls guestTokenStore.set once when response includes guestToken and skips otherwise', async () => {
    const withToken = renderBooking();
    withToken.bookingApi.createHold.mockResolvedValueOnce({
      holdId: 'hold-1',
      seatIds: ['A1'],
      expiresAt: '2026-12-20T12:10:00Z',
      guestToken: 'new-token-123',
    });

    act(() => {
      withToken.result.current.selectSeats(['A1']);
    });
    await act(async () => {
      await withToken.result.current.requestHold();
    });

    expect(withToken.guestTokenStore.set).toHaveBeenCalledTimes(1);
    expect(withToken.guestTokenStore.set).toHaveBeenCalledWith('new-token-123');
    expect(withToken.result.current.state.guestToken).toBe('new-token-123');

    const withoutToken = renderBooking();
    withoutToken.bookingApi.createHold.mockResolvedValueOnce({
      holdId: 'hold-2',
      seatIds: ['A2'],
      expiresAt: '2026-12-20T12:10:00Z',
    });

    act(() => {
      withoutToken.result.current.selectSeats(['A2']);
    });
    await act(async () => {
      await withoutToken.result.current.requestHold();
    });

    expect(withoutToken.guestTokenStore.set).not.toHaveBeenCalled();
  });

  it('5. syncServerTime offsets getHoldRemainingMs relative to injected now()', async () => {
    let currentTime = Date.parse('2026-12-20T12:00:00Z');
    const now = () => currentTime;
    const { result, bookingApi } = renderBooking({ now });

    // Server clock is 30 seconds ahead of client clock.
    act(() => {
      result.current.syncServerTime('2026-12-20T12:00:30Z');
      result.current.selectSeats(['A1']);
    });

    bookingApi.createHold.mockResolvedValueOnce({
      holdId: 'hold-1',
      seatIds: ['A1'],
      expiresAt: '2026-12-20T12:10:30Z',
    });

    await act(async () => {
      await result.current.requestHold();
    });

    expect(result.current.getHoldRemainingMs()).toBe(10 * 60 * 1000);

    currentTime += 60 * 1000;
    expect(result.current.getHoldRemainingMs()).toBe(9 * 60 * 1000);
  });

  it('6. requestHold failure sets holdError without throwing and returns hold to idle', async () => {
    const { result, bookingApi } = renderBooking();
    bookingApi.createHold.mockRejectedValueOnce({
      code: 'SEAT_UNAVAILABLE',
      message: 'Ghế đã được giữ',
    });

    act(() => {
      result.current.selectSeats(['A1']);
    });

    let outcome;
    await act(async () => {
      outcome = await result.current.requestHold();
    });

    expect(outcome).toMatchObject({
      ok: false,
      error: {
        code: 'SEAT_UNAVAILABLE',
        message: 'Ghế đã được giữ',
      },
    });
    expect(result.current.state.hold.status).toBe('idle');
    expect(result.current.state.holdError).toEqual({
      code: 'SEAT_UNAVAILABLE',
      message: 'Ghế đã được giữ',
    });
  });

  it('7. ignores stale hold response after seats changed and releases the stale hold', async () => {
    const deferred = createDeferred();
    const { result, bookingApi } = renderBooking();
    bookingApi.createHold.mockReturnValueOnce(deferred.promise);

    act(() => {
      result.current.selectSeats(['A1']);
    });

    let holdPromise;
    act(() => {
      holdPromise = result.current.requestHold();
    });

    act(() => {
      result.current.selectSeats(['A2']);
    });

    let outcome;
    await act(async () => {
      deferred.resolve({
        holdId: 'stale-hold',
        seatIds: ['A1'],
        expiresAt: '2026-12-20T12:10:00Z',
      });
      outcome = await holdPromise;
    });

    expect(outcome).toEqual({ ok: false, stale: true });
    expect(result.current.state.hold.status).toBe('idle');
    expect(bookingApi.releaseHold).toHaveBeenCalledTimes(1);
    expect(bookingApi.releaseHold).toHaveBeenCalledWith('stale-hold');
  });

  it('8. calling requestHold twice while pending calls createHold only once', async () => {
    const deferred = createDeferred();
    const { result, bookingApi } = renderBooking();
    bookingApi.createHold.mockReturnValueOnce(deferred.promise);

    act(() => {
      result.current.selectSeats(['A1']);
    });

    let first;
    let second;
    await act(async () => {
      first = result.current.requestHold();
      second = result.current.requestHold();
      expect(await second).toEqual({ ok: false });
      deferred.resolve({
        holdId: 'hold-1',
        seatIds: ['A1'],
        expiresAt: '2026-12-20T12:10:00Z',
      });
      await first;
    });

    expect(bookingApi.createHold).toHaveBeenCalledTimes(1);
    expect(result.current.state.hold.status).toBe('active');
  });

  it('9. releaseHold calls API and resets to idle even if releaseHold rejects', async () => {
    const { result, bookingApi } = renderBooking();
    bookingApi.createHold.mockResolvedValueOnce({
      holdId: 'hold-1',
      seatIds: ['A1'],
      expiresAt: '2026-12-20T12:10:00Z',
    });
    bookingApi.releaseHold.mockRejectedValueOnce(new Error('network error'));

    act(() => {
      result.current.selectSeats(['A1']);
    });
    await act(async () => {
      await result.current.requestHold();
    });

    expect(result.current.state.hold.status).toBe('active');

    await act(async () => {
      await expect(result.current.releaseHold()).resolves.toBeUndefined();
    });

    expect(bookingApi.releaseHold).toHaveBeenCalledWith('hold-1');
    expect(result.current.state.hold.status).toBe('idle');
    expect(result.current.state.step).toBe('seats');
  });

  it('10. changing selected seats while hold is active does NOT call releaseHold', async () => {
    const { result, bookingApi } = renderBooking();
    bookingApi.createHold.mockResolvedValueOnce({
      holdId: 'hold-1',
      seatIds: ['A1'],
      expiresAt: '2026-12-20T12:10:00Z',
    });

    act(() => {
      result.current.selectSeats(['A1']);
    });
    await act(async () => {
      await result.current.requestHold();
    });

    act(() => {
      result.current.selectSeats(['A2']);
    });

    expect(result.current.state.hold.status).toBe('idle');
    expect(bookingApi.releaseHold).not.toHaveBeenCalled();
  });

  it('11. nextStep is blocked without active hold, advances when valid, and blocks when expired', async () => {
    let currentTime = Date.parse('2026-12-20T12:00:00Z');
    const now = () => currentTime;
    const { result, bookingApi } = renderBooking({ now });

    act(() => {
      result.current.selectSeats(['A1']);
      result.current.nextStep();
    });
    expect(result.current.state.step).toBe('seats');

    bookingApi.createHold.mockResolvedValueOnce({
      holdId: 'hold-1',
      seatIds: ['A1'],
      expiresAt: '2026-12-20T12:10:00Z',
    });

    await act(async () => {
      await result.current.requestHold();
    });

    act(() => {
      result.current.nextStep();
    });
    expect(result.current.state.step).toBe('combos');

    currentTime = Date.parse('2026-12-20T12:10:00Z');
    act(() => {
      result.current.nextStep();
    });
    expect(result.current.state.step).toBe('combos');
  });

  it('12. changing showtimeId prop resets state while preserving guestToken', async () => {
    const { result, rerenderShowtime, bookingApi } = renderBooking({ showtimeId: 'show-1' });
    bookingApi.createHold.mockResolvedValueOnce({
      holdId: 'hold-1',
      seatIds: ['A1'],
      expiresAt: '2026-12-20T12:10:00Z',
      guestToken: 'guest-keep-me',
    });

    act(() => {
      result.current.selectSeats(['A1']);
    });
    await act(async () => {
      await result.current.requestHold();
    });
    act(() => {
      result.current.setComboQuantity('combo-1', 2);
      result.current.updateContact({ fullName: 'An' });
    });

    rerenderShowtime('show-2');

    expect(result.current.state.showtimeId).toBe('show-2');
    expect(result.current.state.guestToken).toBe('guest-keep-me');
    expect(result.current.state.selectedSeatIds).toEqual([]);
    expect(result.current.state.hold.status).toBe('idle');
    expect(result.current.state.combos).toEqual({});
    expect(result.current.state.contact.fullName).toBe('');
  });

  it('13. useBooking throws a clear Vietnamese error outside BookingProvider', () => {
    const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(() => renderHook(() => useBooking())).toThrow(
        'useBooking phải được dùng bên trong BookingProvider',
      );
    } finally {
      spy.mockRestore();
    }
  });

  it('14. action callbacks keep stable references across renders', () => {
    const { result } = renderBooking();
    const initial = {
      selectSeats: result.current.selectSeats,
      requestHold: result.current.requestHold,
      releaseHold: result.current.releaseHold,
      setComboQuantity: result.current.setComboQuantity,
      updateContact: result.current.updateContact,
      nextStep: result.current.nextStep,
      previousStep: result.current.previousStep,
      expireHold: result.current.expireHold,
      reset: result.current.reset,
      syncServerTime: result.current.syncServerTime,
      getHoldRemainingMs: result.current.getHoldRemainingMs,
    };

    act(() => {
      result.current.selectSeats(['A1']);
    });

    expect(result.current.selectSeats).toBe(initial.selectSeats);
    expect(result.current.requestHold).toBe(initial.requestHold);
    expect(result.current.releaseHold).toBe(initial.releaseHold);
    expect(result.current.setComboQuantity).toBe(initial.setComboQuantity);
    expect(result.current.updateContact).toBe(initial.updateContact);
    expect(result.current.nextStep).toBe(initial.nextStep);
    expect(result.current.previousStep).toBe(initial.previousStep);
    expect(result.current.expireHold).toBe(initial.expireHold);
    expect(result.current.reset).toBe(initial.reset);
    expect(result.current.syncServerTime).toBe(initial.syncServerTime);
    expect(result.current.getHoldRemainingMs).toBe(initial.getHoldRemainingMs);
  });

  it('15. releaseHold sets state to idle immediately while releaseHold API is still pending', async () => {
    const deferred = createDeferred();
    const { result, bookingApi } = renderBooking();
    bookingApi.createHold.mockResolvedValueOnce({
      holdId: 'hold-1',
      seatIds: ['A1'],
      expiresAt: '2026-12-20T12:10:00Z',
    });
    bookingApi.releaseHold.mockReturnValueOnce(deferred.promise);

    act(() => {
      result.current.selectSeats(['A1']);
    });
    await act(async () => {
      await result.current.requestHold();
    });
    expect(result.current.state.hold.status).toBe('active');

    let releasePromise;
    act(() => {
      releasePromise = result.current.releaseHold();
    });

    expect(result.current.state.hold.status).toBe('idle');
    expect(result.current.state.step).toBe('seats');
    expect(bookingApi.releaseHold).toHaveBeenCalledTimes(1);
    expect(bookingApi.releaseHold).toHaveBeenCalledWith('hold-1');

    await act(async () => {
      deferred.resolve(undefined);
      await releasePromise;
    });
  });

  it('16. finishing a pending releaseHold does not overwrite a new active hold', async () => {
    const releaseDeferred = createDeferred();
    const { result, bookingApi } = renderBooking();
    bookingApi.createHold
      .mockResolvedValueOnce({
        holdId: 'hold-old',
        seatIds: ['A1'],
        expiresAt: '2026-12-20T12:10:00Z',
      })
      .mockResolvedValueOnce({
        holdId: 'hold-new',
        seatIds: ['B2'],
        expiresAt: '2026-12-20T12:12:00Z',
      });
    bookingApi.releaseHold.mockReturnValueOnce(releaseDeferred.promise);

    act(() => {
      result.current.selectSeats(['A1']);
    });
    await act(async () => {
      await result.current.requestHold();
    });

    let releasePromise;
    act(() => {
      releasePromise = result.current.releaseHold();
    });

    act(() => {
      result.current.selectSeats(['B2']);
    });
    await act(async () => {
      await result.current.requestHold();
    });
    expect(result.current.state.hold.status).toBe('active');
    expect(result.current.state.hold.holdId).toBe('hold-new');

    await act(async () => {
      releaseDeferred.resolve(undefined);
      await releasePromise;
    });

    expect(result.current.state.hold.status).toBe('active');
    expect(result.current.state.hold.holdId).toBe('hold-new');
    expect(result.current.state.hold.seatIds).toEqual(['B2']);
  });

  it('17. requestHold reuses an active unexpired hold for the same seat set without calling API', async () => {
    const { result, bookingApi } = renderBooking();
    bookingApi.createHold.mockResolvedValueOnce({
      holdId: 'hold-1',
      seatIds: ['A1', 'A2'],
      expiresAt: '2026-12-20T12:10:00Z',
    });

    act(() => {
      result.current.selectSeats(['A1', 'A2']);
    });
    await act(async () => {
      await result.current.requestHold();
    });

    act(() => {
      result.current.selectSeats(['A2', 'A1']);
    });

    let secondOutcome;
    await act(async () => {
      secondOutcome = await result.current.requestHold();
    });

    expect(secondOutcome).toEqual({ ok: true, reused: true });
    expect(bookingApi.createHold).toHaveBeenCalledTimes(1);
    expect(result.current.state.hold.holdId).toBe('hold-1');
  });

  it('18. requestHold calls createHold again when active hold is expired or seats changed', async () => {
    let currentTime = Date.parse('2026-12-20T12:00:00Z');
    const now = () => currentTime;
    const { result, bookingApi } = renderBooking({ now });

    bookingApi.createHold
      .mockResolvedValueOnce({
        holdId: 'hold-1',
        seatIds: ['A1'],
        expiresAt: '2026-12-20T12:10:00Z',
      })
      .mockResolvedValueOnce({
        holdId: 'hold-2',
        seatIds: ['A1'],
        expiresAt: '2026-12-20T12:20:00Z',
      })
      .mockResolvedValueOnce({
        holdId: 'hold-3',
        seatIds: ['A2'],
        expiresAt: '2026-12-20T12:25:00Z',
      });

    act(() => {
      result.current.selectSeats(['A1']);
    });
    await act(async () => {
      await result.current.requestHold();
    });

    // Advance clock past expiration for the same seat set.
    currentTime = Date.parse('2026-12-20T12:10:00Z');
    let expiredOutcome;
    await act(async () => {
      expiredOutcome = await result.current.requestHold();
    });
    expect(expiredOutcome).toEqual({ ok: true });
    expect(bookingApi.createHold).toHaveBeenCalledTimes(2);
    expect(result.current.state.hold.holdId).toBe('hold-2');

    // Change seat set while hold-2 is still active and unexpired.
    act(() => {
      result.current.selectSeats(['A2']);
    });
    let changedOutcome;
    await act(async () => {
      changedOutcome = await result.current.requestHold();
    });
    expect(changedOutcome).toEqual({ ok: true });
    expect(bookingApi.createHold).toHaveBeenCalledTimes(3);
    expect(result.current.state.hold.holdId).toBe('hold-3');
  });

  it('19. initializes showtimeId as null when omitted and requestHold returns ok:false without calling API', async () => {
    const deps = createDeps({ initialToken: 'guest-init' });
    const { result } = renderHook(() => useBooking(), {
      wrapper: ({ children }) => (
        <BookingProvider
          bookingApi={deps.bookingApi}
          guestTokenStore={deps.guestTokenStore}
          now={deps.now}
        >
          {children}
        </BookingProvider>
      ),
    });

    expect(result.current.state.showtimeId).toBeNull();
    expect(result.current.state.guestToken).toBe('guest-init');

    let outcome;
    await act(async () => {
      outcome = await result.current.requestHold();
    });
    expect(outcome).toEqual({ ok: false });
    expect(deps.bookingApi.createHold).not.toHaveBeenCalled();
  });

  it('20. setShowtime sets showtimeId from page and keeps stable callback reference', () => {
    const deps = createDeps();
    const { result } = renderHook(() => useBooking(), {
      wrapper: ({ children }) => (
        <BookingProvider
          bookingApi={deps.bookingApi}
          guestTokenStore={deps.guestTokenStore}
          now={deps.now}
        >
          {children}
        </BookingProvider>
      ),
    });
    const initialSetShowtime = result.current.setShowtime;
    expect(result.current.state.showtimeId).toBeNull();

    act(() => {
      result.current.setShowtime('s1');
    });

    expect(result.current.state.showtimeId).toBe('s1');
    expect(result.current.setShowtime).toBe(initialSetShowtime);
  });

  it('21. calling setShowtime with the same id keeps the exact same state reference', () => {
    const { result } = renderBooking({ showtimeId: 's1' });
    const beforeState = result.current.state;

    act(() => {
      result.current.setShowtime('s1');
    });

    expect(result.current.state).toBe(beforeState);
  });

  it('22. setShowtime to a different showtime resets selection while preserving guestToken', () => {
    const { result } = renderBooking({ showtimeId: 's1', initialToken: 'guest-keep' });

    act(() => {
      result.current.selectSeats(['A1', 'A2']);
      result.current.setComboQuantity('combo-1', 1);
    });
    expect(result.current.state.selectedSeatIds).toEqual(['A1', 'A2']);

    act(() => {
      result.current.setShowtime('s2');
    });

    expect(result.current.state.showtimeId).toBe('s2');
    expect(result.current.state.selectedSeatIds).toEqual([]);
    expect(result.current.state.combos).toEqual({});
    expect(result.current.state.guestToken).toBe('guest-keep');
  });

  it('23. rerendering without showtimeId prop does not reset state', () => {
    const deps = createDeps({ initialToken: 'guest-stay' });
    const { result, rerender } = renderHook(() => useBooking(), {
      wrapper: ({ children }) => (
        <BookingProvider
          bookingApi={deps.bookingApi}
          guestTokenStore={deps.guestTokenStore}
          now={deps.now}
        >
          {children}
        </BookingProvider>
      ),
    });

    act(() => {
      result.current.setShowtime('s1');
      result.current.selectSeats(['A1']);
    });

    rerender();
    rerender();

    expect(result.current.state.showtimeId).toBe('s1');
    expect(result.current.state.selectedSeatIds).toEqual(['A1']);
    expect(result.current.state.guestToken).toBe('guest-stay');
  });

  it('24. changing showtimeId prop from s1 to undefined preserves showtimeId and selected seats', () => {
    const deps = createDeps({ initialToken: 'guest-stay' });
    let currentShowtimeId = 's1';
    const { result, rerender } = renderHook(() => useBooking(), {
      wrapper: ({ children }) => (
        <BookingProvider
          showtimeId={currentShowtimeId}
          bookingApi={deps.bookingApi}
          guestTokenStore={deps.guestTokenStore}
          now={deps.now}
        >
          {children}
        </BookingProvider>
      ),
    });

    act(() => {
      result.current.selectSeats(['A1', 'A2']);
    });
    expect(result.current.state.showtimeId).toBe('s1');
    expect(result.current.state.selectedSeatIds).toEqual(['A1', 'A2']);

    currentShowtimeId = undefined;
    rerender();

    expect(result.current.state.showtimeId).toBe('s1');
    expect(result.current.state.selectedSeatIds).toEqual(['A1', 'A2']);
  });

  it('25. requestHold returns ok:false without calling createHold when showtimeId is null even with selected seats', async () => {
    const deps = createDeps();
    const { result } = renderHook(() => useBooking(), {
      wrapper: ({ children }) => (
        <BookingProvider
          showtimeId={null}
          bookingApi={deps.bookingApi}
          guestTokenStore={deps.guestTokenStore}
          now={deps.now}
        >
          {children}
        </BookingProvider>
      ),
    });

    act(() => {
      result.current.selectSeats(['A1']);
    });
    expect(result.current.state.showtimeId).toBeNull();
    expect(result.current.state.selectedSeatIds).toEqual(['A1']);

    let outcome;
    await act(async () => {
      outcome = await result.current.requestHold();
    });

    expect(outcome).toEqual({ ok: false });
    expect(deps.bookingApi.createHold).not.toHaveBeenCalled();
  });

  it('26. empty string showtimeId prop does not reset existing state', () => {
    const deps = createDeps({ initialToken: 'guest-stay' });
    let currentShowtimeId = 's1';
    const { result, rerender } = renderHook(() => useBooking(), {
      wrapper: ({ children }) => (
        <BookingProvider
          showtimeId={currentShowtimeId}
          bookingApi={deps.bookingApi}
          guestTokenStore={deps.guestTokenStore}
          now={deps.now}
        >
          {children}
        </BookingProvider>
      ),
    });

    act(() => {
      result.current.selectSeats(['A1']);
    });

    currentShowtimeId = '';
    rerender();

    expect(result.current.state.showtimeId).toBe('s1');
    expect(result.current.state.selectedSeatIds).toEqual(['A1']);
  });
});
