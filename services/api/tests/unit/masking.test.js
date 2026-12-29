import { describe, expect, it } from 'vitest';
import { maskEmail, maskPhone } from '../../src/modules/booking/masking.js';

describe('booking masking helpers', () => {
  describe('maskEmail', () => {
    it('masks a standard email keeping the first character and domain', () => {
      expect(maskEmail('nguyen@gmail.com')).toBe('n***@gmail.com');
    });

    it('masks a single-character local part', () => {
      expect(maskEmail('a@example.com')).toBe('a***@example.com');
    });

    it('trims surrounding whitespace before masking', () => {
      expect(maskEmail('  an@cinema.vn  ')).toBe('a***@cinema.vn');
    });

    it('returns *** when email is missing, blank, or missing @', () => {
      expect(maskEmail('')).toBe('***');
      expect(maskEmail('   ')).toBe('***');
      expect(maskEmail(null)).toBe('***');
      expect(maskEmail('invalid-email')).toBe('***');
      expect(maskEmail('@gmail.com')).toBe('***');
    });
  });

  describe('maskPhone', () => {
    it('masks a 10-digit domestic phone leaving the last 3 digits', () => {
      expect(maskPhone('0901234567')).toBe('*******567');
    });

    it('masks a +84 international phone leaving the last 3 digits', () => {
      expect(maskPhone('+84901234567')).toBe('*********567');
    });

    it('uses at least 3 asterisks for a 4-digit phone', () => {
      expect(maskPhone('1234')).toBe('***234');
    });

    it('trims whitespace before masking', () => {
      expect(maskPhone('  0901234567  ')).toBe('*******567');
    });

    it('returns *** when phone is missing, blank, or has 3 or fewer characters', () => {
      expect(maskPhone('')).toBe('***');
      expect(maskPhone('   ')).toBe('***');
      expect(maskPhone(undefined)).toBe('***');
      expect(maskPhone('123')).toBe('***');
    });
  });
});
