import { describe, expect, it } from 'vitest';
import {
  createUserBodySchema,
  updateUserBodySchema,
  listUsersQuerySchema,
  adminUserResponseSchema,
} from '../src/users.js';

const cinemaId = '11111111-1111-4111-8111-111111111111';
const input = {
  email: 'staff@example.test',
  fullName: 'Nhân viên',
  password: 'TestPass123',
  role: 'staff',
  cinemaId,
};
describe('users schemas', () => {
  it.each(['staff', 'manager'])('tạo được %s', (role) => {
    expect(createUserBodySchema.parse({ ...input, role }).role).toBe(role);
  });
  it('chuẩn hóa email/tên nhưng giữ nguyên mật khẩu', () => {
    expect(
      createUserBodySchema.parse({
        ...input,
        email: ' STAFF@EXAMPLE.TEST ',
        fullName: ' Nhân viên ',
        password: ' TestPass123 ',
      }),
    ).toMatchObject({ email: input.email, fullName: input.fullName, password: ' TestPass123 ' });
  });
  it.each([
    { role: 'admin' },
    { role: 'customer' },
    { cinemaId: null },
    { cinemaId: '' },
    { cinemaId: undefined },
    { password: 'short1' },
    { password: 'abcdefgh' },
    { password: '12345678' },
    { password: 'á'.repeat(36) + '1' },
    { email: 'bad' },
    { fullName: '' },
    { status: 'active' },
    { passwordHash: 'private' },
  ])('không nhận create %j', (patch) => {
    expect(createUserBodySchema.safeParse({ ...input, ...patch }).success).toBe(false);
  });
  it.each([
    {},
    { status: 'unknown' },
    { emailVerifiedAt: '2026-12-25T00:00:00Z' },
    { password: 'TestPass123' },
    { role: 'guest' },
    { cinemaId: 'invalid' },
    { email: 'a@example.test' },
  ])('không nhận patch %j', (body) => {
    expect(updateUserBodySchema.safeParse(body).success).toBe(false);
  });
  it('patch chỉ status không bắt client gửi lại role/cinema', () => {
    expect(updateUserBodySchema.parse({ status: 'locked' })).toEqual({ status: 'locked' });
  });
  it('schema nhận mở khóa về pending, service kiểm tra xác thực từ DB', () => {
    expect(updateUserBodySchema.parse({ status: 'pending_verification' })).toEqual({
      status: 'pending_verification',
    });
  });
  it('patch có thể xóa cinemaId', () => {
    expect(updateUserBodySchema.parse({ role: 'customer', cinemaId: null }).cinemaId).toBeNull();
  });
  it('pagination mặc định', () => {
    expect(listUsersQuerySchema.parse({})).toEqual({
      page: 1,
      pageSize: 20,
      sort: 'createdAt:desc',
    });
  });
  it.each([
    { page: 0 },
    { page: '1; SELECT 1' },
    { pageSize: 101 },
    { pageSize: -1 },
    { sort: 'passwordHash:desc' },
    { sort: 'email:asc;DROP' },
    { q: 'a'.repeat(201) },
    { role: 'guest' },
  ])('không nhận query %j', (query) => {
    expect(listUsersQuerySchema.safeParse(query).success).toBe(false);
  });
  it('giữ nguyên ký tự wildcard trong q để repository escape', () => {
    expect(listUsersQuerySchema.parse({ q: '%_\\' }).q).toBe('%_\\');
  });
  it('DTO không chấp nhận hash', () => {
    expect(
      adminUserResponseSchema.safeParse({
        data: {
          id: cinemaId,
          email: input.email,
          fullName: input.fullName,
          role: 'staff',
          status: 'active',
          cinemaId,
          createdAt: new Date().toISOString(),
          emailVerifiedAt: null,
          passwordHash: 'private',
        },
      }).success,
    ).toBe(false);
  });
  it.each([null, '2026-12-25T00:00:00.000Z'])('DTO giữ emailVerifiedAt %s', (emailVerifiedAt) => {
    const data = {
      id: cinemaId,
      email: input.email,
      fullName: input.fullName,
      role: 'staff',
      status: 'active',
      cinemaId,
      createdAt: '2026-12-25T00:00:00.000Z',
      emailVerifiedAt,
    };
    expect(adminUserResponseSchema.parse({ data }).data.emailVerifiedAt).toBe(emailVerifiedAt);
    expect(
      adminUserResponseSchema.safeParse({ data: { ...data, emailVerifiedAt: 'bad' } }).success,
    ).toBe(false);
  });
});
