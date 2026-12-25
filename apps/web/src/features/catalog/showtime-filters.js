import { normalizeUuid } from './movie-filters.js';

export const SHOWTIME_FORMATS = Object.freeze(['2D', '3D', 'IMAX']);

const FORMAT_SET = new Set(SHOWTIME_FORMATS);
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_DATE_TIME_TZ_RE =
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/i;
const TIME_HM_RE = /^([01]\d|2[0-3]):[0-5]\d$/;
const VIETNAM_DATE_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function isValidCalendarDate(value) {
  if (!ISO_DATE_RE.test(value) || value.startsWith('0000-')) return false;
  const [year, month, day] = value.split('-').map(Number);
  const ms = Date.UTC(year, month - 1, day);
  return !Number.isNaN(ms) && new Date(ms).toISOString().slice(0, 10) === value;
}

export function getVietnamShowtimeParts(isoTimestamp) {
  if (typeof isoTimestamp !== 'string') return null;
  const trimmed = isoTimestamp.trim();
  if (!ISO_DATE_TIME_TZ_RE.test(trimmed)) return null;

  const date = new Date(trimmed);
  const timestampMs = date.getTime();
  if (Number.isNaN(timestampMs)) return null;

  const parts = Object.fromEntries(
    VIETNAM_DATE_TIME.formatToParts(date)
      .filter((part) => part.type !== 'literal')
      .map((part) => [part.type, part.value]),
  );
  return {
    date: `${parts.year}-${parts.month}-${parts.day}`,
    time: `${parts.hour}:${parts.minute}`,
    timestampMs,
  };
}

const validateDate = (v) => (isValidCalendarDate(v) ? v : null);
const validateFormat = (v) => (FORMAT_SET.has(v) ? v : null);
const validateTime = (v) => (TIME_HM_RE.test(v) ? v : null);

const FILTER_VALIDATORS = {
  movieId: normalizeUuid,
  cinemaId: normalizeUuid,
  date: validateDate,
  format: validateFormat,
  timeFrom: validateTime,
  timeTo: validateTime,
};

export function validateShowtimeFilters(rawFilters = {}) {
  if (rawFilters !== null && typeof rawFilters !== 'object') {
    return {
      valid: false,
      filters: null,
      errors: [{ field: 'filters', message: 'Bộ lọc không hợp lệ.' }],
    };
  }

  const source = rawFilters ?? {};
  const errors = [];
  const filters = {};

  for (const [field, validate] of Object.entries(FILTER_VALIDATORS)) {
    const raw = source[field];
    if (raw === undefined || raw === null) {
      filters[field] = null;
      continue;
    }
    if (typeof raw !== 'string') {
      errors.push({ field, message: `Giá trị bộ lọc ${field} không hợp lệ.` });
      filters[field] = null;
      continue;
    }
    const trimmed = raw.trim();
    if (!trimmed) {
      filters[field] = null;
      continue;
    }
    const parsed = validate(trimmed);
    if (parsed === null) errors.push({ field, message: `Giá trị bộ lọc ${field} không hợp lệ.` });
    filters[field] = parsed;
  }

  if (filters.timeFrom && filters.timeTo && filters.timeFrom > filters.timeTo) {
    errors.push({ field: 'timeTo', message: 'Giờ kết thúc phải lớn hơn hoặc bằng giờ bắt đầu.' });
  }
  return { valid: errors.length === 0, filters, errors };
}

export function filterPublicShowtimes(showtimes, rawFilters = {}, options = {}) {
  const list = Array.isArray(showtimes) ? showtimes : [];
  const { valid, filters } = validateShowtimeFilters(rawFilters);
  if (!valid) return [];

  const rooms = options?.rooms;
  const roomCinemaMap =
    rooms instanceof Map
      ? rooms
      : Array.isArray(rooms)
        ? new Map(rooms.map((room) => [room.id, room.cinemaId]))
        : null;

  const matched = [];
  for (const show of list) {
    if (show?.status !== 'on_sale') continue;
    if (filters.movieId && show.movieId?.toLowerCase() !== filters.movieId) continue;
    if (filters.cinemaId) {
      const cinemaId = show.cinemaId ?? roomCinemaMap?.get(show.roomId);
      if (cinemaId?.toLowerCase() !== filters.cinemaId) continue;
    }
    if (filters.format && show.format !== filters.format) continue;

    const parts = getVietnamShowtimeParts(show.startsAt);
    if (!parts) continue;
    if (filters.date && parts.date !== filters.date) continue;
    if (filters.timeFrom && parts.time < filters.timeFrom) continue;
    if (filters.timeTo && parts.time > filters.timeTo) continue;

    matched.push({ show, timestampMs: parts.timestampMs });
  }

  matched.sort((a, b) =>
    a.timestampMs !== b.timestampMs
      ? a.timestampMs - b.timestampMs
      : a.show.id < b.show.id
        ? -1
        : Number(a.show.id > b.show.id),
  );
  return matched.map(({ show }) => show);
}
