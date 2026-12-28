import { describe, expect, it } from 'vitest';
import { validateSelection } from '../src/seat-rules.js';

describe('validateSelection ordering and immutability', () => {
  const row = ['A1', 'A2', 'A3', 'A4'].map((id, index) =>
    Object.freeze({ id, row: 'A', number: index + 1, status: 'available', colSpan: 1 }),
  );

  it('does not sort frozen room or selection arrays in place', () => {
    const seats = Object.freeze([row[2], row[0], row[3], row[1]]);
    const selected = Object.freeze(['A2', 'A1']);
    expect(validateSelection(seats, selected).valid).toBe(true);
    expect(seats.map((seat) => seat.id)).toEqual(['A3', 'A1', 'A4', 'A2']);
    expect(selected).toEqual(['A2', 'A1']);
  });

  it.each([
    ['A1', 'A2'],
    ['A2', 'A1'],
    ['A1', 'A3'],
    ['A3', 'A1'],
  ])('preserves the decision for room permutations with %j, %j', (first, second) => {
    expect(validateSelection([...row].reverse(), [first, second])).toEqual(
      validateSelection(row, [first, second]),
    );
  });

  it('ignores malformed room entries without changing a valid selection', () => {
    expect(validateSelection([null, {}, ...row], ['A1', 'A2'])).toEqual(
      validateSelection(row, ['A1', 'A2']),
    );
  });
});
