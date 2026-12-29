import { apiFetch } from '@/lib/api';

const DATE_ONLY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function vnDateStartToIso(dateStr) {
  if (!dateStr) return undefined;
  const trimmed = String(dateStr).trim();
  if (!trimmed) return undefined;
  if (DATE_ONLY_PATTERN.test(trimmed)) {
    return `${trimmed}T00:00:00+07:00`;
  }
  return trimmed;
}

export function vnDateEndToIso(dateStr) {
  if (!dateStr) return undefined;
  const trimmed = String(dateStr).trim();
  if (!trimmed) return undefined;
  if (DATE_ONLY_PATTERN.test(trimmed)) {
    return `${trimmed}T23:59:59.999+07:00`;
  }
  return trimmed;
}

export function buildAdminBookingsSearchParams(filters = {}, { includeCinemaId = true } = {}) {
  const params = new URLSearchParams();

  if (filters.page) params.set('page', String(filters.page));
  if (filters.pageSize) params.set('pageSize', String(filters.pageSize));
  if (filters.sort) params.set('sort', String(filters.sort));

  const code = typeof filters.code === 'string' ? filters.code.trim().toUpperCase() : '';
  if (code) params.set('code', code);

  if (filters.status) params.set('status', String(filters.status));
  if (includeCinemaId && filters.cinemaId) params.set('cinemaId', String(filters.cinemaId));
  if (filters.showtimeId) params.set('showtimeId', String(filters.showtimeId));

  const fromIso = vnDateStartToIso(filters.from);
  if (fromIso) params.set('from', fromIso);

  const toIso = vnDateEndToIso(filters.to);
  if (toIso) params.set('to', toIso);

  return params;
}

export function createAdminBookingsApi(fetcher = apiFetch) {
  return {
    async listBookings(filters = {}, { signal, includeCinemaId = true } = {}) {
      const qs = buildAdminBookingsSearchParams(filters, { includeCinemaId }).toString();
      return fetcher(`/bookings${qs ? `?${qs}` : ''}`, { method: 'GET', signal });
    },

    async getBooking(bookingId, { signal } = {}) {
      const payload = await fetcher(`/bookings/${encodeURIComponent(bookingId)}`, {
        method: 'GET',
        signal,
      });
      return payload.data;
    },

    async cancelBooking(bookingId, { signal, expectedStatus } = {}) {
      const options = { method: 'POST', signal };
      if (expectedStatus) {
        options.json = { expectedStatus };
      }
      const payload = await fetcher(`/bookings/${encodeURIComponent(bookingId)}/cancel`, options);
      return payload.data;
    },

    async listCinemas({ signal } = {}) {
      const payload = await fetcher('/cinemas?pageSize=100', { method: 'GET', signal });
      return Array.isArray(payload?.data) ? payload.data : [];
    },
  };
}

export const adminBookingsApi = createAdminBookingsApi();
