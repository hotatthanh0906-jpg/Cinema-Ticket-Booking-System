const LOCALE = 'vi-VN';
const TIME_ZONE = 'Asia/Ho_Chi_Minh';
const EMPTY_VALUE = '—';

const vndFormatter = new Intl.NumberFormat(LOCALE, {
  style: 'currency',
  currency: 'VND',
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});

const dateFormatter = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

const timeFormatter = new Intl.DateTimeFormat(LOCALE, {
  timeZone: TIME_ZONE,
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

function toDate(value) {
  if (!(value instanceof Date) && typeof value !== 'string') {
    return null;
  }

  const date = value instanceof Date ? value : new Date(value);

  return Number.isNaN(date.getTime()) ? null : date;
}

export function formatVnd(value) {
  return Number.isSafeInteger(value)
    ? vndFormatter.format(value)
    : EMPTY_VALUE;
}

export function formatDate(value) {
  const date = toDate(value);

  return date ? dateFormatter.format(date) : EMPTY_VALUE;
}

export function formatTime(value) {
  const date = toDate(value);

  return date ? timeFormatter.format(date) : EMPTY_VALUE;
}

export function formatDateTime(value) {
  const date = toDate(value);

  return date
    ? `${dateFormatter.format(date)} ${timeFormatter.format(date)}`
    : EMPTY_VALUE;
}