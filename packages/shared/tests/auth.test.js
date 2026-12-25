import { describe, expect, it } from 'vitest';
import {
  loginBodySchema,
  passwordSchema,
  phoneSchema,
  registerBodySchema,
  verifyEmailBodySchema,
  resendVerificationBodySchema,
  refreshResponseSchema,
  forgotPasswordBodySchema,
  resetPasswordBodySchema,
  changePasswordBodySchema,
  authenticatedUserSchema,
} from '@cinema/shared/auth';

describe('task 1.4 request schemas', () => {
  it('forgot chuẩn hóa email', () => {
    expect(forgotPasswordBodySchema.parse({ email: ' AN@EXAMPLE.TEST ' })).toEqual({
      email: 'an@example.test',
    });
  });
  it.each([{}, { email: '' }, { email: null }, { email: 123 }, { email: 'not-email' }])(
    'forgot từ chối email không hợp lệ',
    (input) => {
      expect(forgotPasswordBodySchema.safeParse(input).success).toBe(false);
    },
  );
  it.each(['x', ' short ', 'a'.repeat(72), 'á'.repeat(36)])(
    'currentPassword dùng quy tắc login và giữ nguyên %s',
    (currentPassword) => {
      expect(
        changePasswordBodySchema.parse({ currentPassword, newPassword: 'NewPass123' })
          .currentPassword,
      ).toBe(currentPassword);
    },
  );
  it.each([undefined, null, '', 123, 'a'.repeat(73), 'á'.repeat(37)])(
    'currentPassword từ chối kiểu/rỗng/quá 72 byte',
    (currentPassword) => {
      const result = changePasswordBodySchema.safeParse({
        currentPassword,
        newPassword: 'NewPass123',
      });
      expect(result.success).toBe(false);
      expect(result.error.issues.some((issue) => issue.path[0] === 'currentPassword')).toBe(true);
    },
  );
  it.each(['short1', 'abcdefgh', '12345678', 'a'.repeat(72) + '1', null])(
    'newPassword áp quy tắc tạo mới ở cả change/reset',
    (newPassword) => {
      expect(
        changePasswordBodySchema.safeParse({ currentPassword: 'x', newPassword }).success,
      ).toBe(false);
      expect(resetPasswordBodySchema.safeParse({ token: 'test-token', newPassword }).success).toBe(
        false,
      );
    },
  );
  it('reset giữ nguyên token và chỉ lấy trường hợp đồng', () => {
    expect(
      resetPasswordBodySchema.parse({
        token: ' test-only-token ',
        newPassword: 'NewPass123',
        userId: 'ignored',
      }),
    ).toEqual({ token: ' test-only-token ', newPassword: 'NewPass123' });
  });
  it.each([undefined, null, '', 123])('reset token bắt buộc là chuỗi không rỗng', (token) => {
    expect(resetPasswordBodySchema.safeParse({ token, newPassword: 'NewPass123' }).success).toBe(
      false,
    );
  });
  it.each([
    [{ id: '11111111-1111-4111-8111-111111111111', role: 'customer' }, true],
    [{ id: '11111111-1111-4111-8111-111111111111', role: 'admin', cinemaId: null }, true],
    [
      {
        id: '11111111-1111-4111-8111-111111111111',
        role: 'manager',
        cinemaId: '22222222-2222-4222-8222-222222222222',
      },
      true,
    ],
    [undefined, false],
    [{}, false],
    [{ id: 'wrong', role: 'customer' }, false],
    [{ id: '11111111-1111-4111-8111-111111111111', role: 'guest' }, false],
    [{ id: '11111111-1111-4111-8111-111111111111', role: 'staff' }, false],
    [
      {
        id: '11111111-1111-4111-8111-111111111111',
        role: 'customer',
        cinemaId: '22222222-2222-4222-8222-222222222222',
      },
      false,
    ],
  ])('kiểm tra danh tính req.user %j', (user, expected) => {
    expect(authenticatedUserSchema.safeParse(user).success).toBe(expected);
  });
});

describe('refreshResponseSchema', () => {
  const data = {
    accessToken: 'test-only-access-token',
    expiresIn: 900,
    user: {
      id: '11111111-1111-4111-8111-111111111111',
      email: 'an@example.test',
      fullName: 'Nguyễn Văn An',
      role: 'customer',
      cinemaId: null,
    },
  };
  it('chấp nhận cấu trúc refresh có hồ sơ', () => {
    expect(refreshResponseSchema.parse({ data })).toEqual({ data });
  });
  it.each([
    { ...data, accessToken: '' },
    { ...data, expiresIn: 901 },
    { ...data, refreshSession: { token: 'test-only-refresh-token' } },
    { ...data, user: { ...data.user, passwordHash: 'test-only-hash' } },
    { ...data, user: { ...data.user, tokenHash: 'test-only-hash' } },
    { ...data, user: undefined },
    { ...data, user: { ...data.user, role: 'guest' } },
  ])('từ chối DTO sai hoặc trường nội bộ', (input) => {
    expect(refreshResponseSchema.safeParse({ data: input }).success).toBe(false);
  });
});

describe('loginBodySchema', () => {
  const validInput = {
    email: 'an@example.test',
    password: 'abc12345',
  };

  it('chấp nhận dữ liệu hợp lệ', () => {
    expect(loginBodySchema.parse(validInput)).toEqual(validInput);
  });

  it('chuẩn hóa email có khoảng trắng và chữ hoa', () => {
    const result = loginBodySchema.parse({
      ...validInput,
      email: '  AN@EXAMPLE.TEST  ',
    });

    expect(result.email).toBe('an@example.test');
  });

  it('giữ nguyên khoảng trắng trong mật khẩu', () => {
    const result = loginBodySchema.parse({
      ...validInput,
      password: '  abc12345  ',
    });

    expect(result.password).toBe('  abc12345  ');
  });

  it.each([
    ['thiếu email', { password: validInput.password }, 'email'],
    ['email sai định dạng', { ...validInput, email: 'sai-email' }, 'email'],
    ['thiếu mật khẩu', { email: validInput.email }, 'password'],
    ['mật khẩu rỗng', { ...validInput, password: '' }, 'password'],
    ['mật khẩu là số', { ...validInput, password: 12345678 }, 'password'],
  ])('từ chối khi %s', (_name, input, field) => {
    const result = loginBodySchema.safeParse(input);

    expect(result.success).toBe(false);
    expect(result.error.issues).toContainEqual(expect.objectContaining({ path: [field] }));
  });
});

describe('passwordSchema', () => {
  it.each([
    ['chấp nhận đúng 8 ký tự có chữ và số', 'abc12345', true],
    ['chấp nhận chữ tiếng Việt', 'ááááááá1', true],
    ['giữ nguyên khoảng trắng', '  abc12345  ', true],
    ['từ chối mật khẩu chỉ có 7 ký tự', 'abc1234', false],
    ['từ chối mật khẩu không có chữ', '12345678', false],
    ['từ chối mật khẩu không có số', 'abcdefgh', false],
    ['từ chối chuỗi rỗng', '', false],
    ['từ chối dữ liệu kiểu số', 12345678, false],
  ])('%s', (_name, input, expectedSuccess) => {
    const result = passwordSchema.safeParse(input);

    expect(result.success).toBe(expectedSuccess);

    if (result.success) {
      expect(result.data).toBe(input);
    }
  });
});

describe('phoneSchema', () => {
  it.each([
    ['không cung cấp', undefined, undefined],
    ['chuỗi rỗng', '', undefined],
    ['chỉ có khoảng trắng', '   ', undefined],
    ['số bắt đầu bằng 0', '0901234567', '+84901234567'],
    ['số bắt đầu bằng +84', '+84901234567', '+84901234567'],
    ['khoảng trắng hai đầu', ' 0901234567 ', '+84901234567'],
    ['số nội địa 11 chữ số', '02812345678', '+842812345678'],
  ])('chấp nhận %s', (_name, input, expected) => {
    expect(phoneSchema.parse(input)).toBe(expected);
  });

  it.each([
    ['null', null],
    ['dữ liệu kiểu số', 901234567],
    ['thừa số 0 sau +84', '+840901234567'],
    ['khoảng trắng ở giữa', '090 1234567'],
    ['quá ít chữ số', '090123456'],
    ['quá nhiều chữ số', '090123456789'],
  ])('từ chối %s', (_name, input) => {
    expect(phoneSchema.safeParse(input).success).toBe(false);
  });
});

describe('registerBodySchema', () => {
  const validInput = {
    email: 'an@example.test',
    password: 'abc12345',
    fullName: 'Nguyễn Văn An',
  };

  it('chấp nhận đăng ký không có số điện thoại', () => {
    expect(registerBodySchema.parse(validInput)).toEqual(validInput);
  });

  it('chuẩn hóa email, họ tên và số điện thoại', () => {
    const result = registerBodySchema.parse({
      ...validInput,
      email: '  AN@EXAMPLE.TEST  ',
      fullName: '  Nguyễn Văn An  ',
      phone: '0901234567',
    });

    expect(result).toEqual({
      ...validInput,
      phone: '+84901234567',
    });
  });

  it('loại bỏ role và status do client gửi', () => {
    const result = registerBodySchema.parse({
      ...validInput,
      role: 'admin',
      status: 'active',
    });

    expect(result).toEqual(validInput);
  });

  it.each([
    ['thiếu họ tên', { ...validInput, fullName: undefined }, 'fullName'],
    ['họ tên chỉ có khoảng trắng', { ...validInput, fullName: '   ' }, 'fullName'],
    ['họ tên là số', { ...validInput, fullName: 123 }, 'fullName'],
    ['mật khẩu quá ngắn', { ...validInput, password: 'abc1234' }, 'password'],
    ['số điện thoại sai', { ...validInput, phone: 'sai-so' }, 'phone'],
  ])('từ chối khi %s', (_name, input, field) => {
    const result = registerBodySchema.safeParse(input);

    expect(result.success).toBe(false);
    expect(result.error.issues).toContainEqual(expect.objectContaining({ path: [field] }));
  });
});

describe('verifyEmailBodySchema', () => {
  it('giữ nguyên nội dung token', () => {
    const input = { token: ' AbC_123-example ' };

    expect(verifyEmailBodySchema.parse(input)).toEqual(input);
  });

  it.each([
    ['thiếu token', {}],
    ['token rỗng', { token: '' }],
    ['token là số', { token: 123 }],
  ])('từ chối khi %s', (_name, input) => {
    const result = verifyEmailBodySchema.safeParse(input);

    expect(result.success).toBe(false);
    expect(result.error.issues).toContainEqual(expect.objectContaining({ path: ['token'] }));
  });
});

describe('resendVerificationBodySchema', () => {
  it('chuẩn hóa email', () => {
    const result = resendVerificationBodySchema.parse({
      email: '  AN@EXAMPLE.TEST  ',
    });

    expect(result).toEqual({ email: 'an@example.test' });
  });

  it.each([
    ['thiếu email', {}],
    ['email sai định dạng', { email: 'sai-email' }],
    ['email là số', { email: 123 }],
  ])('từ chối khi %s', (_name, input) => {
    const result = resendVerificationBodySchema.safeParse(input);

    expect(result.success).toBe(false);
    expect(result.error.issues).toContainEqual(expect.objectContaining({ path: ['email'] }));
  });
});

describe.each([
  ['đăng ký', registerBodySchema, { email: 'an@example.test', fullName: 'Nguyễn Văn An' }],
  ['đăng nhập', loginBodySchema, { email: 'an@example.test' }],
])('giới hạn mật khẩu khi %s', (_name, schema, baseBody) => {
  it.each([
    ['ASCII đúng 72 byte', 'a'.repeat(71) + '1', true],
    ['ASCII vượt 72 byte', 'a'.repeat(72) + '1', false],
    ['Unicode đúng 72 byte', 'á'.repeat(35) + 'a1', true],
    ['Unicode vượt 72 byte', 'á'.repeat(35) + 'ab1', false],
  ])('%s', (_label, password, expectedSuccess) => {
    const result = schema.safeParse({
      ...baseBody,
      password,
    });

    expect(result.success).toBe(expectedSuccess);

    if (result.success) {
      expect(result.data.password).toBe(password);
    } else {
      expect(result.error.issues).toContainEqual(
        expect.objectContaining({
          path: ['password'],
          message: 'Mật khẩu không được vượt quá 72 byte UTF-8',
        }),
      );
    }
  });
});
