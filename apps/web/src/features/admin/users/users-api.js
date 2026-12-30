import { apiFetch } from '@/lib/api';
import { ApiError } from '@/lib/api-error';
import { adminUserResponseSchema, usersListResponseSchema } from '@cinema/shared/users';

function parse(schema, payload) {
  const result = schema.safeParse(payload);
  if (!result.success) throw new ApiError({ message: 'Phản hồi quản lý người dùng không hợp lệ.' });
  return result.data;
}
export const usersApi = {
  async list(filters, { signal } = {}) {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters))
      if (value != null && value !== '') params.set(key, String(value));
    return parse(usersListResponseSchema, await apiFetch(`/users?${params}`, { signal }));
  },
  async create(input) {
    return parse(adminUserResponseSchema, await apiFetch('/users', { method: 'POST', json: input }))
      .data;
  },
  async update(userId, input) {
    return parse(
      adminUserResponseSchema,
      await apiFetch(`/users/${encodeURIComponent(userId)}`, { method: 'PATCH', json: input }),
    ).data;
  },
  async delete(userId) {
    await apiFetch(`/users/${encodeURIComponent(userId)}`, { method: 'DELETE' });
  },
  async cinemas({ signal } = {}) {
    if (import.meta.env.DEV && import.meta.env.VITE_ADMIN_CINEMAS_MOCK === '1') {
      const { adminCinemaFixtures } = await import('@/mocks/admin-cinemas');
      return adminCinemaFixtures;
    }
    const result = [];
    const ids = new Set();
    let totalPages = 1;
    for (let page = 1; page <= totalPages; page += 1) {
      const payload = await apiFetch(`/cinemas?page=${page}&pageSize=100&sort=name:asc`, {
        signal,
      });
      if (!Array.isArray(payload?.data))
        throw new ApiError({ message: 'Không thể đọc danh sách cụm rạp.' });
      let added = 0;
      for (const item of payload.data)
        if (!ids.has(item.id)) {
          ids.add(item.id);
          result.push(item);
          added += 1;
        }
      if (!added) break;
      totalPages = Number.isSafeInteger(payload.meta?.totalPages) ? payload.meta.totalPages : 1;
    }
    return result;
  },
};
