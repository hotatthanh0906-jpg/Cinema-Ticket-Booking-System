import { apiFetch } from '@/lib/api';

function buildPathWithParams(pathname, params) {
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

function normalizeListResponse(payload, { page = 1, pageSize = 20 } = {}) {
  const data = Array.isArray(payload?.data) ? payload.data : [];
  const meta = payload?.meta ?? {
    page,
    pageSize,
    total: data.length,
    totalPages: data.length > 0 ? 1 : 0,
  };
  return { data, meta };
}

export function createCheckInApi(fetcher = apiFetch) {
  return {
    async checkIn(ticketCode) {
      const payload = await fetcher('/check-ins', {
        method: 'POST',
        json: { ticketCode },
      });
      return payload.data;
    },

    async listShowtimes(
      { page = 1, pageSize = 50, sort = 'starts_at:asc', status } = {},
      { signal } = {},
    ) {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('pageSize', String(pageSize));
      if (sort) params.set('sort', sort);
      if (status) params.set('status', status);

      const payload = await fetcher(buildPathWithParams('/showtimes', params), { signal });
      return normalizeListResponse(payload, { page, pageSize });
    },

    async listShowtimeAttendees(
      showtimeId,
      { page = 1, pageSize = 20, status } = {},
      { signal } = {},
    ) {
      const params = new URLSearchParams();
      params.set('page', String(page));
      params.set('pageSize', String(pageSize));
      if (status) params.set('status', status);

      const payload = await fetcher(
        buildPathWithParams(`/showtimes/${encodeURIComponent(showtimeId)}/attendees`, params),
        { signal },
      );
      return normalizeListResponse(payload, { page, pageSize });
    },
  };
}

export const checkInApi = createCheckInApi();
