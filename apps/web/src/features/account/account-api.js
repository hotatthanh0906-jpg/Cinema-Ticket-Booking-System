import { apiFetch } from '@/lib/api';
import { ApiError } from '@/lib/api-error';
import { profileSchema, bookingHistorySchema } from './account-schema';

function parse(schema, value) {
  const result = schema.safeParse(value);
  if (!result.success)
    throw new ApiError({ message: 'Phản hồi tài khoản từ máy chủ không hợp lệ.' });
  return result.data;
}

export const accountApi = {
  async getMe({ signal } = {}) {
    return parse(profileSchema, (await apiFetch('/users/me', { signal })).data);
  },
  async updateMe(input) {
    return parse(
      profileSchema,
      (await apiFetch('/users/me', { method: 'PATCH', json: input })).data,
    );
  },
  async getBookings({ page = 1, signal, mock = false } = {}) {
    if (mock && import.meta.env.DEV) {
      const { getMockBookingHistory } = await import('@/mocks/account-bookings');
      return parse(bookingHistorySchema, getMockBookingHistory(page));
    }
    const query = new URLSearchParams({
      page: String(page),
      pageSize: '20',
      sort: 'createdAt:desc',
    });
    return parse(bookingHistorySchema, await apiFetch(`/me/bookings?${query}`, { signal }));
  },
};
