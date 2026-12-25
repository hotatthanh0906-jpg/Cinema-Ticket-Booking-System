export const DEFAULT_MOVIE_PAGE = 1;
export const DEFAULT_MOVIE_PAGE_SIZE = 12;
export const MAX_MOVIE_PAGE_SIZE = 100;
export const DEFAULT_MOVIE_SORT = 'releaseDate:desc';
export const SUGGESTION_MIN_LENGTH = 2;
export const SUGGESTION_LIMIT = 8;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const POSITIVE_INT_RE = /^\d+$/;
const MOVIE_STATUSES = new Set(['now_showing', 'coming_soon', 'ended']);
const MOVIE_SORTS = new Set(['title:asc', 'title:desc', 'releaseDate:asc', 'releaseDate:desc']);
const TITLE_COLLATOR = new Intl.Collator('vi');

export function normalizeUuid(value) {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  return UUID_RE.test(trimmed) ? trimmed.toLowerCase() : null;
}

export function normalizeSearch(value) {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[đĐ]/g, 'd')
    .normalize('NFD')
    .replace(/\p{Mn}/gu, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

const parseStatus = (v) =>
  typeof v === 'string' && MOVIE_STATUSES.has(v.trim()) ? v.trim() : null;
const parseSort = (v) =>
  typeof v === 'string' && MOVIE_SORTS.has(v.trim()) ? v.trim() : DEFAULT_MOVIE_SORT;

function parseSafePositiveInt(value, fallback, max = Number.MAX_SAFE_INTEGER) {
  const num =
    typeof value === 'number'
      ? value
      : typeof value === 'string' && POSITIVE_INT_RE.test(value.trim())
        ? Number(value.trim())
        : NaN;
  return Number.isSafeInteger(num) && num >= 1 && num <= max ? num : fallback;
}

export function parseMovieSearchParams(input) {
  const params = input instanceof URLSearchParams ? input : new URLSearchParams(input ?? '');
  return {
    q: (params.get('q') ?? '').trim(),
    genreId: normalizeUuid(params.get('genreId')),
    status: parseStatus(params.get('status')),
    sort: parseSort(params.get('sort')),
    page: parseSafePositiveInt(params.get('page'), DEFAULT_MOVIE_PAGE),
    pageSize: DEFAULT_MOVIE_PAGE_SIZE,
  };
}

export function buildMovieSearchParams(filters = {}) {
  const source = filters ?? {};
  const params = new URLSearchParams();
  const q = typeof source.q === 'string' ? source.q.trim() : '';
  const genreId = normalizeUuid(source.genreId);
  const status = parseStatus(source.status);
  const sort = parseSort(source.sort);
  const page = parseSafePositiveInt(source.page, DEFAULT_MOVIE_PAGE);

  if (q) params.set('q', q);
  if (genreId) params.set('genreId', genreId);
  if (status) params.set('status', status);
  if (sort !== DEFAULT_MOVIE_SORT) params.set('sort', sort);
  if (page > DEFAULT_MOVIE_PAGE) params.set('page', String(page));
  return params;
}

export function updateMovieSearchParams(currentParams, patch = {}) {
  const current = parseMovieSearchParams(currentParams);
  const merged = parseMovieSearchParams(buildMovieSearchParams({ ...current, ...(patch ?? {}) }));
  const resetPage =
    merged.q !== current.q ||
    merged.genreId !== current.genreId ||
    merged.status !== current.status ||
    merged.sort !== current.sort;
  return buildMovieSearchParams(resetPage ? { ...merged, page: DEFAULT_MOVIE_PAGE } : merged);
}

const compareIdAsc = (a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0);

function compareMovies(a, b, sort) {
  const [field, direction] = sort.split(':');
  const factor = direction === 'desc' ? -1 : 1;

  if (field === 'releaseDate') {
    const aDate = a.releaseDate ?? null;
    const bDate = b.releaseDate ?? null;
    if (aDate === null && bDate === null) return compareIdAsc(a, b);
    if (aDate === null) return 1;
    if (bDate === null) return -1;
    return aDate !== bDate ? (aDate < bDate ? -1 : 1) * factor : compareIdAsc(a, b);
  }

  const cmp = TITLE_COLLATOR.compare(a.title, b.title);
  return cmp !== 0 ? cmp * factor : compareIdAsc(a, b);
}

export function filterMovies(movies, rawFilters = {}) {
  const list = Array.isArray(movies) ? movies : [];
  const source = rawFilters ?? {};
  const q = normalizeSearch(source.q);
  const genreId = normalizeUuid(source.genreId);
  const status = parseStatus(source.status);
  const sort = parseSort(source.sort);
  const page = parseSafePositiveInt(source.page, DEFAULT_MOVIE_PAGE);
  const pageSize = parseSafePositiveInt(
    source.pageSize,
    DEFAULT_MOVIE_PAGE_SIZE,
    MAX_MOVIE_PAGE_SIZE,
  );

  const matched = list.filter((movie) => {
    if (status && movie.status !== status) return false;
    if (genreId && !movie.genres?.some((g) => g.id.toLowerCase() === genreId)) return false;
    if (q && !normalizeSearch(movie.title).includes(q)) return false;
    return true;
  });

  matched.sort((a, b) => compareMovies(a, b, sort));
  const total = matched.length;
  const start = (page - 1) * pageSize;
  return {
    data: matched.slice(start, start + pageSize),
    meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
  };
}

export function getMovieSuggestions(movies, query) {
  const list = Array.isArray(movies) ? movies : [];
  const normalized = normalizeSearch(query);
  if (normalized.length < SUGGESTION_MIN_LENGTH) return [];

  return list
    .filter((movie) => normalizeSearch(movie.title).includes(normalized))
    .sort((a, b) => compareMovies(a, b, 'title:asc'))
    .slice(0, SUGGESTION_LIMIT)
    .map(({ id, title, posterUrl }) => ({ id, title, posterUrl }));
}
