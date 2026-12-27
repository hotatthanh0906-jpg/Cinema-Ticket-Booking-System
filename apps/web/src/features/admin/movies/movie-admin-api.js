import { z } from 'zod';
import { apiFetch } from '@/lib/api';
import { ApiError } from '@/lib/api-error';
import { AGE_RATING_DESCRIPTIONS, MOVIE_STATUS_LABELS } from '@/features/catalog/catalog-utils.js';
import { normalizeSearch, normalizeUuid } from '@/features/catalog/movie-filters.js';
import {
  ageRatingSchema,
  createMovieSchema,
  movieStatusSchema,
  updateMovieSchema,
} from '../../../../../../packages/shared/src/catalog/movie.schema.js';
import {
  createGenreSchema,
  updateGenreSchema,
} from '../../../../../../packages/shared/src/catalog/genre.schema.js';

export {
  ageRatingSchema,
  createGenreSchema,
  createMovieSchema,
  movieStatusSchema,
  updateGenreSchema,
  updateMovieSchema,
};

export const MOVIE_SORT_KEYS = Object.freeze(['releaseDate', 'title']);
export const MOVIE_FILTER_KEYS = Object.freeze(['q', 'genreId', 'status']);

export const MOVIE_STATUS_OPTIONS = Object.freeze(
  movieStatusSchema.options.map((value) => ({
    value,
    label: MOVIE_STATUS_LABELS[value] ?? value,
  })),
);

export const AGE_RATING_OPTIONS = Object.freeze(
  ageRatingSchema.options.map((value) => ({
    value,
    label: `${value} — ${AGE_RATING_DESCRIPTIONS[value] ?? value}`,
    shortLabel: value,
  })),
);

const OPTIONAL_MOVIE_FIELDS = Object.freeze([
  'originalTitle',
  'synopsis',
  'releaseDate',
  'posterUrl',
  'trailerUrl',
]);

const MAX_LOOKUP_PAGE_SIZE = 100;

function optionalField(schema, invalidMessage) {
  return z
    .string({ error: invalidMessage })
    .trim()
    .transform((value) => (value === '' ? undefined : value))
    .pipe(schema);
}

const durationMinutesField = z
  .union([z.string(), z.number()], { error: 'Thời lượng phải là số nguyên.' })
  .transform((value, context) => {
    if (typeof value === 'number') {
      if (!Number.isFinite(value)) {
        context.addIssue({ code: 'custom', message: 'Thời lượng phải là số nguyên.' });
        return z.NEVER;
      }
      return value;
    }

    const trimmed = value.trim();
    if (trimmed === '') {
      context.addIssue({ code: 'custom', message: 'Thời lượng phim không được để trống.' });
      return z.NEVER;
    }
    if (!/^-?\d+$/.test(trimmed)) {
      context.addIssue({ code: 'custom', message: 'Thời lượng phải là số nguyên.' });
      return z.NEVER;
    }
    return Number(trimmed);
  })
  .pipe(createMovieSchema.shape.durationMinutes);

export const movieFormSchema = z.strictObject({
  title: createMovieSchema.shape.title,
  durationMinutes: durationMinutesField,
  ageRating: ageRatingSchema,
  status: movieStatusSchema,
  genreIds: createMovieSchema.shape.genreIds,
  originalTitle: optionalField(createMovieSchema.shape.originalTitle, 'Tên gốc không hợp lệ.'),
  synopsis: optionalField(createMovieSchema.shape.synopsis, 'Nội dung phim không hợp lệ.'),
  releaseDate: optionalField(createMovieSchema.shape.releaseDate, 'Ngày khởi chiếu không hợp lệ.'),
  posterUrl: optionalField(createMovieSchema.shape.posterUrl, 'Đường dẫn poster không hợp lệ.'),
  trailerUrl: optionalField(createMovieSchema.shape.trailerUrl, 'Đường dẫn trailer không hợp lệ.'),
});

export const genreFormSchema = createGenreSchema;

function normalizeText(value) {
  return typeof value === 'string' ? value.trim() : '';
}

function normalizeGenreIdList(ids) {
  return (Array.isArray(ids) ? ids : [])
    .map((id) => (typeof id === 'string' ? id.trim().toLowerCase() : ''))
    .filter(Boolean);
}

function areIdSetsEqual(firstIds, secondIds) {
  const first = [...new Set(firstIds)].sort();
  const second = [...new Set(secondIds)].sort();
  if (first.length !== second.length) return false;
  return first.every((id, index) => id === second[index]);
}

export function buildCreateMoviePayload(values) {
  const payload = {
    title: values.title,
    durationMinutes: values.durationMinutes,
    ageRating: values.ageRating,
    status: values.status,
    genreIds: normalizeGenreIdList(values.genreIds),
  };

  for (const field of OPTIONAL_MOVIE_FIELDS) {
    const value = normalizeText(values[field]);
    if (value !== '') {
      payload[field] = value;
    }
  }

  return createMovieSchema.parse(payload);
}

export function buildUpdateMoviePayload(values, initialMovie) {
  if (!initialMovie) {
    return updateMovieSchema.parse(buildCreateMoviePayload(values));
  }

  const diff = {};
  const nextTitle = normalizeText(values.title);
  if (nextTitle !== normalizeText(initialMovie.title)) {
    diff.title = nextTitle;
  }

  const nextDuration = Number(values.durationMinutes);
  if (nextDuration !== initialMovie.durationMinutes) {
    diff.durationMinutes = nextDuration;
  }

  if (values.ageRating !== initialMovie.ageRating) {
    diff.ageRating = values.ageRating;
  }

  if (values.status !== initialMovie.status) {
    diff.status = values.status;
  }

  const nextGenreIds = normalizeGenreIdList(values.genreIds);
  const initialGenreIds = normalizeGenreIdList(
    (initialMovie.genres ?? []).map((genre) => genre?.id),
  );
  if (!areIdSetsEqual(nextGenreIds, initialGenreIds)) {
    diff.genreIds = nextGenreIds;
  }

  for (const field of OPTIONAL_MOVIE_FIELDS) {
    const initialValue = normalizeText(initialMovie[field]);
    const nextValue = normalizeText(values[field]);

    if (nextValue === '') {
      if (initialValue !== '') {
        diff[field] = null;
      }
    } else if (nextValue !== initialValue) {
      diff[field] = nextValue;
    }
  }

  if (Object.keys(diff).length === 0) {
    return null;
  }

  return updateMovieSchema.parse(diff);
}

export function buildCreateGenrePayload(values) {
  return createGenreSchema.parse({ name: values.name });
}

export function buildUpdateGenrePayload(values, initialGenre) {
  const nextName = normalizeText(values.name);
  if (initialGenre && nextName === normalizeText(initialGenre.name)) {
    return null;
  }
  return updateGenreSchema.parse({ name: nextName });
}

export function applyCatalogFormError(error, form, fieldNames) {
  if (error?.name === 'AbortError') return;

  if (error instanceof ApiError && error.status === 422) {
    for (const detail of error.details) {
      const normalized = detail.field?.replace(/^body\./, '');
      if (!normalized) continue;

      if (fieldNames.includes(normalized)) {
        form.setError(normalized, { type: 'server', message: detail.message });
      } else if (normalized.startsWith('genreIds.') && fieldNames.includes('genreIds')) {
        form.setError('genreIds', { type: 'server', message: detail.message });
      }
    }
  }

  form.setError('root.server', {
    type: 'server',
    message:
      error instanceof ApiError ? error.message : 'Không thể thực hiện yêu cầu. Vui lòng thử lại.',
  });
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

export async function listAdminMovies(query = {}, { signal } = {}) {
  const params = new URLSearchParams();
  params.set('page', String(query.page ?? 1));
  params.set('pageSize', String(query.pageSize ?? 20));

  if (typeof query.sort === 'string' && query.sort.trim() !== '') {
    params.set('sort', query.sort.trim());
  }

  if (typeof query.q === 'string') {
    const trimmed = query.q.trim();
    if (!trimmed.includes('\0') && Array.from(normalizeSearch(trimmed)).length >= 1) {
      params.set('q', trimmed);
    }
  }

  const validGenreId = normalizeUuid(query.genreId);
  if (validGenreId) {
    params.set('genreId', validGenreId);
  }

  if (typeof query.status === 'string' && movieStatusSchema.options.includes(query.status)) {
    params.set('status', query.status);
  }

  const payload = await apiFetch(`/movies?${params.toString()}`, { signal });
  return normalizeListResponse(payload, query);
}

export async function createAdminMovie(values) {
  const payload = await apiFetch('/movies', {
    method: 'POST',
    json: values,
  });
  return payload.data;
}

export async function updateAdminMovie(movieId, values) {
  const payload = await apiFetch(`/movies/${encodeURIComponent(movieId)}`, {
    method: 'PATCH',
    json: values,
  });
  return payload.data;
}

export async function deleteAdminMovie(movieId) {
  await apiFetch(`/movies/${encodeURIComponent(movieId)}`, {
    method: 'DELETE',
  });
}

export async function listAdminGenres(query = {}, { signal } = {}) {
  const params = new URLSearchParams();
  params.set('page', String(query.page ?? 1));
  params.set('pageSize', String(query.pageSize ?? 20));
  const payload = await apiFetch(`/genres?${params.toString()}`, { signal });
  return normalizeListResponse(payload, query);
}

export async function listAllAdminGenres({ signal } = {}) {
  const items = [];
  const seenIds = new Set();
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages) {
    signal?.throwIfAborted();
    const params = new URLSearchParams({
      page: String(page),
      pageSize: String(MAX_LOOKUP_PAGE_SIZE),
    });
    const payload = await apiFetch(`/genres?${params.toString()}`, { signal });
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
    for (const genre of pageItems) {
      const key = typeof genre?.id === 'string' ? genre.id.trim().toLowerCase() : null;
      if (key) {
        if (seenIds.has(key)) continue;
        seenIds.add(key);
      }
      items.push(genre);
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

export async function createAdminGenre(values) {
  const payload = await apiFetch('/genres', {
    method: 'POST',
    json: values,
  });
  return payload.data;
}

export async function updateAdminGenre(genreId, values) {
  const payload = await apiFetch(`/genres/${encodeURIComponent(genreId)}`, {
    method: 'PATCH',
    json: values,
  });
  return payload.data;
}

export async function deleteAdminGenre(genreId) {
  await apiFetch(`/genres/${encodeURIComponent(genreId)}`, {
    method: 'DELETE',
  });
}
