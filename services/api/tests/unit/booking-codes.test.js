import { describe, expect, it, vi } from 'vitest';
import {
  BOOKING_CODE_ALPHABET,
  BOOKING_CODE_LENGTH,
  TICKET_CODE_LENGTH,
  generateBookingCode,
  generateTicketCode,
  isValidBookingCode,
  isValidTicketCode,
  normalizeBookingCode,
} from '../../src/modules/booking/booking-codes.js';

describe('booking-codes', () => {
  it('1. exports expected alphabet and length constants', () => {
    expect(BOOKING_CODE_ALPHABET).toBe('ABCDEFGHJKLMNPQRSTUVWXYZ23456789');
    expect(BOOKING_CODE_ALPHABET).not.toMatch(/[IO01]/);
    expect(BOOKING_CODE_LENGTH).toBe(8);
    expect(TICKET_CODE_LENGTH).toBe(20);
  });

  it('2. generateBookingCode returns an 8-character string using only alphabet characters', () => {
    const code = generateBookingCode();
    expect(code).toHaveLength(BOOKING_CODE_LENGTH);
    expect(isValidBookingCode(code)).toBe(true);
  });

  it('3. generateBookingCode never emits I, O, 0, or 1 across 2000 samples', () => {
    for (let i = 0; i < 2000; i += 1) {
      const code = generateBookingCode();
      expect(code).toHaveLength(BOOKING_CODE_LENGTH);
      expect(code).not.toMatch(/[IO01]/);
      expect(isValidBookingCode(code)).toBe(true);
    }
  });

  it('4. generateBookingCode produces 2000 distinct codes in a sample of 2000', () => {
    const codes = new Set();
    for (let i = 0; i < 2000; i += 1) {
      codes.add(generateBookingCode());
    }
    expect(codes.size).toBe(2000);
  });

  it('5. generateBookingCode uses injected randomInt with alphabet length', () => {
    const alwaysZero = vi.fn(() => 0);
    expect(generateBookingCode(alwaysZero)).toBe('A'.repeat(BOOKING_CODE_LENGTH));
    expect(alwaysZero).toHaveBeenCalledTimes(BOOKING_CODE_LENGTH);
    for (const call of alwaysZero.mock.calls) {
      expect(call).toEqual([BOOKING_CODE_ALPHABET.length]);
    }
  });

  it('6. generateBookingCode maps sequential injected indices deterministically', () => {
    let idx = 0;
    const seq = () => idx++;
    expect(generateBookingCode(seq)).toBe(BOOKING_CODE_ALPHABET.slice(0, BOOKING_CODE_LENGTH));
  });

  it('7. generateTicketCode returns a 20-character valid code', () => {
    const code = generateTicketCode();
    expect(code).toHaveLength(TICKET_CODE_LENGTH);
    expect(isValidTicketCode(code)).toBe(true);
  });

  it('8. generateTicketCode uses injected randomInt with alphabet length', () => {
    const alwaysLast = vi.fn(() => BOOKING_CODE_ALPHABET.length - 1);
    expect(generateTicketCode(alwaysLast)).toBe('9'.repeat(TICKET_CODE_LENGTH));
    expect(alwaysLast).toHaveBeenCalledTimes(TICKET_CODE_LENGTH);
    for (const call of alwaysLast.mock.calls) {
      expect(call).toEqual([BOOKING_CODE_ALPHABET.length]);
    }
  });

  it('9. generateTicketCode never emits I, O, 0, or 1 and stays unique across 500 samples', () => {
    const codes = new Set();
    for (let i = 0; i < 500; i += 1) {
      const code = generateTicketCode();
      expect(code).not.toMatch(/[IO01]/);
      expect(isValidTicketCode(code)).toBe(true);
      codes.add(code);
    }
    expect(codes.size).toBe(500);
  });

  it('10. normalizeBookingCode uppercases and strips whitespace and hyphens everywhere', () => {
    expect(normalizeBookingCode(' cb7k-9q2m ')).toBe('CB7K9Q2M');
    expect(normalizeBookingCode('ab - cd\tef\n23')).toBe('ABCDEF23');
    expect(normalizeBookingCode('---')).toBe('');
    expect(normalizeBookingCode('')).toBe('');
  });

  it('11. normalizeBookingCode preserves lookalike characters without substituting them', () => {
    expect(normalizeBookingCode('io01-ab23')).toBe('IO01AB23');
  });

  it('12. normalizeBookingCode returns null for non-string inputs', () => {
    expect(normalizeBookingCode(null)).toBeNull();
    expect(normalizeBookingCode(undefined)).toBeNull();
    expect(normalizeBookingCode(12345678)).toBeNull();
    expect(normalizeBookingCode({})).toBeNull();
    expect(normalizeBookingCode(['CB7K9Q2M'])).toBeNull();
  });

  it('13. isValidBookingCode validates exact length, alphabet, and uppercase strictly', () => {
    expect(isValidBookingCode('CB7K9Q2M')).toBe(true);
    expect(isValidBookingCode('cb7k9q2m')).toBe(false);
    expect(isValidBookingCode('CB7K9Q2')).toBe(false);
    expect(isValidBookingCode('CB7K9Q2MA')).toBe(false);
    expect(isValidBookingCode('CB7K-9Q2')).toBe(false);
    expect(isValidBookingCode('CB7K9Q2O')).toBe(false);
    expect(isValidBookingCode('CB7K9Q2I')).toBe(false);
    expect(isValidBookingCode('CB7K9Q20')).toBe(false);
    expect(isValidBookingCode('CB7K9Q21')).toBe(false);
    expect(isValidBookingCode(null)).toBe(false);
  });

  it('14. isValidTicketCode validates exact 20-character alphabet codes strictly', () => {
    expect(isValidTicketCode('ABCDEFGHJKLMNPQRSTUV')).toBe(true);
    expect(isValidTicketCode('abcdefghjklmnpqrstuv')).toBe(false);
    expect(isValidTicketCode('ABCDEFGHJKLMNPQRSTU')).toBe(false);
    expect(isValidTicketCode('ABCDEFGHJKLMNPQRSTUVW')).toBe(false);
    expect(isValidTicketCode('ABCDEFGHJKLMNPQRSTU0')).toBe(false);
    expect(isValidTicketCode('ABCDEFGHJKLMNPQRSTUI')).toBe(false);
    expect(isValidTicketCode(undefined)).toBe(false);
  });
});
