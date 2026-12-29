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

    async createBookingPayment(bookingId, { signal } = {}) {
      const payload = await fetcher(`/bookings/${encodeURIComponent(bookingId)}/payments`, {
        method: 'POST',
        signal,
      });
      return payload.data;
    },

    async simulateBookingPayment(bookingId, paymentId, outcome, { signal } = {}) {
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

export const paymentApi = createPaymentApi();
