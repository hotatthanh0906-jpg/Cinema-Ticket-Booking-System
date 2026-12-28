import { describe, expect, it, vi } from 'vitest';
import { applyFormError, safeReturnPath } from '../src/features/auth/form-utils.js';
import { ApiError } from '../src/lib/api-error.js';

describe('safeReturnPath', () => {
  it.each([
    ['/me', '/me'],
    ['/me/bookings?page=2#latest', '/me/bookings?page=2#latest'],
    ['/admin/users', '/admin/users'],
    ['/me/../me/bookings', '/me/bookings'],
    ['https://example.com/me', '/me'],
    ['//example.com/me', '/me'],
    ['/\\example.com', '/me'],
    ['me', '/me'],
    ['', '/me'],
    [undefined, '/me'],
    [null, '/me'],
    [42, '/me'],
    ['/login?returnTo=/me', '/me'],
    ['/register#form', '/me'],
    ['/me/../login', '/me'],
  ])('normalizes %j to %s', (input, expected) => {
    expect(safeReturnPath(input)).toBe(expected);
  });

  it('uses the caller fallback when the destination is unsafe', () => {
    expect(safeReturnPath('//example.com', '/admin')).toBe('/admin');
  });
});

describe('applyFormError', () => {
  it('maps only known validation fields and preserves the root message', () => {
    const form = { setError: vi.fn() };
    const error = new ApiError({
      status: 422,
      message: 'Dữ liệu không hợp lệ',
      details: [
        { field: 'body.email', message: 'Email không hợp lệ' },
        { field: 'fullName', message: 'Thiếu họ tên' },
        { field: 'role', message: 'Không được đổi quyền' },
      ],
    });
    applyFormError(error, form, ['email', 'fullName']);
    expect(form.setError.mock.calls).toEqual([
      ['email', { type: 'server', message: 'Email không hợp lệ' }],
      ['fullName', { type: 'server', message: 'Thiếu họ tên' }],
      ['root.server', { type: 'server', message: 'Dữ liệu không hợp lệ' }],
    ]);
  });

  it('does not show an error for an aborted request', () => {
    const form = { setError: vi.fn() };
    applyFormError({ name: 'AbortError' }, form, ['email']);
    expect(form.setError).not.toHaveBeenCalled();
  });

  it('does not expose an unexpected exception to the form', () => {
    const form = { setError: vi.fn() };
    applyFormError(new Error('internal database details'), form, []);
    expect(form.setError).toHaveBeenCalledExactlyOnceWith('root.server', {
      type: 'server',
      message: 'Không thể thực hiện yêu cầu. Vui lòng thử lại.',
    });
  });

  it('does not treat non-validation API failures as field errors', () => {
    const form = { setError: vi.fn() };
    applyFormError(
      new ApiError({
        status: 500,
        message: 'Lỗi máy chủ',
        details: [{ field: 'email', message: 'x' }],
      }),
      form,
      ['email'],
    );
    expect(form.setError.mock.calls).toEqual([
      ['root.server', { type: 'server', message: 'Lỗi máy chủ' }],
    ]);
  });
});
