import { expect, it } from 'vitest';
import { parseUserFilters, updateUserFilters } from '@/features/admin/users/users-filters';

it('mặc định page1/pageSize20/sortcreatedAt', () => {
  expect(parseUserFilters(new URLSearchParams())).toMatchObject({
    page: 1,
    pageSize: 20,
    sort: 'createdAt:desc',
  });
});
it.each([
  'page=-1',
  'page=bad',
  'page=1.5',
  'pageSize=101',
  'role=guest',
  'status=bad',
  'sort=passwordHash:desc',
])('query lỗi %s trở về giá trị hợp lệ', (value) => {
  const parsed = parseUserFilters(new URLSearchParams(value));
  expect(parsed.page).toBe(1);
  expect(parsed.pageSize).toBe(20);
  expect(parsed.role).toBeUndefined();
  expect(parsed.status).toBeUndefined();
  expect(parsed.sort).toBe('createdAt:desc');
});
it('đổi bộ lọc reset page nhưng giữ pageSize', () => {
  const next = updateUserFilters(new URLSearchParams('page=3&pageSize=50'), { role: 'staff' });
  expect(next.get('page')).toBeNull();
  expect(next.get('pageSize')).toBe('50');
  expect(next.get('role')).toBe('staff');
});
it('đổi trang giữ bộ lọc', () => {
  const next = updateUserFilters(new URLSearchParams('q=An&status=locked'), { page: 2 });
  expect(next.get('q')).toBe('An');
  expect(next.get('status')).toBe('locked');
  expect(next.get('page')).toBe('2');
});
it('xóa role/status không để URL giữ giá trị cũ', () => {
  const next = updateUserFilters(new URLSearchParams('role=staff&status=locked'), {
    role: undefined,
    status: undefined,
  });
  expect(next.toString()).toBe('');
});
it('trim tìm kiếm và giữ nguyên wildcard', () => {
  const parsed = parseUserFilters(new URLSearchParams({ q: ' %_\\ ' }));
  expect(parsed.q).toBe('%_\\');
});
it('bỏ q quá dài mà vẫn giữ role hợp lệ', () => {
  expect(
    parseUserFilters(new URLSearchParams({ q: 'a'.repeat(201), role: 'admin' })),
  ).toMatchObject({ q: undefined, role: 'admin' });
});
