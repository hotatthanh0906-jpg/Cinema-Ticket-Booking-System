import {
  registerBodySchema,
  registerResponseSchema,
  loginBodySchema,
  loginResponseSchema,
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
  function registerPost({
    path,
    operationId,
    summary,
    body,
    responses,
  }) {
    registry.registerPath({
      method: 'post',
      path: `/api/v1/auth/${path}`,
      operationId,
      tags: ['Auth'],
      summary,
      security: [],
      request: {
        body: {
          required: true,
          content: jsonContent(body),
        },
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
      401: errorResponse(
        'INVALID_CREDENTIALS: Email hoặc mật khẩu không đúng.',
      ),
      403: errorResponse(
        'EMAIL_NOT_VERIFIED: Email chưa xác thực; ' +
        'ACCOUNT_LOCKED: Tài khoản đang bị khóa.',
      ),
    },
  });
}
