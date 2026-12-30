import { afterEach, expect, it, vi } from 'vitest';
import { usersApi } from '@/features/admin/users/users-api';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});
const row = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'staff@example.test',
  fullName: 'Nhân viên',
  role: 'staff',
  status: 'active',
  cinemaId: '22222222-2222-4222-8222-222222222222',
  createdAt: '2026-12-25T00:00:00.000Z',
  emailVerifiedAt: '2026-12-25T00:00:00.000Z',
};
it('list dùng đường dẫn tương đối, URL encode q và giữ meta', async () => {
  const payload = { data: [row], meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 } };
  const fetch = vi.fn().mockResolvedValue(Response.json(payload));
  vi.stubGlobal('fetch', fetch);
  expect(await usersApi.list({ q: 'An & Bình', page: 1, pageSize: 20, sort: 'email:asc' })).toEqual(
    payload,
  );
  expect(fetch.mock.calls[0][0]).toContain('/api/v1/users?');
  expect(new URL(fetch.mock.calls[0][0], 'https://test').searchParams.get('q')).toBe('An & Bình');
});
it.each(['create', 'update'])('%s gửi đúng JSON và trả DTO', async (method) => {
  const fetch = vi.fn().mockResolvedValue(Response.json({ data: row }));
  vi.stubGlobal('fetch', fetch);
  const input = { status: 'locked' };
  expect(
    await (method === 'create' ? usersApi.create(input) : usersApi.update(row.id, input)),
  ).toEqual(row);
  expect(JSON.parse(fetch.mock.calls[0][1].body)).toEqual(input);
  expect(fetch.mock.calls[0][1].method).toBe(method === 'create' ? 'POST' : 'PATCH');
});
it('DTO bất thường gây lỗi thay vì hiển thị hash', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(Response.json({ data: { ...row, passwordHash: 'test-only' } })),
  );
  await expect(usersApi.create({})).rejects.toThrow('Phản hồi');
});
it('xóa dùng DELETE không body và nhận 204', async () => {
  const fetch = vi.fn().mockResolvedValue(new Response(null, { status: 204 }));
  vi.stubGlobal('fetch', fetch);
  await expect(usersApi.delete(row.id)).resolves.toBeUndefined();
  expect(fetch.mock.calls[0][0]).toBe(`/api/v1/users/${row.id}`);
  expect(fetch.mock.calls[0][1]).toMatchObject({ method: 'DELETE' });
  expect(fetch.mock.calls[0][1].body).toBeUndefined();
});
it('tải mọi trang cụm rạp', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ data: [{ id: 'a', name: 'A' }], meta: { totalPages: 2 } }),
    )
    .mockResolvedValueOnce(
      Response.json({ data: [{ id: 'b', name: 'B' }], meta: { totalPages: 2 } }),
    );
  vi.stubGlobal('fetch', fetch);
  expect((await usersApi.cinemas()).map((cinema) => cinema.id)).toEqual(['a', 'b']);
  expect(fetch.mock.calls[1][0]).toContain('page=2');
});
it('không lặp vô tận khi trang cụm rạp trùng dữ liệu', async () => {
  const fetch = vi
    .fn()
    .mockImplementation(async () =>
      Response.json({ data: [{ id: 'a', name: 'A' }], meta: { totalPages: 99 } }),
    );
  vi.stubGlobal('fetch', fetch);
  expect(await usersApi.cinemas()).toHaveLength(1);
  expect(fetch).toHaveBeenCalledTimes(2);
});
it('404 cụm rạp không tự fallback sang mock', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValue(
      Response.json(
        { error: { code: 'NOT_FOUND', message: 'Không tìm thấy', details: [] } },
        { status: 404 },
      ),
    );
  vi.stubGlobal('fetch', fetch);
  await expect(usersApi.cinemas()).rejects.toMatchObject({ status: 404 });
  expect(fetch).toHaveBeenCalledOnce();
});
it('mock cụm rạp chỉ bật rõ ràng trong dev', async () => {
  vi.stubEnv('DEV', true);
  vi.stubEnv('VITE_ADMIN_CINEMAS_MOCK', '1');
  const fetch = vi.fn();
  vi.stubGlobal('fetch', fetch);
  expect(await usersApi.cinemas()).toHaveLength(2);
  expect(fetch).not.toHaveBeenCalled();
});
it('production không sử dụng mock kể cả đặt flag', async () => {
  vi.stubEnv('DEV', false);
  vi.stubEnv('VITE_ADMIN_CINEMAS_MOCK', '1');
  const fetch = vi.fn().mockResolvedValue(Response.json({ data: [] }));
  vi.stubGlobal('fetch', fetch);
  expect(await usersApi.cinemas()).toEqual([]);
  expect(fetch).toHaveBeenCalledOnce();
});
