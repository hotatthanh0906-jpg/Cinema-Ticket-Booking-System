import { apiFetch } from '@/lib/api';

function buildPathWithParams(pathname, params) {
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

function buildReportParams({ from, to, groupBy, cinemaId, movieId } = {}) {
  const params = new URLSearchParams();
  if (from) params.set('from', from);
  if (to) params.set('to', to);
  if (groupBy) params.set('groupBy', groupBy);
  if (cinemaId) params.set('cinemaId', cinemaId);
  if (movieId) params.set('movieId', movieId);
  return params;
}

export function createReportsApi(fetcher = apiFetch) {
  return {
    async getRevenueReport(query = {}, { signal } = {}) {
      const params = buildReportParams(query);
      const payload = await fetcher(buildPathWithParams('/reports/revenue', params), { signal });
      return Array.isArray(payload?.data) ? payload.data : [];
    },

    async getTicketsReport(query = {}, { signal } = {}) {
      const params = buildReportParams({
        from: query.from,
        to: query.to,
        groupBy: query.groupBy,
        cinemaId: query.cinemaId,
      });
      const payload = await fetcher(buildPathWithParams('/reports/tickets', params), { signal });
      return Array.isArray(payload?.data) ? payload.data : [];
    },

    async getOccupancyReport(query = {}, { signal } = {}) {
      const params = buildReportParams(query);
      const payload = await fetcher(buildPathWithParams('/reports/occupancy', params), { signal });
      return Array.isArray(payload?.data) ? payload.data : [];
    },

    async listCinemas({ signal } = {}) {
      const payload = await fetcher('/cinemas?page=1&pageSize=100&sort=name:asc', { signal });
      return Array.isArray(payload?.data) ? payload.data : [];
    },

    async listMovies({ signal } = {}) {
      const payload = await fetcher('/movies?page=1&pageSize=100&sort=title:asc', { signal });
      return Array.isArray(payload?.data) ? payload.data : [];
    },
  };
}

export const reportsApi = createReportsApi();
