const CLEANUP_MINUTES = 15;
const MINUTE_MS = 60_000;

export function getShowtimeTimes(startsAt, durationMinutes) {
  if (!(startsAt instanceof Date) || !Number.isFinite(startsAt.getTime())) {
    throw new RangeError('startsAt must be a valid Date');
  }
  if (!Number.isSafeInteger(durationMinutes) || durationMinutes <= 0) {
    throw new RangeError('durationMinutes must be a positive integer');
  }

  const endsAt = new Date(startsAt.getTime() + durationMinutes * MINUTE_MS);
  const blockedUntil = new Date(endsAt.getTime() + CLEANUP_MINUTES * MINUTE_MS);
  if (!Number.isFinite(blockedUntil.getTime())) {
    throw new RangeError('Showtime exceeds the supported date range');
  }
  return { endsAt, blockedUntil };
}
