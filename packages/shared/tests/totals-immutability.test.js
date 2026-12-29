import { describe, expect, it } from 'vitest';
import { calculateTotals } from '../src/totals.js';

function basket() {
  return {
    seats: [{ id: 's1', row: 'A', number: 1, type: 'standard', price: 80000 }],
    combos: [{ id: 'c1', name: 'Bắp nước', price: 50000, quantity: 2 }],
  };
}

describe('calculateTotals input and snapshot isolation', () => {
  it('accepts frozen input without modifying nested values', () => {
    const input = basket();
    input.seats.forEach(Object.freeze);
    input.combos.forEach(Object.freeze);
    Object.freeze(input.seats);
    Object.freeze(input.combos);
    Object.freeze(input);
    expect(calculateTotals(input).totalAmount).toBe(180000);
    expect(input.combos[0].quantity).toBe(2);
  });

  it('keeps the result independent of later input mutations', () => {
    const input = basket();
    const result = calculateTotals(input);
    input.seats[0].price = 1;
    input.combos[0].quantity = 99;
    expect(result.seats[0].price).toBe(80000);
    expect(result.combos[0].quantity).toBe(2);
    expect(result.totalAmount).toBe(180000);
  });

  it('keeps repeated calls independent when a consumer mutates a result', () => {
    const input = basket();
    const first = calculateTotals(input);
    first.seats[0].price = 1;
    first.combos.length = 0;
    const second = calculateTotals(input);
    expect(second.seats[0].price).toBe(80000);
    expect(second.combos).toHaveLength(1);
    expect(second.totalAmount).toBe(180000);
  });

  it.each([NaN, Infinity, -Infinity, '80000'])('rejects invalid seat price %j', (price) => {
    const input = basket();
    input.seats[0].price = price;
    expect(() => calculateTotals(input)).toThrow(TypeError);
  });
});
