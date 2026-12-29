import { z } from 'zod';
import {
  registerBodySchema,
  registerResponseSchema,
  loginBodySchema,
  loginResponseSchema,
  refreshResponseSchema,
  verifyEmailBodySchema,
  resendVerificationBodySchema,
  authErrorResponseSchema,
  forgotPasswordBodySchema,
  resetPasswordBodySchema,
  changePasswordBodySchema,
} from '@cinema/shared/auth';

function jsonContent(schema) {
  return { 'application/json': { schema } };
}

function errorResponse(description) {
  return {
    description,
    content: jsonContent(authErrorResponseSchema),
  };
}

const commonErrors = {
  400: errorResponse('BAD_REQUEST: JSON không đúng cú pháp.'),
  413: errorResponse('PAYLOAD_TOO_LARGE: Body vượt giới hạn.'),
  422: errorResponse('VALIDATION_ERROR: Dữ liệu không hợp lệ.'),
  429: {
    ...errorResponse(
      'RATE_LIMITED: Vượt 300 request/phút/IP cho API hoặc 10 request/15 phút/IP cho đăng nhập.',
    ),
    headers: {
      'Retry-After': {
        description: 'Số giây cần chờ trước khi thử lại.',
        schema: { type: 'integer', minimum: 0 },
      },
    },
  },
  500: errorResponse('INTERNAL_ERROR: Lỗi máy chủ.'),
};

export function registerAuthPaths(registry) {
  registry.registerComponent('securitySchemes', 'RefreshCookie', {
    type: 'apiKey',
    in: 'cookie',
    name: 'refresh_token',
  });
  registry.registerComponent('securitySchemes', 'BearerAuth', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
  });
  function registerPost({ path, operationId, summary, body, responses, headers, security = [] }) {
    registry.registerPath({
      method: 'post',
      path: `/api/v1/auth/${path}`,
      operationId,
      tags: ['Auth'],
      summary,
      security,
      request: {
        ...(body
          ? {
              body: {
                required: true,
                content: jsonContent(body),
              },
            }
          : {}),
        ...(headers ? { headers } : {}),
      },
      responses: {
        ...commonErrors,
        ...responses,
      },
    });
  }

  registerPost({
    path: 'register',
    operationId: 'authRegister',
    summary: 'Đăng ký tài khoản khách hàng',
    body: registerBodySchema,
    responses: {
      201: {
        description: 'Tạo tài khoản chờ xác thực email.',
        headers: {
          Location: {
            description: 'URI người dùng: /api/v1/users/<id>.',
            schema: { type: 'string' },
          },
        },
        content: jsonContent(registerResponseSchema),
      },
      409: errorResponse('EMAIL_TAKEN: Email đã được sử dụng.'),
    },
  });

  registerPost({
    path: 'verify-email',
    operationId: 'authVerifyEmail',
    summary: 'Xác thực email bằng token',
    body: verifyEmailBodySchema,
    responses: {
      204: {
        description: 'Xác thực thành công, không có body.',
      },
      401: errorResponse(
        'INVALID_TOKEN: Token không tồn tại, sai mục đích hoặc đã dùng; ' +
          'TOKEN_EXPIRED: Token chưa dùng nhưng đã hết hạn.',
      ),
    },
  });

  registerPost({
    path: 'resend-verification',
    operationId: 'authResendVerification',
    summary: 'Yêu cầu gửi lại email xác thực',
    body: resendVerificationBodySchema,
    responses: {
      204: {
        description:
          'Không có body và không tiết lộ email có tồn tại hay không. ' +
          'Chỉ gửi cho tài khoản đang chờ xác thực; ' +
          'token cũ còn hạn, chưa dùng vẫn có hiệu lực.',
      },
    },
  });

  registerPost({
    path: 'login',
    operationId: 'authLogin',
    summary: 'Đăng nhập',
    body: loginBodySchema,
    responses: {
      200: {
        description: 'Trả access token và đặt cookie refresh.',
        headers: {
          'Set-Cookie': {
            description:
              'Cookie refresh_token có HttpOnly, SameSite=Strict, ' +
              'Path=/api/v1/auth; Secure khi chạy HTTPS. ' +
              'Refresh token không được trả trong body.',
            schema: { type: 'string' },
          },
        },
        content: jsonContent(loginResponseSchema),
      },
      401: errorResponse('INVALID_CREDENTIALS: Email hoặc mật khẩu không đúng.'),
      403: errorResponse(
        'EMAIL_NOT_VERIFIED: Email chưa xác thực; ' + 'ACCOUNT_LOCKED: Tài khoản đang bị khóa.',
      ),
    },
  });

  registerPost({
    path: 'refresh',
    operationId: 'authRefresh',
    summary: 'Làm mới phiên đăng nhập',
    security: [{ RefreshCookie: [] }],
    headers: z.object({
      Origin: z
        .string()
        .min(1)
        .describe('Origin phải nằm trong ALLOWED_ORIGINS; thiếu hoặc null bị từ chối.'),
    }),
    responses: {
      200: {
        description:
          'Trả access token và hồ sơ hiện tại; xoay vòng cookie refresh, không trả refresh token trong JSON.',
        headers: {
          'Set-Cookie': {
            description:
              'refresh_token: HttpOnly; SameSite=Strict; Path=/api/v1/auth; Secure theo môi trường; hạn 7 ngày.',
            schema: { type: 'string' },
          },
          'Cache-Control': { schema: { type: 'string', const: 'no-store' } },
        },
        content: jsonContent(refreshResponseSchema),
      },
      401: errorResponse(
        'UNAUTHENTICATED: Thiếu cookie; INVALID_TOKEN: Token sai; TOKEN_EXPIRED: Hết hạn; REFRESH_REUSED: Đã thu hồi, thu hồi cả họ trước khi trả lỗi.',
      ),
      403: errorResponse(
        'ORIGIN_NOT_ALLOWED: Origin thiếu, null hoặc không được phép; ACCOUNT_LOCKED: Tài khoản khóa; EMAIL_NOT_VERIFIED: Tài khoản chưa active/xác thực.',
      ),
    },
  });

  registerPost({
    path: 'forgot-password',
    operationId: 'authForgotPassword',
    summary: 'Yêu cầu đặt lại mật khẩu',
    body: forgotPasswordBodySchema,
    responses: {
      204: {
        description:
          'Không có body; không tiết lộ tài khoản tồn tại. Không gửi email cho tài khoản khóa quản trị.',
      },
      429: {
        ...errorResponse(
          'RATE_LIMITED: Vượt 300 request/phút/IP cho API hoặc 5 request/15 phút/IP cho quên mật khẩu. Không tiết lộ email có tồn tại hay không.',
        ),
        headers: commonErrors[429].headers,
      },
    },
  });
  registerPost({
    path: 'reset-password',
    operationId: 'authResetPassword',
    summary: 'Đặt lại mật khẩu',
    body: resetPasswordBodySchema,
    responses: {
      204: {
        description:
          'Không có body; đổi mật khẩu, xóa khóa tạm, vô hiệu hóa reset token và thu hồi mọi phiên refresh.',
        headers: {
          'Set-Cookie': {
            schema: { type: 'string' },
            description: 'Xóa refresh_token với Path=/api/v1/auth và cờ cookie của task 1.3.',
          },
        },
      },
      401: errorResponse(
        'INVALID_TOKEN: Không tồn tại/sai purpose/đã dùng; TOKEN_EXPIRED: Chưa dùng nhưng hết hạn.',
      ),
      403: errorResponse('ACCOUNT_LOCKED: Khóa quản trị không được đặt lại mật khẩu.'),
    },
  });
  registerPost({
    path: 'change-password',
    operationId: 'authChangePassword',
    summary: 'Đổi mật khẩu tài khoản đang đăng nhập',
    body: changePasswordBodySchema,
    security: [{ BearerAuth: [] }],
    responses: {
      204: {
        description:
          'Không có body; đổi mật khẩu, xóa khóa tạm và cookie, vô hiệu hóa reset token và thu hồi mọi phiên refresh.',
        headers: {
          'Set-Cookie': {
            schema: { type: 'string' },
            description: 'Xóa refresh_token với Path=/api/v1/auth và cờ cookie của task 1.3.',
          },
        },
      },
      401: errorResponse(
        'UNAUTHENTICATED: Thiếu danh tính; INVALID_TOKEN/TOKEN_EXPIRED: Bearer không hợp lệ; INVALID_CREDENTIALS: Sai mật khẩu hiện tại.',
      ),
      403: errorResponse(
        'ACCOUNT_LOCKED: Khóa quản trị; EMAIL_NOT_VERIFIED: Chưa active hoặc xác thực.',
      ),
    },
  });
  registerPost({
    path: 'logout',
    operationId: 'authLogout',
    summary: 'Đăng xuất họ phiên hiện tại',
    security: [{ RefreshCookie: [] }, {}],
    headers: z.object({
      Origin: z
        .string()
        .min(1)
        .describe('Origin phải nằm trong ALLOWED_ORIGINS; thiếu/null bị từ chối.'),
    }),
    responses: {
      204: {
        description:
          'Không có body; thu hồi họ token hiện tại và xóa cookie. Thiếu cookie hoặc token không tồn tại vẫn thành công.',
        headers: {
          'Set-Cookie': {
            schema: { type: 'string' },
            description: 'Xóa refresh_token với Path=/api/v1/auth và cờ cookie của task 1.3.',
          },
        },
      },
      403: errorResponse('ORIGIN_NOT_ALLOWED: Origin thiếu, null hoặc không được phép.'),
    },
  });
}
