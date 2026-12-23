import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { startShowtimeJob, syncShowtimeStatuses } from '../../src/modules/catalog/showtime-job.js';

let db;
let logger;
const stops = [];

function start(...args) {
  const stop = startShowtimeJob(db, logger, ...args);
  stops.push(stop);
  return stop;
}

beforeEach(() => {
  vi.useFakeTimers();
  db = { raw: vi.fn().mockResolvedValue({ rowCount: 0 }) };
  logger = { info: vi.fn(), error: vi.fn() };
});

afterEach(() => {
  stops.splice(0).forEach((stop) => stop());
  vi.useRealTimers();
});

describe('syncShowtimeStatuses', () => {
  it('runs a single atomic statement and returns the number of updated rows', async () => {
    db.raw.mockResolvedValue({ rowCount: 3 });
    await expect(syncShowtimeStatuses(db)).resolves.toBe(3);
    expect(db.raw).toHaveBeenCalledTimes(1);
    const sql = db.raw.mock.calls[0][0];
    expect(sql).toMatch(/^\s*UPDATE showtimes/);
    expect(sql).toContain("'completed'");
    expect(sql).toContain("'started'");
  });

  it('only touches on_sale and started shows', async () => {
    await syncShowtimeStatuses(db);
    const sql = db.raw.mock.calls[0][0];
    expect(sql).toContain("status = 'on_sale' AND starts_at <= now()");
    expect(sql).toContain("status = 'started' AND ends_at <= now()");
    expect(sql).not.toContain('draft');
    expect(sql).not.toContain('cancelled');
  });

  it('returns 0 when the driver gives no row count and propagates errors', async () => {
    db.raw.mockResolvedValueOnce({});
    await expect(syncShowtimeStatuses(db)).resolves.toBe(0);
    db.raw.mockRejectedValueOnce(new Error('db down'));
    await expect(syncShowtimeStatuses(db)).rejects.toThrow('db down');
  });
});

describe('startShowtimeJob', () => {
  it('does nothing until it is started explicitly', async () => {
    await vi.advanceTimersByTimeAsync(180_000);
    expect(db.raw).not.toHaveBeenCalled();
  });

  it('catches up immediately and then every 60 seconds', async () => {
    start();
    await vi.advanceTimersByTimeAsync(0);
    expect(db.raw).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(db.raw).toHaveBeenCalledTimes(2);
    await vi.advanceTimersByTimeAsync(120_000);
    expect(db.raw).toHaveBeenCalledTimes(4);
  });

  it('logs how many shows changed', async () => {
    db.raw.mockResolvedValue({ rowCount: 2 });
    start();
    await vi.advanceTimersByTimeAsync(0);
    expect(logger.info).toHaveBeenCalledWith({ updated: 2 }, expect.any(String));
  });

  it('logs failures, keeps running and retries on the next tick', async () => {
    const error = new Error('db down');
    db.raw.mockRejectedValueOnce(error).mockResolvedValue({ rowCount: 0 });
    start();
    await vi.advanceTimersByTimeAsync(0);
    expect(logger.error).toHaveBeenCalledWith({ err: error }, expect.any(String));
    await vi.advanceTimersByTimeAsync(60_000);
    expect(db.raw).toHaveBeenCalledTimes(2);
  });

  it('skips ticks while the previous run is still in flight', async () => {
    let finish;
    db.raw.mockReturnValueOnce(new Promise((resolve) => (finish = resolve)));
    start();
    await vi.advanceTimersByTimeAsync(180_000);
    expect(db.raw).toHaveBeenCalledTimes(1);

    finish({ rowCount: 0 });
    await vi.advanceTimersByTimeAsync(60_000);
    expect(db.raw).toHaveBeenCalledTimes(2);
  });

  it('stop() clears the timer so no further runs happen', async () => {
    const stop = start();
    await vi.advanceTimersByTimeAsync(0);
    stop();
    expect(vi.getTimerCount()).toBe(0);
    await vi.advanceTimersByTimeAsync(300_000);
    expect(db.raw).toHaveBeenCalledTimes(1);
  });

  it('works without a logger and with a custom interval', async () => {
    db.raw.mockRejectedValueOnce(new Error('boom'));
    const stop = startShowtimeJob(db, undefined, 1000);
    stops.push(stop);
    await vi.advanceTimersByTimeAsync(1000);
    expect(db.raw).toHaveBeenCalledTimes(2);
  });

  it('each job has its own stop function', async () => {
    const stopFirst = start();
    start();
    stopFirst();
    await vi.advanceTimersByTimeAsync(0);
    expect(vi.getTimerCount()).toBe(1);
  });
});
