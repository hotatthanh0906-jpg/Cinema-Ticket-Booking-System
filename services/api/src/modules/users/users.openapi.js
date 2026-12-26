import { authErrorResponseSchema } from '@cinema/shared/auth';
import { profileResponseSchema, updateMeBodySchema } from './schema.js';

const content = (schema) => ({ 'application/json': { schema } });

export function registerUsersPaths(registry) {
  registry.registerComponent('securitySchemes', 'BearerAuth', {
    type: 'http',
    scheme: 'bearer',
    bearerFormat: 'JWT',
  });
  for (const [method, operationId, summary] of [
    ['get', 'usersGetMe', 'Đọc hồ sơ của mình'],
    ['patch', 'usersUpdateMe', 'Cập nhật hồ sơ của mình'],
  ]) {
    registry.registerPath({
      method,
      path: '/api/v1/users/me',
      operationId,
      summary,
      tags: ['Users'],
      security: [{ BearerAuth: [] }],
      ...(method === 'patch'
        ? { request: { body: { required: true, content: content(updateMeBodySchema) } } }
        : {}),
      responses: {
        200: {
          description: 'Hồ sơ công khai của chính người gọi.',
          content: content(profileResponseSchema),
          headers: { 'Cache-Control': { schema: { type: 'string', const: 'no-store' } } },
        },
        ...Object.fromEntries(
          [
            [400, 'BAD_REQUEST'],
            [401, 'UNAUTHENTICATED / INVALID_TOKEN / TOKEN_EXPIRED'],
            [403, 'ACCOUNT_LOCKED / EMAIL_NOT_VERIFIED'],
            [413, 'PAYLOAD_TOO_LARGE'],
            [422, 'VALIDATION_ERROR'],
            [429, 'RATE_LIMITED'],
            [500, 'INTERNAL_ERROR'],
          ].map(([status, description]) => [
            status,
            {
              description,
              content: content(authErrorResponseSchema),
              ...(status === 429
                ? { headers: { 'Retry-After': { schema: { type: 'integer', minimum: 0 } } } }
                : {}),
            },
          ]),
        ),
      },
    });
  }
}
