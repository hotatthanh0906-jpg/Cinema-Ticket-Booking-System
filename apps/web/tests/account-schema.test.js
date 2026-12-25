import { describe, expect, it } from 'vitest';
import { safeReturnPath } from '@/features/auth/form-utils';
import { resetPasswordFormSchema, changePasswordFormSchema } from '@/features/auth/password-schema';
import { updateProfileSchema } from '@/features/account/account-schema';

describe('đường dẫn sau đăng nhập', () => {
  it.each([
    'https://evil.test',
    '//evil.test',
    '/\\evil.test',
    'javascript:alert(1)',
    '',
    null,
    '/login',
    '/register',
    '/a/..//evil.test',
    '/\n/evil.test',
  ])('từ chối redirect ngoài ứng dụng %j', (path) => {
    expect(safeReturnPath(path)).toBe('/me');
  });
  it('giữ query/hash nội bộ và hỗ trợ fallback theo vai trò', () => {
    expect(safeReturnPath('/me/bookings?page=2#history')).toBe('/me/bookings?page=2#history');
    expect(safeReturnPath(null, '/admin')).toBe('/admin');
  });
});

describe('schema form mật khẩu và hồ sơ', () => {
  const input = { token: 'test-only', newPassword: 'NewPass123', confirmPassword: 'NewPass123' };
  it('chấp nhận mật khẩu mới đúng', () =>
    expect(resetPasswordFormSchema.safeParse(input).success).toBe(true));
  it.each([
    { token: '' },
    { newPassword: 'short' },
    { newPassword: 'abcdefgh', confirmPassword: 'abcdefgh' },
    { newPassword: '12345678', confirmPassword: '12345678' },
    { confirmPassword: 'other' },
    { newPassword: 'á'.repeat(37) + '1', confirmPassword: 'á'.repeat(37) + '1' },
  ])('chặn reset sai %j', (change) =>
    expect(resetPasswordFormSchema.safeParse({ ...input, ...change }).success).toBe(false),
  );
  it('currentPassword không áp lại rule tạo mật khẩu', () =>
    expect(
      changePasswordFormSchema.safeParse({
        currentPassword: 'x',
        newPassword: input.newPassword,
        confirmPassword: input.confirmPassword,
      }).success,
    ).toBe(true));
  it('giữ phone rỗng hợp lệ và từ chối null', () => {
    expect(updateProfileSchema.safeParse({ fullName: 'An', phone: '' }).success).toBe(true);
    expect(updateProfileSchema.safeParse({ fullName: 'An', phone: null }).success).toBe(false);
  });
});
