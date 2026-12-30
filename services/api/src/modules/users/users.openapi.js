import { authErrorResponseSchema } from '@cinema/shared/auth';
import { z } from 'zod';
import {
  listUsersQuerySchema,
  createUserBodySchema,
  updateUserBodySchema,
  adminUserResponseSchema,
  usersListResponseSchema,
} from '@cinema/shared/users';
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
  for (const [method, path, operationId, summary, schema, body] of [
    ['get', '/api/v1/users', 'usersList', 'Danh sách người dùng (admin)', usersListResponseSchema],
    [
      'post',
      '/api/v1/users',
      'usersCreate',
      'Tạo staff hoặc manager (admin)',
      adminUserResponseSchema,
      createUserBodySchema,
    ],
    [
      'patch',
      '/api/v1/users/{id}',
      'usersUpdate',
      'Đổi vai trò, cụm rạp và trạng thái (admin)',
      adminUserResponseSchema,
      updateUserBodySchema,
    ],
    [
      'delete',
      '/api/v1/users/{id}',
      'usersDelete',
      'Xóa tài khoản chưa có tham chiếu nghiệp vụ (admin)',
    ],
  ]) {
    registry.registerPath({
      method,
      path,
      operationId,
      summary,
      tags: ['Users'],
      security: [{ BearerAuth: [] }],
      request: {
        ...(method === 'get' ? { query: listUsersQuerySchema } : {}),
        ...(['patch', 'delete'].includes(method) ? { params: z.object({ id: z.uuid() }) } : {}),
        ...(body ? { body: { required: true, content: content(body) } } : {}),
      },
      responses: {
        [method === 'post' ? 201 : method === 'delete' ? 204 : 200]: {
          description:
            method === 'delete' ? 'Đã xóa tài khoản; không có body.' : 'DTO người dùng quản trị.',
          ...(schema ? { content: content(schema) } : {}),
          headers: {
            'Cache-Control': { schema: { type: 'string', const: 'no-store' } },
            ...(method === 'post'
              ? { Location: { schema: { type: 'string' }, description: '/api/v1/users/<id>' } }
              : {}),
          },
        },
        ...Object.fromEntries(
          [
            [400, 'BAD_REQUEST'],
            [401, 'UNAUTHENTICATED / INVALID_TOKEN / TOKEN_EXPIRED'],
            [403, 'FORBIDDEN / ACCOUNT_LOCKED / EMAIL_NOT_VERIFIED'],
            [404, 'NOT_FOUND'],
            [
              409,
              'EMAIL_TAKEN / INVALID_STATE: vi phạm quy tắc tài khoản hoặc còn dữ liệu nghiệp vụ tham chiếu.',
            ],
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
