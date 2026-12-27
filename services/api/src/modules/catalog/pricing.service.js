const SEAT_TYPES = ['standard', 'vip', 'couple'];
const VIETNAM_WEEKDAY = new Intl.DateTimeFormat('en-US', {
  timeZone: 'Asia/Ho_Chi_Minh',
  weekday: 'short',
});

function getDayType(startsAt) {
  // A timestamp without an offset would depend on the server's local time zone.
  if (
    !(startsAt instanceof Date) &&
    (typeof startsAt !== 'string' || !/(Z|[+-]\d{2}:\d{2})$/i.test(startsAt))
  ) {
    throw new RangeError('startsAt must include a time zone offset');
  }
  const day = VIETNAM_WEEKDAY.format(new Date(startsAt));
  return ['Fri', 'Sat', 'Sun'].includes(day) ? 'weekend' : 'weekday';
}

// Defer loading shared infrastructure so catalog unit tests only need their own fixtures.
async function loadPricingDependencies() {
  const { AppError } = await import('../../utils/app-error.js');
  const { findPriceRules } = await import('./pricing.repository.js');
  return { AppError, findPriceRules };
}

export async function getPriceMap(
  { cinemaId, format, startsAt, trx },
  dependencies = loadPricingDependencies(),
) {
  const { findPriceRules, AppError } = await dependencies;
  const dayType = getDayType(startsAt);
  // PostgreSQL accepts UUIDs in either case and returns them in lowercase.
  const normalizedCinemaId = cinemaId?.toLowerCase() ?? null;
  const queryParams = { cinemaId: normalizedCinemaId, format, dayType };
  // Reuse the caller's transaction connection when provided to avoid acquiring a second pool connection.
  const rules = await (trx ? findPriceRules(queryParams, trx) : findPriceRules(queryParams));
  const prices = {};

  // A cinema can override just one seat type. Row order must not affect the result.
  for (const seatType of SEAT_TYPES) {
    const candidates = rules.filter((rule) => rule.seatType === seatType);
    const local = candidates.find((rule) => rule.cinemaId?.toLowerCase() === normalizedCinemaId);
    const fallback = candidates.find((rule) => rule.cinemaId === null);
    const price = (local ?? fallback)?.price;
    if (!Number.isSafeInteger(price) || price <= 0) {
      throw new AppError('INVALID_STATE', 409, 'Chưa có đủ giá vé hợp lệ cho suất chiếu.');
    }
    prices[seatType] = price;
  }

  return prices;
}
