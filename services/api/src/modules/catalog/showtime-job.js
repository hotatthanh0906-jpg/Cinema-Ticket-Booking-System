const JOB_INTERVAL_MS = 60_000;

// One statement is atomic and uses a single now(), so repeated or concurrent runs are idempotent.
const SYNC_SQL = `
  UPDATE showtimes
  SET status = CASE WHEN ends_at <= now() THEN 'completed' ELSE 'started' END,
      updated_at = now()
  WHERE (status = 'on_sale' AND starts_at <= now())
     OR (status = 'started' AND ends_at <= now())
`;

export async function syncShowtimeStatuses(db) {
  const result = await db.raw(SYNC_SQL);
  return result.rowCount ?? 0;
}

/**
 * Starts the periodic catch-up. It is never started at import time: the server entry point must
 * call it explicitly after the database is ready and call the returned stop() on shutdown.
 * @returns {() => void} stop function that clears the timer and ignores later ticks.
 */
export function startShowtimeJob(db, logger, intervalMs = JOB_INTERVAL_MS) {
  let running = false;
  let stopped = false;

  async function tick() {
    // A slow database must not stack up overlapping runs.
    if (running || stopped) return;
    running = true;
    try {
      const updated = await syncShowtimeStatuses(db);
      if (updated > 0) logger?.info?.({ updated }, 'Đã cập nhật trạng thái suất chiếu');
    } catch (err) {
      // Keep the timer alive; the next tick retries the catch-up.
      logger?.error?.({ err }, 'Không thể cập nhật trạng thái suất chiếu');
    } finally {
      running = false;
    }
  }

  tick();
  const timer = setInterval(tick, intervalMs);
  // The job must never keep the process alive on its own.
  timer.unref?.();

  return function stop() {
    stopped = true;
    clearInterval(timer);
  };
}
