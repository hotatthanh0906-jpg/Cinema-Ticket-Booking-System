import { renderHook } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useCatalogClockSync } from '@/features/catalog/use-catalog-clock.js';

describe('useCatalogClockSync', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('schedules against live wall-clock time when upcomingTimestamps changes after idle time', () => {
    vi.useFakeTimers();
    const t0 = Date.parse('2026-06-01T03:00:00.000Z');
    vi.setSystemTime(t0);

    const onTick = vi.fn();
    const { rerender, unmount } = renderHook(
      ({ nowMs, upcomingTimestamps }) => useCatalogClockSync({ nowMs, onTick, upcomingTimestamps }),
      {
        initialProps: {
          nowMs: t0,
          upcomingTimestamps: [],
        },
      },
    );

    vi.advanceTimersByTime(45_000);
    expect(onTick).not.toHaveBeenCalled();

    const deadlineMs = t0 + 75_000;
    rerender({
      nowMs: t0,
      upcomingTimestamps: [deadlineMs],
    });

    vi.advanceTimersByTime(29_999);
    expect(onTick).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onTick).toHaveBeenCalledTimes(1);
    expect(onTick).toHaveBeenCalledWith(deadlineMs);

    unmount();
  });

  it('triggers a prompt sync when a newly added target is already overdue', () => {
    vi.useFakeTimers();
    const t0 = Date.parse('2026-06-01T03:00:00.000Z');
    vi.setSystemTime(t0);

    const onTick = vi.fn();
    const { rerender, unmount } = renderHook(
      ({ nowMs, upcomingTimestamps }) => useCatalogClockSync({ nowMs, onTick, upcomingTimestamps }),
      {
        initialProps: {
          nowMs: t0,
          upcomingTimestamps: [],
        },
      },
    );

    vi.advanceTimersByTime(80_000);
    expect(onTick).not.toHaveBeenCalled();

    rerender({
      nowMs: t0,
      upcomingTimestamps: [t0 + 75_000],
    });

    vi.advanceTimersByTime(0);
    expect(onTick).toHaveBeenCalledTimes(1);
    expect(onTick).toHaveBeenCalledWith(t0 + 80_000);

    unmount();
  });
});
