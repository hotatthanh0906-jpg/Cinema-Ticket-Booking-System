import { describe, expect, it } from 'vitest';
import { OpenAPIRegistry, OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import { updateMeBodySchema, deleteUserSchema } from '../../src/modules/users/schema.js';
import { registerUsersPaths } from '../../src/modules/users/users.openapi.js';

describe('schema hồ sơ', () => {
  it('trim tên và giữ phân biệt bỏ phone với phone rỗng', () => {
    expect(updateMeBodySchema.parse({ fullName: ' An ' })).toEqual({ fullName: 'An' });
    const empty = updateMeBodySchema.parse({ phone: '' });
    expect(Object.hasOwn(empty, 'phone')).toBe(true);
    expect(empty.phone).toBeUndefined();
  });
  it('chuẩn hóa số điện thoại Việt Nam', () => {
    expect(updateMeBodySchema.parse({ phone: '0912345678' })).toEqual({ phone: '+84912345678' });
  });
  it.each([
    {},
    { phone: null },
    { phone: 'abc' },
    { fullName: ' ' },
    { email: 'x@example.test' },
    { role: 'admin' },
    { cinemaId: null },
    { status: 'active' },
    { id: 'another-user' },
  ])('từ chối cập nhật không hợp lệ %j', (input) =>
    expect(updateMeBodySchema.safeParse(input).success).toBe(false),
  );
  it('OpenAPI có đúng GET/PATCH, Bearer, DTO sáu trường và 429', () => {
    const registry = new OpenAPIRegistry();
    registerUsersPaths(registry);
    const doc = new OpenApiGeneratorV31(registry.definitions).generateDocument({
      openapi: '3.1.0',
      info: { title: 'Users', version: '1' },
    });
    const route = doc.paths['/api/v1/users/me'];
    expect(Object.keys(route).sort()).toEqual(['get', 'patch']);
    expect(route.get.requestBody).toBeUndefined();
    for (const op of Object.values(route)) {
      expect(op.security).toEqual([{ BearerAuth: [] }]);
      expect(
        Object.keys(
          op.responses[200].content['application/json'].schema.properties.data.properties,
        ).sort(),
      ).toEqual(['cinemaId', 'email', 'fullName', 'id', 'phone', 'role']);
      expect(op.responses[429].headers['Retry-After'].schema.type).toBe('integer');
    }
    const deletion = doc.paths['/api/v1/users/{id}'].delete;
    expect(deletion.security).toEqual([{ BearerAuth: [] }]);
    expect(deletion.requestBody).toBeUndefined();
    expect(deletion.responses[204].content).toBeUndefined();
    expect(deletion.responses[409]).toBeDefined();
    const adminDto =
      doc.paths['/api/v1/users'].get.responses[200].content['application/json'].schema.properties
        .data.items;
    expect(adminDto.required).toContain('emailVerifiedAt');
  });
  it('DELETE nhận UUID và không nhận body/query ngoài hợp đồng', () => {
    const input = { params: { id: '11111111-1111-4111-8111-111111111111' }, query: {} };
    expect(deleteUserSchema.safeParse(input).success).toBe(true);
    for (const patch of [
      { body: {} },
      { body: null },
      { query: { force: 'true' } },
      { params: { id: 'bad' } },
    ])
      expect(deleteUserSchema.safeParse({ ...input, ...patch }).success).toBe(false);
  });
});
