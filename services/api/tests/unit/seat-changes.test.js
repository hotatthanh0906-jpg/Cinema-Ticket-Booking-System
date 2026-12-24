import { describe, expect, it } from 'vitest';
import { planSeatChanges } from '../../src/modules/catalog/seat-changes.js';

const A1 = Object.freeze({ row: 'A', number: 1, type: 'standard', colSpan: 1 });
const A2 = Object.freeze({ ...A1, number: 2 });
const B1 = Object.freeze({ ...A1, row: 'B', type: 'vip' });
const CURRENT = Object.freeze([
  Object.freeze({ ...A1, id: 'first' }),
  Object.freeze({ ...A2, id: 'second' }),
]);
const EMPTY = { removedIds: [], changedIds: [], upserts: [] };

describe('planSeatChanges', () => {
  it('inserts every requested seat for a new room', () => {
    expect(planSeatChanges([], [A1, B1])).toEqual({ ...EMPTY, upserts: [A1, B1] });
  });

  it('does not rewrite unchanged seats', () => {
    expect(planSeatChanges(CURRENT, [A1, A2])).toEqual(EMPTY);
  });

  it('ignores array order', () => {
    expect(planSeatChanges(CURRENT, [A2, A1])).toEqual(EMPTY);
  });

  it('keeps the original ID for a type change', () => {
    const vip = { ...A1, type: 'vip' };
    expect(planSeatChanges(CURRENT, [vip, A2])).toEqual({
      ...EMPTY,
      changedIds: ['first'],
      upserts: [vip],
    });
  });

  it('includes width changes in the reference check', () => {
    const previous = [{ ...A1, id: 'first', colSpan: 2 }];
    expect(planSeatChanges(previous, [A1])).toEqual({
      ...EMPTY,
      changedIds: ['first'],
      upserts: [A1],
    });
  });

  it('only removes seats omitted from the new layout', () => {
    expect(planSeatChanges(CURRENT, [A1])).toEqual({ ...EMPTY, removedIds: ['second'] });
  });

  it('treats moving a seat to a different row as removal and insertion', () => {
    expect(planSeatChanges(CURRENT, [B1, A2])).toEqual({
      ...EMPTY,
      removedIds: ['first'],
      upserts: [B1],
    });
  });

  it('can add, change and remove seats in the same layout', () => {
    const couple = { ...A1, type: 'couple', colSpan: 2 };
    expect(planSeatChanges(CURRENT, [B1, couple])).toEqual({
      removedIds: ['second'],
      changedIds: ['first'],
      upserts: [B1, couple],
    });
  });
});
