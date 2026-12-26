import { apiFetch } from '@/lib/api';

import {
  DEFAULT_MOVIE_PAGE,
  DEFAULT_MOVIE_PAGE_SIZE,
  DEFAULT_MOVIE_SORT,
  normalizeUuid,
} from '@/features/catalog/movie-filters.js';

export function isCatalogMockEnabled() {
  return Boolean(import.meta.env.DEV && import.meta.env.VITE_CATALOG_MOCK === '1');
}

async function catalogFetch(path, options = {}) {
  if (import.meta.env.DEV && isCatalogMockEnabled()) {
    const { handleMockCatalogRequest } = await import('@/mocks/catalog/catalog-mock-adapter.js');
    return handleMockCatalogRequest(path, options);
  }
  return apiFetch(path, options);
}

function withQuery(pathname, params) {
  const query = params.toString();
  return query ? `${pathname}?${query}` : pathname;
}

export async function listMovies(filters = {}, { signal } = {}) {
  const params = new URLSearchParams();
  const page = filters.page ?? DEFAULT_MOVIE_PAGE;
  const pageSize = filters.pageSize ?? DEFAULT_MOVIE_PAGE_SIZE;
  params.set('page', String(page));
  params.set('pageSize', String(pageSize));

  if (typeof filters.q === 'string' && filters.q.trim()) {
    params.set('q', filters.q.trim());
  }
  const genreId = normalizeUuid(filters.genreId);
  if (genreId) {
    params.set('genreId', genreId);
  }
  if (filters.status) {
    params.set('status', filters.status);
  }
  params.set('sort', filters.sort || DEFAULT_MOVIE_SORT);

  const payload = await catalogFetch(withQuery('/movies', params), { signal });
  return {
    data: Array.isArray(payload?.data) ? payload.data : [],
    meta: payload?.meta ?? {
      page,
      pageSize,
      total: Array.isArray(payload?.data) ? payload.data.length : 0,
      totalPages: Array.isArray(payload?.data) && payload.data.length > 0 ? 1 : 0,
    },
  };
}

export async function getMovieDetail(movieId, { signal } = {}) {
  const payload = await catalogFetch(`/movies/${encodeURIComponent(movieId)}`, { signal });
  return payload.data;
}

const MAX_LIST_PAGE_SIZE = 100;

async function fetchAllPages(pathname, baseParams = new URLSearchParams(), { signal } = {}) {
  const items = [];
  const seenIds = new Set();
  let page = 1;
  let totalPages = 1;
  let reportedTotal = null;

  while (page <= totalPages) {
    signal?.throwIfAborted();

    const params = new URLSearchParams(baseParams);
    params.set('page', String(page));
    params.set('pageSize', String(MAX_LIST_PAGE_SIZE));

    const payload = await catalogFetch(withQuery(pathname, params), { signal });
    const pageItems = Array.isArray(payload?.data) ? payload.data : [];
    const meta = payload?.meta;

    // Guard against page mismatch on malformed/non-paginating responses.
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
      if (typeof meta?.total === 'number' && Number.isSafeInteger(meta.total) && meta.total >= 0) {
        reportedTotal = meta.total;
      }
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
        // Stop immediately on empty or duplicate-only pages to prevent non-progress loops.
        break;
      }
    }

    page += 1;
  }

  return {
    data: items,
    meta: {
      page: 1,
      pageSize: MAX_LIST_PAGE_SIZE,
      total: reportedTotal !== null ? Math.max(items.length, reportedTotal) : items.length,
      totalPages: items.length > 0 ? Math.max(1, totalPages) : 0,
    },
  };
}

export async function listGenres({ signal } = {}) {
  const result = await fetchAllPages('/genres', new URLSearchParams(), { signal });
  return result.data;
}

export async function listCinemas({ signal } = {}) {
  const params = new URLSearchParams();
  params.set('sort', 'name:asc');
  const result = await fetchAllPages('/cinemas', params, { signal });
  return result.data;
}

export async function getMovieSuggestionsApi(query, { signal } = {}) {
  const params = new URLSearchParams();
  params.set('q', query.trim());
  const payload = await catalogFetch(withQuery('/search/suggestions', params), { signal });
  return Array.isArray(payload?.data) ? payload.data : [];
}

export async function listShowtimes(filters = {}, { signal } = {}) {
  const params = new URLSearchParams();
  params.set('sort', filters.sort || 'startsAt:asc');

  if (filters.movieId) params.set('movieId', filters.movieId);
  if (filters.cinemaId) params.set('cinemaId', filters.cinemaId);
  if (filters.date) params.set('date', filters.date);
  if (filters.format) params.set('format', filters.format);
  if (filters.timeFrom) params.set('timeFrom', filters.timeFrom);
  if (filters.timeTo) params.set('timeTo', filters.timeTo);

  return fetchAllPages('/showtimes', params, { signal });
}
