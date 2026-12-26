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
     * Lấy chi tiết đặt chỗ (`GET /api/v1/bookings/:id`).
     *
     * @param {string} bookingId
     * @param {{ signal?: AbortSignal }} [options]
     */
    async getBooking(bookingId, { signal } = {}) {
      const payload = await fetcher(`/bookings/${encodeURIComponent(bookingId)}`, {
        method: 'GET',
        signal,
      });
      return payload.data;
    },

    /**
     * Khởi tạo hoặc tái dùng giao dịch thanh toán (`POST /api/v1/bookings/:id/payments`).
     *
     * @param {string} bookingId
     * @param {{ signal?: AbortSignal }} [options]
     */
    async createPayment(bookingId, { signal } = {}) {
      const payload = await fetcher(`/bookings/${encodeURIComponent(bookingId)}/payments`, {
        method: 'POST',
        signal,
      });
      return payload.data;
    },

    /**
     * Mô phỏng kết quả thanh toán (`POST /api/v1/bookings/:id/payments/:paymentId/simulate`).
     *
     * @param {{ bookingId: string, paymentId: string, outcome: 'success' | 'failed', signal?: AbortSignal }} params
     */
    async simulatePayment({ bookingId, paymentId, outcome, signal }) {
      const payload = await fetcher(
        `/bookings/${encodeURIComponent(bookingId)}/payments/${encodeURIComponent(paymentId)}/simulate`,
        {
          method: 'POST',
          json: { outcome },
          signal,
        },
      );
      return payload.data;
    },
  };
}

export const bookingApi = createBookingApi();

export const guestTokenStore = {
  get: getGuestToken,
  set: setGuestToken,
};
