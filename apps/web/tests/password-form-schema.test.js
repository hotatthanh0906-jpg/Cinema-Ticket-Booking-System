import { describe, expect, it } from 'vitest';
import {
  changePasswordFormSchema,
  resetPasswordFormSchema,
} from '../src/features/auth/password-schema.js';

describe.each([
  ['reset', resetPasswordFormSchema, { token: 'opaque-test-token' }],
  ['change', changePasswordFormSchema, { currentPassword: 'x' }],
])('%s password confirmation', (_name, schema, extra) => {
  const input = { ...extra, newPassword: 'Newpass123', confirmPassword: 'Newpass123' };

  it('accepts matching passwords', () => {
    expect(schema.safeParse(input).success).toBe(true);
  });

  it('attaches a mismatch to confirmPassword', () => {
    const result = schema.safeParse({ ...input, confirmPassword: 'Different123' });
    expect(result.success).toBe(false);
    expect(result.error.issues.some((issue) => issue.path[0] === 'confirmPassword')).toBe(true);
  });

  it.each(['', undefined])('rejects missing confirmation %j', (confirmPassword) => {
    expect(schema.safeParse({ ...input, confirmPassword }).success).toBe(false);
  });

  it.each(['short1', 'onlyletters', '12345678', `${'é'.repeat(36)}1`])(
    'keeps the shared new-password policy for %j',
    (newPassword) => {
      expect(
        schema.safeParse({ ...input, newPassword, confirmPassword: newPassword }).success,
      ).toBe(false);
    },
  );

  it('accepts a new password at the UTF-8 byte boundary', () => {
    const newPassword = `${'é'.repeat(35)}a1`;
    expect(schema.safeParse({ ...input, newPassword, confirmPassword: newPassword }).success).toBe(
      true,
    );
  });
});

describe('password form credentials', () => {
  it('requires a nonempty reset token', () => {
    expect(
      resetPasswordFormSchema.safeParse({
        token: '',
        newPassword: 'Newpass123',
        confirmPassword: 'Newpass123',
      }).success,
    ).toBe(false);
  });

  it('allows a short legacy current password without weakening the new-password rule', () => {
    expect(
      changePasswordFormSchema.safeParse({
        currentPassword: 'x',
        newPassword: 'Newpass123',
        confirmPassword: 'Newpass123',
      }).success,
    ).toBe(true);
  });
});
