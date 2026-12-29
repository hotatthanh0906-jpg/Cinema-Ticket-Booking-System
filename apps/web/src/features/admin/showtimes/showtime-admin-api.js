import { apiFetch } from '@/lib/api';
import { ApiError } from '@/lib/api-error';
import { buildShowtimeStatusPayload } from './showtime-validation.js';

const MAX_LOOKUP_PAGE_SIZE = 100;

const API_FIELD_TO_FORM_FIELD = Object.freeze({
  movieId: 'movieId',
  roomId: 'roomId',
  startsAt: 'startsAtLocal',
  format: 'format',
  languageMode: 'languageMode',
});

function buildPathWithParams(pathname, params) {
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

function normalizeListResponse(payload, query = {}) {
  const data = Array.isArray(payload?.data) ? payload.data : [];
  const page = query.page ?? 1;
  const pageSize = query.pageSize ?? 20;
  const meta = payload?.meta ?? {
    page,
    pageSize,
    total: data.length,
    totalPages: data.length > 0 ? 1 : 0,
  };
  return { data, meta };
}

/**
 * Fetches every page of a paginated catalog endpoint (pageSize = 100) so dynamic select
 * options never silently truncate beyond page 1.
 */
async function fetchAllPages(pathname, baseParams = new URLSearchParams(), { signal } = {}) {
  const items = [];
  const seenIds = new Set();
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages) {
    signal?.throwIfAborted();
    const params = new URLSearchParams(baseParams);
    params.set('page', String(page));
    params.set('pageSize', String(MAX_LOOKUP_PAGE_SIZE));

    const payload = await apiFetch(buildPathWithParams(pathname, params), { signal });
    const pageItems = Array.isArray(payload?.data) ? payload.data : [];
    const meta = payload?.meta;

    if (
      meta &&
      typeof meta.page === 'number' &&
      Number.isSafeInteger(meta.page) &&
      meta.page !== page
    ) {
      break;
    }

    let added = 0;
    for (const item of pageItems) {
      const key =
        typeof item?.id === 'string' && item.id.trim() ? item.id.trim().toLowerCase() : null;
      if (key) {
        if (seenIds.has(key)) continue;
        seenIds.add(key);
      }
      items.push(item);
      added += 1;
    }

    if (page === 1) {
      if (
        pageItems.length > 0 &&
        typeof meta?.totalPages === 'number' &&
        Number.isSafeInteger(meta.totalPages) &&
        meta.totalPages >= 1
      ) {
        totalPages = meta.totalPages;
      } else {
        break;
      }
    } else {
      if (
        typeof meta?.totalPages === 'number' &&
        Number.isSafeInteger(meta.totalPages) &&
        meta.totalPages >= 1
      ) {
        totalPages = Math.min(totalPages, meta.totalPages);
      }
      if (pageItems.length === 0 || added === 0) {
        break;
      }
    }

    page += 1;
  }

  return items;
}

const DEFAULT_API_ERROR_MESSAGE = 'Không thể thực hiện yêu cầu. Vui lòng thử lại.';

export function isInvalidStateConflictError(error) {
  return error instanceof ApiError && error.status === 409 && error.code === 'INVALID_STATE';
}

export function getShowtimeApiErrorMessage(error, fallback = DEFAULT_API_ERROR_MESSAGE) {
  if (error instanceof ApiError) {
    const trimmed = typeof error.message === 'string' ? error.message.trim() : '';
    if (trimmed !== '' && trimmed !== DEFAULT_API_ERROR_MESSAGE) {
      return trimmed;
    }
    if (error.code === 'SHOWTIME_OVERLAP') {
      return 'Phòng chiếu đã có suất khác trong khung giờ này (tính cả 15 phút dọn phòng).';
    }
    if (error.code === 'INVALID_STATE') {
      return 'Trạng thái suất chiếu hoặc phòng chiếu không cho phép thực hiện thao tác này.';
    }
    return fallback;
  }
  if (error && typeof error.message === 'string' && error.message.trim() !== '') {
    return error.message.trim();
  }
  return fallback;
}

export function applyShowtimeApiFormError(error, form, fieldNames) {
  if (error?.name === 'AbortError') return;

  if (error instanceof ApiError && error.status === 422) {
    for (const detail of error.details) {
      const rawField = detail.field?.replace(/^body\./, '');
      const mappedField = rawField ? (API_FIELD_TO_FORM_FIELD[rawField] ?? rawField) : null;
      if (mappedField && fieldNames.includes(mappedField)) {
        form.setError(mappedField, { type: 'server', message: detail.message });
      }
    }
  }

  if (error instanceof ApiError && error.code === 'SHOWTIME_OVERLAP') {
    form.setError('startsAtLocal', {
      type: 'server',
      message: 'Khung giờ này bị trùng với suất khác trong cùng phòng (tính cả 15 phút dọn phòng).',
    });
  }

  form.setError('root.server', {
    type: 'server',
    message: getShowtimeApiErrorMessage(error),
  });
}

export async function listAdminShowtimes(query = {}, { signal } = {}) {
  const params = new URLSearchParams();
  params.set('page', String(query.page ?? 1));
  params.set('pageSize', String(query.pageSize ?? 20));
  if (query.sort) params.set('sort', query.sort);
  if (query.movieId) params.set('movieId', query.movieId);
  if (query.cinemaId) params.set('cinemaId', query.cinemaId);
  if (query.date) params.set('date', query.date);
  if (query.format) params.set('format', query.format);
  if (query.timeFrom) params.set('timeFrom', query.timeFrom);
  if (query.timeTo) params.set('timeTo', query.timeTo);
  if (query.status) params.set('status', query.status);

  const payload = await apiFetch(buildPathWithParams('/showtimes', params), { signal });
  return normalizeListResponse(payload, query);
}

export async function createAdminShowtime(values) {
  const payload = await apiFetch('/showtimes', {
    method: 'POST',
    json: values,
  });
  return payload.data;
}

export async function updateAdminShowtime(showtimeId, values) {
  const payload = await apiFetch(`/showtimes/${encodeURIComponent(showtimeId)}`, {
    method: 'PATCH',
    json: values,
  });
  return payload.data;
}

export async function changeAdminShowtimeStatus(showtimeId, status) {
  const body = buildShowtimeStatusPayload(status);
  const payload = await apiFetch(`/showtimes/${encodeURIComponent(showtimeId)}/status`, {
    method: 'PATCH',
    json: body,
  });
  return payload.data;
}

export async function deleteAdminShowtime(showtimeId) {
  await apiFetch(`/showtimes/${encodeURIComponent(showtimeId)}`, {
    method: 'DELETE',
  });
}

export async function listAllAdminMovies({ signal } = {}) {
  const params = new URLSearchParams();
  params.set('sort', 'title:asc');
  return fetchAllPages('/movies', params, { signal });
}

export async function listAllAdminCinemas({ signal } = {}) {
  const params = new URLSearchParams();
  params.set('sort', 'name:asc');
  return fetchAllPages('/cinemas', params, { signal });
}

export async function listAllCinemaRooms(cinemaId, { signal } = {}) {
  const params = new URLSearchParams();
  params.set('sort', 'name:asc');
  return fetchAllPages(`/cinemas/${encodeURIComponent(cinemaId)}/rooms`, params, { signal });
}
