import { describe, expect, it } from 'vitest';
import { validateSeatLayout } from '../../../../packages/shared/src/catalog/seat-layout.js';
import { replaceSeatsSchema } from '../../src/modules/catalog/schema.js';

const STANDARD = Object.freeze({ row: 'A', number: 1, type: 'standard', colSpan: 1 });
const VIP = Object.freeze({ row: 'F', number: 1, type: 'vip', colSpan: 1 });
const COUPLE = Object.freeze({ row: 'H', number: 1, type: 'couple', colSpan: 2 });

describe('validateSeatLayout', () => {
  it('allows the same number in different rows without mutating the input', () => {
    const seats = Object.freeze([COUPLE, STANDARD, VIP]);
    expect(validateSeatLayout(seats)).toEqual([]);
  });

  it('allows adjacent couples at H1, H3, H5, H7 and H9 in any input order', () => {
    const row = [9, 3, 7, 1, 5].map((number) => ({ ...COUPLE, number }));
    expect(validateSeatLayout(row)).toEqual([]);
  });

  it.each([STANDARD, VIP, COUPLE])(
    'rejects a $type seat in the second column of a couple',
    (seat) => {
      const second = { ...seat, row: 'H', number: 2 };
      for (const layout of [
        [COUPLE, second],
        [second, COUPLE],
      ]) {
        expect(validateSeatLayout(layout).map((issue) => issue.path)).toEqual([[1, 'number']]);
      }
    },
  );

  it('allows a mixed row with an even starting column and an aisle', () => {
    expect(
      validateSeatLayout([
        STANDARD,
        { ...COUPLE, row: 'A', number: 2 },
        { ...VIP, row: 'A', number: 4 },
        { ...COUPLE, row: 'A', number: 6 },
      ]),
    ).toEqual([]);
  });

  it('reports one issue for a seat overlapping two occupied columns', () => {
    const seats = [STANDARD, { ...STANDARD, number: 2 }, { ...COUPLE, row: 'A' }];
    expect(validateSeatLayout(seats).map((issue) => issue.path)).toEqual([[2, 'number']]);
  });

  it('does not confuse multi-character rows with multi-digit seat numbers', () => {
    expect(
      validateSeatLayout([
        { ...STANDARD, row: 'A1', number: 2 },
        { ...STANDARD, number: 12 },
      ]),
    ).toEqual([]);
  });

  it('reports a duplicate even when the type changes and the seats are not adjacent', () => {
    const issues = validateSeatLayout([STANDARD, COUPLE, { ...VIP, row: 'A' }]);
    expect(issues.map((issue) => issue.path)).toEqual([[2, 'number']]);
  });

  it.each([STANDARD, VIP, COUPLE])('rejects incorrect width for $type', (seat) => {
    const issues = validateSeatLayout([{ ...seat, colSpan: seat.colSpan === 1 ? 2 : 1 }]);
    expect(issues.map((issue) => issue.path)).toEqual([[0, 'colSpan']]);
  });

  it('reports all duplicate positions and width errors in one pass', () => {
    const issues = validateSeatLayout([STANDARD, { ...STANDARD, colSpan: 2 }, STANDARD]);
    expect(issues.map((issue) => issue.path)).toEqual([
      [1, 'number'],
      [1, 'colSpan'],
      [2, 'number'],
    ]);
  });
});

describe('PUT /rooms/:id/seats body', () => {
  it('accepts a full IMAX chart without applying the booking limit', () => {
    const seats = [...'ABCDEFGHIJ'].flatMap((row) => {
      const template = row === 'J' ? COUPLE : row >= 'G' ? VIP : STANDARD;
      return Array.from({ length: 12 / template.colSpan }, (_, i) => ({
        ...template,
        row,
        number: i * template.colSpan + 1,
      }));
    });
    expect(seats).toHaveLength(114);
    expect(seats.filter((seat) => seat.row === 'J').map((seat) => seat.number)).toEqual([
      1, 3, 5, 7, 9, 11,
    ]);
    expect(replaceSeatsSchema.parse({ seats })).toEqual({ seats });
  });

  it('normalizes the row before checking for duplicates and points to the offending field', () => {
    const seats = [STANDARD, { ...STANDARD, row: ' a ', colSpan: 2 }];
    const result = replaceSeatsSchema.safeParse({ seats });
    expect(result.success).toBe(false);
    expect(result.error.issues.map((issue) => issue.path)).toEqual([
      ['seats', 1, 'number'],
      ['seats', 1, 'colSpan'],
    ]);
    expect(seats[1].row).toBe(' a ');
  });

  it.each([{}, { seats: [] }, { seats: null }, { seats: [STANDARD], roomId: 'other' }])(
    'rejects empty or malformed layouts %j',
    (body) => {
      expect(replaceSeatsSchema.safeParse(body).success).toBe(false);
    },
  );

  it.each([
    { row: ' ' },
    { row: 1 },
    { number: 0 },
    { number: -1 },
    { number: 1.5 },
    { number: '1' },
    { number: 2_147_483_648 },
    { type: 'premium' },
    { colSpan: 3 },
    { colSpan: 0 },
    { colSpan: 1.5 },
    { colSpan: undefined },
    { id: 'other' },
    { price: 80000 },
    { status: 'sold' },
  ])('rejects invalid or server-owned seat fields %j', (fields) => {
    const result = replaceSeatsSchema.safeParse({ seats: [{ ...STANDARD, ...fields }] });
    expect(result.success).toBe(false);
    expect(result.error.issues[0].path.slice(0, 2)).toEqual(['seats', 0]);
  });
});
