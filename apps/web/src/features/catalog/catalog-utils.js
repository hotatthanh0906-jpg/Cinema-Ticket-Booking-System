import { normalizeSearch, normalizeUuid } from '@/features/catalog/movie-filters.js';
import {
  getVietnamShowtimeParts,
  validateShowtimeFilters,
} from '@/features/catalog/showtime-filters.js';

export const FEATURED_HERO_TITLE = 'Biên Giới Sao Hỏa';
export const MARS_HERO_IMAGE = '/catalog/mars.webp';
export const POSTER_SPRITE_IMAGE = '/catalog/posters.webp';
export const POSTER_SPRITE_COLS = 4;
export const POSTER_SPRITE_ROWS = 3;

// Exact 12-title order matching services/api/seeds/01_catalog.js and catalog-fixtures.js.
export const SEED_POSTER_TITLES = Object.freeze([
  'Mùa Hè Trên Phố Cổ',
  'Biên Giới Sao Hỏa',
  'Nhà Có Chín Cái Bóng',
  'Tiệm Bánh Của Mây',
  'Đại Náo Phố Ăn Vặt',
  'Con Đường Cuối Tháng Chạp',
  'Hải Đăng Không Ngủ',
  'Bản Nhạc Dưới Mưa',
  'Robot Nhỏ Và Vườn Sao',
  'Đêm Trước Bình Minh',
  'Chuyến Tàu Cuối Hạ',
  'Cú Nhảy Mùa Đông',
]);

const SEED_POSTER_INDEX = new Map(
  SEED_POSTER_TITLES.map((title, index) => [normalizeSearch(title), index]),
);

const VIETNAM_DATE_FMT = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Ho_Chi_Minh',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
});

const VIETNAM_WEEKDAY_FMT = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  weekday: 'short',
});

const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const DAY_MS = 86_400_000;

export const MOVIE_STATUS_LABELS = Object.freeze({
  now_showing: 'Đang chiếu',
  coming_soon: 'Sắp chiếu',
  ended: 'Đã ngừng chiếu',
});

export const LANGUAGE_MODE_LABELS = Object.freeze({
  subtitled: 'Phụ đề',
  dubbed: 'Lồng tiếng',
});

export const AGE_RATING_DESCRIPTIONS = Object.freeze({
  P: 'Phổ biến mọi lứa tuổi',
  K: 'Dưới 13 tuổi cần người bảo hộ',
  T13: 'Từ 13 tuổi trở lên',
  T16: 'Từ 16 tuổi trở lên',
  T18: 'Từ 18 tuổi trở lên',
});

export function getSeedPosterIndex(title) {
  if (typeof title !== 'string' || !title.trim()) return -1;
  const index = SEED_POSTER_INDEX.get(normalizeSearch(title));
  return index === undefined ? -1 : index;
}

export function getPosterSpritePosition(index) {
  const col = index % POSTER_SPRITE_COLS;
  const row = Math.floor(index / POSTER_SPRITE_COLS);
  const x = (col * 100) / (POSTER_SPRITE_COLS - 1);
  const y = (row * 100) / (POSTER_SPRITE_ROWS - 1);
  return {
    col,
    row,
    backgroundPosition: `${Number(x.toFixed(4))}% ${Number(y.toFixed(4))}%`,
  };
}

export function isPlaceholderPosterUrl(value) {
  if (typeof value !== 'string') return true;
  const trimmed = value.trim();
  if (!trimmed) return true;
  try {
    const url = new URL(trimmed, 'https://lumia.local');
    return url.hostname === 'placehold.co' || url.hostname.endsWith('.placehold.co');
  } catch {
    return true;
  }
}

export function isSafePosterUrl(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || /[\s\\]/.test(trimmed)) return false;
  if (trimmed.startsWith('/')) {
    return !trimmed.startsWith('//');
  }
  return isSafeExternalUrl(trimmed);
}

export function isSafeExternalUrl(value) {
  if (typeof value !== 'string') return false;
  const trimmed = value.trim();
  if (!trimmed || !/^https?:\/\/[^/\s]+/i.test(trimmed)) return false;
  try {
    const url = new URL(trimmed);
    return (
      (url.protocol === 'http:' || url.protocol === 'https:') && !url.username && !url.password
    );
  } catch {
    return false;
  }
}

export function formatReleaseDate(value) {
  if (typeof value !== 'string') return null;
  const match = ISO_DATE_RE.exec(value.trim());
  if (!match) return null;
  return `${match[3]}/${match[2]}/${match[1]}`;
}

export function getVietnamTodayDate(clock = new Date()) {
  const date = clock instanceof Date ? clock : new Date(clock);
  return VIETNAM_DATE_FMT.format(Number.isNaN(date.getTime()) ? new Date() : date);
}

export function getNextVietnamMidnightMs(clock = Date.now()) {
  const todayIso = getVietnamTodayDate(clock);
  const [year, month, day] = todayIso.split('-').map(Number);
  const nextIso = new Date(Date.UTC(year, month - 1, day) + DAY_MS).toISOString().slice(0, 10);
  return Date.parse(`${nextIso}T00:00:00+07:00`);
}

export function getVietnamDateRange(daysAfterToday = 7, clock = new Date()) {
  const todayIso = getVietnamTodayDate(clock);
  const [year, month, day] = todayIso.split('-').map(Number);
  const baseUtcMs = Date.UTC(year, month - 1, day);
  const items = [];

  for (let offset = 0; offset <= daysAfterToday; offset += 1) {
    const currentMs = baseUtcMs + offset * DAY_MS;
    const iso = new Date(currentMs).toISOString().slice(0, 10);
    const [, m, d] = iso.split('-');
    // Use noon in Vietnam time so weekday formatting never crosses midnight.
    const noonVn = new Date(`${iso}T12:00:00+07:00`);
    const weekday =
      offset === 0 ? 'Hôm nay' : offset === 1 ? 'Ngày mai' : VIETNAM_WEEKDAY_FMT.format(noonVn);
    items.push({
      date: iso,
      label: weekday,
      shortDate: `${d}/${m}`,
      isToday: offset === 0,
    });
  }

  return items;
}

export function isMarsFeaturedMovie(movie) {
  if (!movie?.title) return false;
  return normalizeSearch(movie.title) === normalizeSearch(FEATURED_HERO_TITLE);
}

export function pickHeroMovies(movies, maxSlides = 5) {
  const list = Array.isArray(movies) ? movies : [];
  if (list.length === 0) return [];
  const marsIndex = list.findIndex(isMarsFeaturedMovie);
  const ordered =
    marsIndex > 0
      ? [list[marsIndex], ...list.slice(0, marsIndex), ...list.slice(marsIndex + 1)]
      : [...list];
  return ordered.slice(0, maxSlides);
}

export function filterBookableShowtimes(showtimes, nowMs = Date.now()) {
  if (!Array.isArray(showtimes) || !Number.isFinite(nowMs)) return [];
  return showtimes.filter((show) => {
    if (show?.status !== 'on_sale') return false;
    const parts = getVietnamShowtimeParts(show.startsAt);
    return Boolean(parts && Number.isFinite(parts.timestampMs) && parts.timestampMs > nowMs);
  });
}

export function partitionShowtimesByCinema(showtimes, cinemas = []) {
  const cinemaMap = new Map(
    (Array.isArray(cinemas) ? cinemas : [])
      .filter((cinema) => typeof cinema?.id === 'string' && typeof cinema?.name === 'string')
      .map((cinema) => [cinema.id.toLowerCase(), cinema]),
  );
  const groups = new Map();
  let unidentifiedCount = 0;

  for (const showtime of Array.isArray(showtimes) ? showtimes : []) {
    const rawId = showtime?.cinemaId ?? showtime?.cinema?.id ?? null;
    const normalizedId =
      typeof rawId === 'string' && rawId.trim() ? rawId.trim().toLowerCase() : null;
    const matchedCinema = normalizedId ? cinemaMap.get(normalizedId) : null;
    const embeddedName =
      typeof showtime?.cinema?.name === 'string' ? showtime.cinema.name.trim() : '';
    const resolvedName = matchedCinema?.name?.trim() || embeddedName;

    if (!normalizedId || !resolvedName) {
      unidentifiedCount += 1;
      continue;
    }

    if (!groups.has(normalizedId)) {
      groups.set(normalizedId, {
        cinemaId: matchedCinema?.id ?? rawId,
        cinemaName: resolvedName,
        city: matchedCinema?.city ?? null,
        address: matchedCinema?.address ?? null,
        showtimes: [],
      });
    }
    groups.get(normalizedId).showtimes.push(showtime);
  }

  return {
    groups: [...groups.values()].sort((a, b) => a.cinemaName.localeCompare(b.cinemaName, 'vi')),
    unidentifiedCount,
  };
}

export function groupShowtimesByCinema(showtimes, cinemas = []) {
  return partitionShowtimesByCinema(showtimes, cinemas).groups;
}

export function parseDetailShowtimeSearchParams(input, validDates) {
  const params = input instanceof URLSearchParams ? input : new URLSearchParams(input ?? '');
  const allowedDates = Array.isArray(validDates) ? validDates : [];
  const defaultDate = allowedDates[0] ?? getVietnamTodayDate();
  const dateSet = new Set(allowedDates);

  const rawDate = params.get('date');
  const rawCinemaId = params.get('cinemaId');
  const rawFormat = params.get('format');
  const rawTimeFrom = params.get('timeFrom');
  const rawTimeTo = params.get('timeTo');

  const dateCheck = validateShowtimeFilters({ date: rawDate });
  const validDate =
    dateCheck.valid && dateCheck.filters.date && dateSet.has(dateCheck.filters.date)
      ? dateCheck.filters.date
      : defaultDate;

  const cinemaId = normalizeUuid(rawCinemaId) ?? '';
  const formatCheck = validateShowtimeFilters({ format: rawFormat });
  const format = formatCheck.valid && formatCheck.filters.format ? formatCheck.filters.format : '';

  const fromCheck = validateShowtimeFilters({ timeFrom: rawTimeFrom });
  const toCheck = validateShowtimeFilters({ timeTo: rawTimeTo });
  let timeFrom = fromCheck.valid && fromCheck.filters.timeFrom ? fromCheck.filters.timeFrom : '';
  let timeTo = toCheck.valid && toCheck.filters.timeTo ? toCheck.filters.timeTo : '';

  if (timeFrom && timeTo && timeFrom > timeTo) {
    timeFrom = '';
    timeTo = '';
  }

  return {
    date: validDate,
    cinemaId,
    format,
    timeFrom,
    timeTo,
  };
}

export function updateDetailShowtimeSearchParams(currentInput, patch = {}, validDates = []) {
  const params = new URLSearchParams(
    currentInput instanceof URLSearchParams ? currentInput : (currentInput ?? ''),
  );
  const allowedDates = Array.isArray(validDates) ? validDates : [];
  const defaultDate = allowedDates[0] ?? getVietnamTodayDate();
  const dateSet = new Set(allowedDates);

  // Start from sanitized current showtime filters so malformed owned params are cleaned,
  // while unrelated query params remain untouched.
  const current = parseDetailShowtimeSearchParams(params, allowedDates);
  const merged = { ...current, ...(patch ?? {}) };

  const nextDate = typeof merged.date === 'string' ? merged.date.trim() : '';
  if (!nextDate || nextDate === defaultDate || !dateSet.has(nextDate)) {
    params.delete('date');
  } else {
    params.set('date', nextDate);
  }

  const nextCinemaId = normalizeUuid(merged.cinemaId);
  if (nextCinemaId) params.set('cinemaId', nextCinemaId);
  else params.delete('cinemaId');

  const formatCheck = validateShowtimeFilters({ format: merged.format });
  if (formatCheck.valid && formatCheck.filters.format) {
    params.set('format', formatCheck.filters.format);
  } else {
    params.delete('format');
  }

  const fromCheck = validateShowtimeFilters({ timeFrom: merged.timeFrom });
  const toCheck = validateShowtimeFilters({ timeTo: merged.timeTo });
  let nextFrom = fromCheck.valid && fromCheck.filters.timeFrom ? fromCheck.filters.timeFrom : '';
  let nextTo = toCheck.valid && toCheck.filters.timeTo ? toCheck.filters.timeTo : '';

  if (nextFrom && nextTo && nextFrom > nextTo) {
    nextFrom = '';
    nextTo = '';
  }

  if (nextFrom) params.set('timeFrom', nextFrom);
  else params.delete('timeFrom');

  if (nextTo) params.set('timeTo', nextTo);
  else params.delete('timeTo');

  return params;
}
