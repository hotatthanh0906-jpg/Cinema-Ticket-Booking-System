import { formatDate, formatDateTime, formatTime } from '@/lib/format';

export const SHOWTIME_CLEANUP_MINUTES = 15;
export const VIETNAM_UTC_OFFSET = '+07:00';
const VIETNAM_OFFSET_MS = 7 * 60 * 60 * 1000;
const MINUTE_MS = 60_000;

const LOCAL_DATETIME_RE = /^(\d{4})-(\d{2})-(\d{2})T([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/;
const ISO_DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const TIME_HM_RE = /^([01]\d|2[0-3]):([0-5]\d)$/;

const VIETNAM_WEEKDAY_FMT = new Intl.DateTimeFormat('vi-VN', {
  timeZone: 'Asia/Ho_Chi_Minh',
  weekday: 'short',
});

function pad2(value) {
  return String(value).padStart(2, '0');
}

function pad4(value) {
  return String(value).padStart(4, '0');
}

export function isValidCalendarDate(value) {
  if (typeof value !== 'string') return false;
  const match = ISO_DATE_RE.exec(value.trim());
  if (!match) return false;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || year > 9999 || month < 1 || month > 12 || day < 1 || day > 31) {
    return false;
  }
  const utc = new Date(Date.UTC(year, month - 1, day));
  return (
    utc.getUTCFullYear() === year && utc.getUTCMonth() === month - 1 && utc.getUTCDate() === day
  );
}

export function isValidTimeHm(value) {
  return typeof value === 'string' && TIME_HM_RE.test(value.trim());
}

/**
 * Extracts Vietnam (UTC+7) wall-clock parts from an epoch timestamp using pure UTC math,
 * completely independent of the browser's local timezone.
 */
function getVietnamPartsFromMs(epochMs) {
  if (!Number.isFinite(epochMs)) return null;
  const shifted = new Date(epochMs + VIETNAM_OFFSET_MS);
  const year = shifted.getUTCFullYear();
  if (year < 1 || year > 9999) return null;
  const month = shifted.getUTCMonth() + 1;
  const day = shifted.getUTCDate();
  const hour = shifted.getUTCHours();
  const minute = shifted.getUTCMinutes();
  const second = shifted.getUTCSeconds();

  return {
    year,
    month,
    day,
    hour,
    minute,
    second,
    date: `${pad4(year)}-${pad2(month)}-${pad2(day)}`,
    displayDate: `${pad2(day)}/${pad2(month)}/${pad4(year)}`,
    time: `${pad2(hour)}:${pad2(minute)}`,
    datetimeLocal: `${pad4(year)}-${pad2(month)}-${pad2(day)}T${pad2(hour)}:${pad2(minute)}`,
  };
}

export function isoToVietnamDatetimeLocal(isoString) {
  if (typeof isoString !== 'string' || !isoString.trim()) return '';
  const epochMs = Date.parse(isoString.trim());
  if (!Number.isFinite(epochMs)) return '';
  return getVietnamPartsFromMs(epochMs)?.datetimeLocal ?? '';
}

export function vietnamDatetimeLocalToIso(localValue) {
  if (typeof localValue !== 'string') return null;
  const match = LOCAL_DATETIME_RE.exec(localValue.trim());
  if (!match) return null;

  const [, yearStr, monthStr, dayStr, hourStr, minuteStr] = match;
  const datePart = `${yearStr}-${monthStr}-${dayStr}`;
  if (!isValidCalendarDate(datePart)) return null;

  const iso = `${datePart}T${hourStr}:${minuteStr}:00${VIETNAM_UTC_OFFSET}`;
  const epochMs = Date.parse(iso);
  if (!Number.isFinite(epochMs)) return null;
  const utcYear = new Date(epochMs).getUTCFullYear();
  if (utcYear < 1 || utcYear > 9999) return null;

  return iso;
}

export function getVietnamTodayDate(clock = new Date()) {
  const epochMs = clock instanceof Date ? clock.getTime() : Date.parse(String(clock));
  const safeMs = Number.isFinite(epochMs) ? epochMs : Date.now();
  return getVietnamPartsFromMs(safeMs)?.date ?? '';
}

export function computeBlockedUntilIso(endsAtIso) {
  if (typeof endsAtIso !== 'string' || !endsAtIso.trim()) return null;
  const endsMs = Date.parse(endsAtIso.trim());
  if (!Number.isFinite(endsMs)) return null;
  const blocked = new Date(endsMs + SHOWTIME_CLEANUP_MINUTES * MINUTE_MS);
  if (blocked.getUTCFullYear() < 1 || blocked.getUTCFullYear() > 9999) return null;
  return blocked.toISOString();
}

export function computeProjectedSchedule(startsAtLocal, durationMinutes) {
  const startsAtIso = vietnamDatetimeLocalToIso(startsAtLocal);
  if (!startsAtIso) return null;
  if (!Number.isSafeInteger(durationMinutes) || durationMinutes <= 0) return null;

  const startMs = Date.parse(startsAtIso);
  const endMs = startMs + durationMinutes * MINUTE_MS;
  const blockedMs = endMs + SHOWTIME_CLEANUP_MINUTES * MINUTE_MS;

  const startParts = getVietnamPartsFromMs(startMs);
  const endParts = getVietnamPartsFromMs(endMs);
  const blockedParts = getVietnamPartsFromMs(blockedMs);
  if (!startParts || !endParts || !blockedParts) return null;

  return {
    startsAtIso,
    endsAtIso: new Date(endMs).toISOString(),
    blockedUntilIso: new Date(blockedMs).toISOString(),
    startDate: startParts.displayDate,
    startTime: startParts.time,
    endDate: endParts.displayDate,
    endTime: endParts.time,
    blockedUntilDate: blockedParts.displayDate,
    blockedUntilTime: blockedParts.time,
    endCrossesDay: endParts.date !== startParts.date,
    blockedCrossesDay: blockedParts.date !== startParts.date,
  };
}

export function formatVietnamWeekdayDate(isoString) {
  if (typeof isoString !== 'string' || !isoString.trim()) return '—';
  const epochMs = Date.parse(isoString.trim());
  if (!Number.isFinite(epochMs)) return '—';
  const dateObj = new Date(epochMs);
  const weekday = VIETNAM_WEEKDAY_FMT.format(dateObj);
  return `${weekday}, ${formatDate(dateObj)}`;
}

export function isSameVietnamDate(isoA, isoB) {
  const partsA = getVietnamPartsFromMs(Date.parse(String(isoA ?? '')));
  const partsB = getVietnamPartsFromMs(Date.parse(String(isoB ?? '')));
  if (!partsA || !partsB) return true;
  return partsA.date === partsB.date;
}

export { formatDate, formatDateTime, formatTime };
