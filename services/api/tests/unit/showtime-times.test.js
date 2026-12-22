import { describe, expect, it } from 'vitest';
import { getShowtimeTimes } from '../../src/modules/catalog/showtime-times.js';

describe('getShowtimeTimes', () => {
  it.each([
    ['2026-12-18T10:00:00+07:00', 112, '2026-12-18T04:52:00Z', '2026-12-18T05:07:00Z'],
    ['2026-12-18T13:30:00+07:00', 138, '2026-12-18T08:48:00Z', '2026-12-18T09:03:00Z'],
    ['2026-12-31T23:00:00Z', 90, '2027-01-01T00:30:00Z', '2027-01-01T00:45:00Z'],
    ['2028-02-28T22:00:00Z', 115, '2028-02-28T23:55:00Z', '2028-02-29T00:10:00Z'],
    ['2026-12-18T23:45:00+07:00', 30, '2026-12-18T17:15:00Z', '2026-12-18T17:30:00Z'],
  ])('adds the film and cleanup times to %s', (start, duration, end, blocked) => {
    const startsAt = new Date(start);
    expect(getShowtimeTimes(startsAt, duration)).toEqual({
      endsAt: new Date(end),
      blockedUntil: new Date(blocked),
    });
    expect(startsAt).toEqual(new Date(start));
  });

  it.each([0, -1, 1.5, null, Number.MAX_SAFE_INTEGER])('rejects duration %s', (duration) => {
    expect(() => getShowtimeTimes(new Date(0), duration)).toThrow(RangeError);
  });

  it('rejects an invalid start time', () => {
    expect(() => getShowtimeTimes(new Date(NaN), 90)).toThrow(RangeError);
  });
});
