import { z } from 'zod';

export const emailSchema = z
  .string({ error: 'Vui lòng nhập email' })
  .trim()
  .toLowerCase()
  .pipe(z.email({ error: 'Email không đúng định dạng' }))
  .meta({
    format: 'email',
    description: 'Email được bỏ khoảng trắng hai đầu và chuyển thành chữ thường.',
  });

export const phoneSchema = z
  .preprocess(
    (value) => {
      if (typeof value !== 'string') {
        return value;
      }

      const trimmed = value.trim();

      return trimmed === '' ? undefined : trimmed;
    },
    z
      .string({ error: 'Số điện thoại phải là chuỗi' })
      .regex(/^(?:0|\+84)[1-9][0-9]{8,9}$/, {
        error: 'Số điện thoại phải có dạng 0… hoặc +84…',
      })
      .transform((value) => (value.startsWith('0') ? `+84${value.slice(1)}` : value))
      .optional(),
  )
  .meta({
    pattern: /^\s*(?:(?:0|\+84)[1-9][0-9]{8,9})?\s*$/.source,
    description:
      'Không bắt buộc. Nhận dạng 0 hoặc +84, bỏ khoảng trắng hai đầu ' +
      'và chuẩn hóa sang +84. Chuỗi trống được coi là chưa cung cấp.',
  });

export const MAX_PASSWORD_BYTES = 72;

const utf8Encoder = new TextEncoder();

const passwordInputSchema = z
  .string({ error: 'Vui lòng nhập mật khẩu' })
  .refine((value) => utf8Encoder.encode(value).length <= MAX_PASSWORD_BYTES, {
    error: 'Mật khẩu không được vượt quá 72 byte UTF-8',
  });

export const passwordSchema = passwordInputSchema
  .min(8, { error: 'Mật khẩu phải có ít nhất 8 ký tự' })
  .regex(/\p{L}/u, {
    error: 'Mật khẩu phải có ít nhất một chữ cái',
  })
  .regex(/[0-9]/, {
    error: 'Mật khẩu phải có ít nhất một chữ số',
  })
  .meta({
    format: 'password',
    writeOnly: true,
    pattern: /(?=[\s\S]*\p{L})(?=[\s\S]*[0-9])/u.source,
    description:
      'Ít nhất 8 ký tự, chứa chữ cái Unicode và chữ số; ' +
      `tối đa ${MAX_PASSWORD_BYTES} byte UTF-8. Giữ nguyên nội dung.`,
  });

export const loginBodySchema = z.object(
  {
    email: emailSchema,
    password: passwordInputSchema.min(1, { error: 'Vui lòng nhập mật khẩu' }).meta({
      format: 'password',
      writeOnly: true,
      description:
        'Chuỗi không rỗng; ' + `tối đa ${MAX_PASSWORD_BYTES} byte UTF-8. Giữ nguyên nội dung.`,
    }),
  },
  { error: 'Thông tin đăng nhập không hợp lệ' },
);

export const registerBodySchema = z.object(
  {
    email: emailSchema,
    password: passwordSchema,
    fullName: z
      .string({ error: 'Vui lòng nhập họ tên' })
      .trim()
      .min(1, { error: 'Họ tên không được để trống' }),
    phone: phoneSchema,
  },
  { error: 'Thông tin đăng ký không hợp lệ' },
);

export const verifyEmailBodySchema = z.object(
  {
    token: z
      .string({ error: 'Vui lòng cung cấp mã xác thực' })
      .min(1, { error: 'Mã xác thực không được để trống' }),
  },
  { error: 'Dữ liệu xác thực email không hợp lệ' },
);

export const resendVerificationBodySchema = z.object(
  {
    email: emailSchema,
  },
  { error: 'Dữ liệu gửi lại email xác thực không hợp lệ' },
);

export const EMAIL_VERIFICATION_TTL_SECONDS = 24 * 60 * 60;

export const PASSWORD_RESET_TTL_SECONDS = 60 * 60;
export const MAX_FAILED_LOGIN_ATTEMPTS = 5;
export const ACCOUNT_LOCK_SECONDS = 15 * 60;

export const forgotPasswordBodySchema = z.object({ email: emailSchema });
export const resetPasswordBodySchema = z.object({
  token: verifyEmailBodySchema.shape.token,
  newPassword: passwordSchema,
});
export const changePasswordBodySchema = z.object({
  currentPassword: loginBodySchema.shape.password,
  newPassword: passwordSchema,
});

export const authenticatedUserSchema = z
  .object({
    id: z.uuid(),
    role: z.enum(['customer', 'staff', 'manager', 'admin']),
    cinemaId: z.uuid().nullable().optional(),
  })
  .refine((user) => ['staff', 'manager'].includes(user.role) === (user.cinemaId != null), {
    path: ['cinemaId'],
    message: 'Cụm rạp không phù hợp với vai trò',
  });

export const authUserSchema = z.strictObject({
  id: z.uuid(),
  email: z.email(),
  fullName: z.string(),
  role: z.enum(['customer', 'staff', 'manager', 'admin']),
  cinemaId: z.uuid().nullable(),
});

export const registerResponseSchema = z.strictObject({
  data: authUserSchema.extend({
    role: z.literal('customer'),
    cinemaId: z.null(),
    status: z.literal('pending_verification'),
  }),
});

export const loginResponseSchema = z.strictObject({
  data: z.strictObject({
    accessToken: z.string().min(1),
    expiresIn: z.literal(900),
    user: authUserSchema,
  }),
});

export const refreshResponseSchema = loginResponseSchema;

export const authErrorResponseSchema = z.strictObject({
  error: z.strictObject({
    code: z.string(),
    message: z.string(),
    details: z.array(
      z.strictObject({
        field: z.string(),
        message: z.string(),
      }),
    ),
    requestId: z.string(),
  }),
});
