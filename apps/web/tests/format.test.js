import { describe, expect, it } from 'vitest';
import {
  formatVnd,
  formatDate,
  formatTime,
  formatDateTime,
} from '@/lib/format';

const UTC_TIME = '2026-12-20T12:30:00Z';

describe('formatVnd', () => {
  it.each([
    [95000, '95.000 ₫'],
    [0, '0 ₫'],
    [-95000, '-95.000 ₫'],
    [1500.5, '—'],
    ['95000', '—'],
    [null, '—'],
    [NaN, '—'],
    [Number.MAX_SAFE_INTEGER + 1, '—'],
  ])('định dạng %s thành %s', (value, expected) => {
    const result = formatVnd(value).replace(/\s+/gu, ' ');

    expect(result).toBe(expected);
  });
});

describe('formatDate', () => {
  it.each([
    [UTC_TIME, '20/12/2026'],
    ['2026-12-31T18:00:00Z', '01/01/2027'],
    ['2026-03-01T00:30:00+09:00', '28/02/2026'],
    ['2024-02-29T00:00:00Z', '29/02/2024'],
  ])('định dạng ngày %s thành %s', (value, expected) => {
    expect(formatDate(value)).toBe(expected);
  });
});

describe('formatTime', () => {
  it.each([
    [UTC_TIME, '19:30'],
    ['2026-12-20T17:00:00Z', '00:00'],
    ['2026-12-20T18:05:00Z', '01:05'],
  ])('định dạng giờ %s thành %s', (value, expected) => {
    expect(formatTime(value)).toBe(expected);
  });
});

describe('formatDateTime', () => {
  it.each([
    [UTC_TIME, '20/12/2026 19:30'],
    ['2026-12-31T18:00:00Z', '01/01/2027 01:00'],
  ])('định dạng ngày giờ %s thành %s', (value, expected) => {
    expect(formatDateTime(value)).toBe(expected);
  });
});

describe.each([
  ['formatDate', formatDate],
  ['formatTime', formatTime],
  ['formatDateTime', formatDateTime],
])('%s với dữ liệu không hợp lệ', (_name, format) => {
  it.each([
    null,
    undefined,
    '',
    'not-a-date',
    new Date('invalid'),
  ])('trả dấu gạch ngang cho %s', (value) => {
    expect(format(value)).toBe('—');
  });
});

it('nhận Date và giữ nguyên thời điểm đầu vào', () => {
  const date = new Date(UTC_TIME);
  const originalTime = date.getTime();

  expect(formatDate(date)).toBe('20/12/2026');
  expect(formatTime(date)).toBe('19:30');
  expect(formatDateTime(date)).toBe('20/12/2026 19:30');
  expect(date.getTime()).toBe(originalTime);
});