import { apiFetch } from '@/lib/api';

export function createPaymentApi(fetcher = apiFetch) {
  return {
    async getBookingDetail(bookingId, { signal } = {}) {
      const payload = await fetcher(`/bookings/${encodeURIComponent(bookingId)}`, {
        method: 'GET',
        signal,
      });
      return payload.data;
    },

    async createBookingPayment(bookingId) {
      const payload = await fetcher(`/bookings/${encodeURIComponent(bookingId)}/payments`, {
        method: 'POST',
      });
      return payload.data;
    },

    async simulateBookingPayment(bookingId, paymentId, outcome) {
      const payload = await fetcher(
        `/bookings/${encodeURIComponent(bookingId)}/payments/${encodeURIComponent(paymentId)}/simulate`,
        {
          method: 'POST',
          json: { outcome },
        },
      );
      return payload.data;
    },
  };
}

export const paymentApi = createPaymentApi();
