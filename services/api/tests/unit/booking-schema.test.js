import { describe, expect, it } from 'vitest';
import {
  createBookingBodySchema,
  getBookingSchema,
} from '../../src/modules/booking/booking.schema.js';

const HOLD_ID = '11111111-1111-4111-8111-111111111111';
const COMBO_1 = '22222222-2222-4222-8222-222222222222';
const COMBO_2 = '33333333-3333-4333-8333-333333333333';

describe('booking.schema', () => {
  it('accepts valid body without combos and normalizes phone and email', () => {
    const result = createBookingBodySchema.safeParse({
      holdId: HOLD_ID,
      contact: {
        fullName: '  Nguyễn Văn An  ',
        email: '  AN@Example.COM ',
        phone: '0901234567',
      },
    });

    expect(result.success).toBe(true);
    expect(result.data).toEqual({
      holdId: HOLD_ID,
      contact: {
        fullName: 'Nguyễn Văn An',
        email: 'an@example.com',
        phone: '+84901234567',
      },
      combos: [],
    });
  });

  it('accepts valid combos array', () => {
    const result = createBookingBodySchema.safeParse({
      holdId: HOLD_ID,
      contact: {
        fullName: 'Nguyễn Văn An',
        email: 'an@example.com',
        phone: '+84901234567',
      },
      combos: [
        { comboId: COMBO_1, quantity: 2 },
        { comboId: COMBO_2, quantity: 1 },
      ],
    });

    expect(result.success).toBe(true);
    expect(result.data.combos).toHaveLength(2);
  });

  it('rejects missing or blank phone', () => {
    const blank = createBookingBodySchema.safeParse({
      holdId: HOLD_ID,
      contact: { fullName: 'An', email: 'an@example.com', phone: '   ' },
    });
    expect(blank.success).toBe(false);
  });

  it('rejects invalid holdId UUID', () => {
    const result = createBookingBodySchema.safeParse({
      holdId: 'not-a-uuid',
      contact: { fullName: 'An', email: 'an@example.com', phone: '0901234567' },
    });
    expect(result.success).toBe(false);
  });

  it('rejects duplicate comboId entries', () => {
    const result = createBookingBodySchema.safeParse({
      holdId: HOLD_ID,
      contact: { fullName: 'An', email: 'an@example.com', phone: '0901234567' },
      combos: [
        { comboId: COMBO_1, quantity: 1 },
        { comboId: COMBO_1, quantity: 2 },
      ],
    });
    expect(result.success).toBe(false);
  });

  it('rejects non-positive combo quantity', () => {
    const result = createBookingBodySchema.safeParse({
      holdId: HOLD_ID,
      contact: { fullName: 'An', email: 'an@example.com', phone: '0901234567' },
      combos: [{ comboId: COMBO_1, quantity: 0 }],
    });
    expect(result.success).toBe(false);
  });

  it('validates booking id param schema', () => {
    expect(getBookingSchema.safeParse({ params: { id: HOLD_ID } }).success).toBe(true);
    expect(getBookingSchema.safeParse({ params: { id: 'bad' } }).success).toBe(false);
  });
});
