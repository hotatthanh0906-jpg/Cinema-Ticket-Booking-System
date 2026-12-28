/**
 * Adapter gọi API đặt vé cho `BookingProvider` và trang chọn ghế.
 * Sử dụng `apiFetch` mặc định (tự gắn tiền tố `/api/v1`, `X-Guest-Token`, timeout và xử lý lỗi).
 */

import { apiFetch } from '@/lib/api';
import { getGuestToken, setGuestToken } from '@/lib/guest-token';

/**
 * Tạo adapter API đặt vé với fetcher có thể tiêm khi test.
 *
 * @param {typeof apiFetch} [fetcher=apiFetch]
 */
export function createBookingApi(fetcher = apiFetch) {
  return {
    /**
     * Lấy sơ đồ ghế của suất chiếu; trả nguyên payload `{ data, serverTime }`.
     *
     * @param {{ showtimeId: string, signal?: AbortSignal }} params
     */
    fetchSeatMap({ showtimeId, signal }) {
      return fetcher(`/showtimes/${encodeURIComponent(showtimeId)}/seats`, {
        method: 'GET',
        signal,
      });
    },

    /**
     * Giữ ghế cho suất chiếu; trả `payload.data` (`{ holdId, seatIds, expiresAt, guestToken? }`).
     *
     * @param {{ showtimeId: string, seatIds: string[] }} params
     */
    async createHold({ showtimeId, seatIds }) {
      const payload = await fetcher(`/showtimes/${encodeURIComponent(showtimeId)}/holds`, {
        method: 'POST',
        json: { seatIds },
      });
      return payload.data;
    },

    /**
     * Nhả lần giữ ghế hiện tại.
     *
     * @param {string} holdId
     */
    async releaseHold(holdId) {
      await fetcher(`/holds/${encodeURIComponent(holdId)}`, {
        method: 'DELETE',
      });
    },

    /**
     * Lấy danh sách combo đang bán (`GET /api/v1/combos`).
     *
     * @param {{ signal?: AbortSignal }} [params]
     */
    async fetchCombos({ signal } = {}) {
      const payload = await fetcher('/combos?pageSize=100', {
        method: 'GET',
        signal,
      });
      return Array.isArray(payload?.data) ? payload.data : [];
    },

    /**
     * Tạo đặt chỗ ở trạng thái `pending_payment` (`POST /api/v1/bookings`).
     *
     * @param {{ holdId: string, contact: { fullName: string, email: string, phone: string }, combos?: Array<{ comboId: string, quantity: number }> }} params
     */
    async createBooking({ holdId, contact, combos = [] }) {
      const payload = await fetcher('/bookings', {
        method: 'POST',
        json: { holdId, contact, combos },
      });
      return payload.data;
    },

    /**
     * Khách vãng lai tra cứu đặt chỗ bằng mã và email (`POST /api/v1/guest/bookings/lookup`).
     *
     * @param {{ code: string, email: string, signal?: AbortSignal }} params
     */
    async lookupGuestBooking({ code, email, signal }) {
      const payload = await fetcher('/guest/bookings/lookup', {
        method: 'POST',
        json: { code, email },
        signal,
      });
      return payload.data;
    },

    /**
     * Khách vãng lai hủy đặt chỗ bằng mã và email (`POST /api/v1/guest/bookings/cancel`).
     *
     * @param {{ code: string, email: string, signal?: AbortSignal }} params
     */
    async cancelGuestBooking({ code, email, signal }) {
      const payload = await fetcher('/guest/bookings/cancel', {
        method: 'POST',
        json: { code, email },
        signal,
      });
      return payload.data;
    },
  };
}

export const bookingApi = createBookingApi();

export const guestTokenStore = {
  get: getGuestToken,
  set: setGuestToken,
};
