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
  500: errorResponse('INTERNAL_ERROR: Lỗi máy chủ.'),
};

export function registerAuthPaths(registry) {
  registry.registerComponent('securitySchemes', 'RefreshCookie', {
    type: 'apiKey',
    in: 'cookie',
    name: 'refresh_token',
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
}
