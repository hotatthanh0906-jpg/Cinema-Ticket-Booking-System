/**
 * Hook đếm ngược thời gian giữ ghế dựa trên đồng hồ đã đồng bộ giờ server (`serverOffsetMs`).
 * Khi hết hạn sẽ tự gọi `expireHold()` đúng một lần và giữ nguyên `showtimeId` để quay lại chọn ghế.
 */

import { useEffect, useRef, useState } from 'react';
import { useBooking } from './booking-provider.jsx';

export function formatCountdown(remainingMs) {
  const totalSeconds = Math.max(0, Math.ceil((remainingMs || 0) / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
}

export function useHoldCountdown({ intervalMs = 1000 } = {}) {
  const { state, getHoldRemainingMs, expireHold } = useBooking();
  const isActive = state.hold.status === 'active' && Boolean(state.hold.expiresAt);
  const activeHoldId = isActive ? state.hold.holdId : null;

  const [remainingMs, setRemainingMs] = useState(() => (isActive ? getHoldRemainingMs() : 0));
  const [expiredHoldId, setExpiredHoldId] = useState(null);
  const firedExpireForRef = useRef(null);

  useEffect(() => {
    if (!isActive || !activeHoldId) {
      return undefined;
    }

    let cancelled = false;

    const tick = () => {
      if (cancelled) {
        return;
      }
      const next = getHoldRemainingMs();
      setRemainingMs(next);

      if (next <= 0 && firedExpireForRef.current !== activeHoldId) {
        firedExpireForRef.current = activeHoldId;
        setExpiredHoldId(activeHoldId);
        expireHold();
      }
    };

    tick();
    const timerId = setInterval(tick, intervalMs);
    document.addEventListener('visibilitychange', tick);

    return () => {
      cancelled = true;
      clearInterval(timerId);
      document.removeEventListener('visibilitychange', tick);
    };
  }, [isActive, activeHoldId, intervalMs, getHoldRemainingMs, expireHold]);

  const effectiveRemainingMs = isActive ? remainingMs : 0;
  const isExpired = !isActive && expiredHoldId !== null;

  return {
    remainingMs: effectiveRemainingMs,
    formatted: formatCountdown(effectiveRemainingMs),
    isActive,
    isExpired,
  };
}
