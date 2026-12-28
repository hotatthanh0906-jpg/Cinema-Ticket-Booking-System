import { useEffect, useRef } from 'react';
import { getNextVietnamMidnightMs } from '@/features/catalog/catalog-utils.js';

const MAX_TIMEOUT_MS = 2_147_483_647;

/**
 * Schedules a single timer for the earliest upcoming showtime start or next Vietnam midnight,
 * and re-syncs immediately when the window regains focus or becomes visible.
 */
export function useCatalogClockSync({ nowMs, onTick, upcomingTimestamps = [], onResume }) {
  const onTickRef = useRef(onTick);
  const onResumeRef = useRef(onResume);
  onTickRef.current = onTick;
  onResumeRef.current = onResume;

  const earliestUpcomingMs = upcomingTimestamps.reduce((earliest, ts) => {
    if (!Number.isFinite(ts) || ts <= nowMs) return earliest;
    return earliest === null || ts < earliest ? ts : earliest;
  }, null);

  useEffect(() => {
    const nextMidnightMs = getNextVietnamMidnightMs(nowMs);
    const nextTargetMs =
      earliestUpcomingMs !== null ? Math.min(earliestUpcomingMs, nextMidnightMs) : nextMidnightMs;
    // Measure remaining delay from live wall-clock time instead of `nowMs`: after time passes on
    // screen without a tick, a filter change can supply a closer `earliestUpcomingMs` while
    // `nowMs` is still stale, so `nextTargetMs - nowMs` would overschedule past the deadline.
    // Clamping overdue targets to 0 ms ensures they trigger a prompt sync on the next timer turn.
    const delayMs = Math.max(0, Math.min(nextTargetMs - Date.now(), MAX_TIMEOUT_MS));

    const timer = window.setTimeout(() => {
      onTickRef.current?.(Date.now());
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [nowMs, earliestUpcomingMs]);

  useEffect(() => {
    function handleResume() {
      onTickRef.current?.(Date.now());
      onResumeRef.current?.();
    }

    function handleVisibilityChange() {
      if (document.visibilityState === 'visible') {
        handleResume();
      }
    }

    window.addEventListener('focus', handleResume);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      window.removeEventListener('focus', handleResume);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);
}
