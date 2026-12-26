export const DEFAULT_PAGE = 1;
export const DEFAULT_PAGE_SIZE = 20;
export const MAX_PAGE_SIZE = 100;
export const PAGE_SIZE_OPTIONS = [10, 20, 50, 100];

const RESERVED_QUERY_KEYS = new Set(['page', 'pageSize', 'sort']);
const POSITIVE_INT_PATTERN = /^[1-9]\d*$/;
const VALID_SORT_DIRECTIONS = new Set(['asc', 'desc']);
const NUMBER_FORMATTER = new Intl.NumberFormat('vi-VN');

export function normalizeKeyList(keys, { excludeReserved = false } = {}) {
  if (!Array.isArray(keys)) {
    return [];
  }

  const seen = new Set();
  const result = [];

  for (const key of keys) {
    if (typeof key !== 'string') {
      continue;
    }

    const trimmed = key.trim();

    if (!trimmed || seen.has(trimmed)) {
      continue;
    }

    if (excludeReserved && RESERVED_QUERY_KEYS.has(trimmed)) {
      continue;
    }

    seen.add(trimmed);
    result.push(trimmed);
  }

  return result;
}

export function normalizeFilterOptions(filters) {
  if (!Array.isArray(filters)) {
    return [];
  }

  const optionsByKey = new Map();

  for (const filter of filters) {
    if (!filter || typeof filter !== 'object' || typeof filter.key !== 'string') {
      continue;
    }

    const key = filter.key.trim();

    if (!key || RESERVED_QUERY_KEYS.has(key)) {
      continue;
    }

    let allowedValues = optionsByKey.get(key);

    if (!allowedValues) {
      allowedValues = new Set();
      optionsByKey.set(key, allowedValues);
    }

    if (!Array.isArray(filter.options)) {
      continue;
    }

    for (const option of filter.options) {
      if (!option || typeof option !== 'object') {
        continue;
      }

      if (option.value === null || option.value === undefined) {
        continue;
      }

      const normalizedValue = String(option.value).trim();

      if (normalizedValue !== '') {
        allowedValues.add(normalizedValue);
      }
    }
  }

  return Array.from(optionsByKey, ([key, values]) => [key, Array.from(values)]);
}

export function parsePositiveInt(value) {
  if (typeof value === 'number') {
    return Number.isSafeInteger(value) && value >= 1 ? value : null;
  }

  if (typeof value === 'string') {
    const trimmed = value.trim();

    if (!POSITIVE_INT_PATTERN.test(trimmed)) {
      return null;
    }

    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed) && parsed >= 1 ? parsed : null;
  }

  return null;
}

export function parsePage(value) {
  return parsePositiveInt(value) ?? DEFAULT_PAGE;
}

export function parsePageSize(value) {
  const parsed = parsePositiveInt(value);

  if (parsed === null || parsed > MAX_PAGE_SIZE) {
    return DEFAULT_PAGE_SIZE;
  }

  return parsed;
}

export function isValidPageSize(value) {
  const parsed = parsePositiveInt(value);
  return parsed !== null && parsed <= MAX_PAGE_SIZE;
}

export function parseSort(value, allowedSortKeys) {
  if (typeof value !== 'string' || !allowedSortKeys || allowedSortKeys.size === 0) {
    return null;
  }

  const parts = value.trim().split(':');

  if (parts.length !== 2) {
    return null;
  }

  const [field, direction] = parts;

  if (!allowedSortKeys.has(field) || !VALID_SORT_DIRECTIONS.has(direction)) {
    return null;
  }

  return `${field}:${direction}`;
}

export function splitSort(sortValue) {
  if (typeof sortValue !== 'string' || !sortValue.includes(':')) {
    return { field: '', direction: '' };
  }

  const [field, direction] = sortValue.split(':');
  return { field, direction };
}

export function buildQueryFromSearchParams(
  searchParams,
  { sortKeySet, filterKeyList = [], filterOptionMap, defaultSort } = {},
) {
  const page = parsePage(searchParams.get('page'));
  const pageSize = parsePageSize(searchParams.get('pageSize'));
  const validDefaultSort = parseSort(defaultSort, sortKeySet);
  const urlSort = parseSort(searchParams.get('sort'), sortKeySet);
  const sort = urlSort ?? validDefaultSort;

  const query = { page, pageSize };

  if (sort) {
    query.sort = sort;
  }

  for (const key of filterKeyList) {
    const raw = searchParams.get(key);

    if (typeof raw !== 'string') {
      continue;
    }

    const trimmed = raw.trim();

    if (trimmed === '') {
      continue;
    }

    const allowedValues = filterOptionMap?.get(key);

    if (allowedValues && !allowedValues.has(trimmed)) {
      continue;
    }

    query[key] = trimmed;
  }

  return query;
}

export function getPaginationItems(currentPage, totalPages) {
  if (!Number.isSafeInteger(totalPages) || totalPages < 1) {
    return [];
  }

  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const safeCurrent = Math.min(Math.max(currentPage, 1), totalPages);

  if (safeCurrent <= 3) {
    return [1, 2, 3, 4, 'ellipsis-end', totalPages];
  }

  if (safeCurrent >= totalPages - 2) {
    return [1, 'ellipsis-start', totalPages - 3, totalPages - 2, totalPages - 1, totalPages];
  }

  return [
    1,
    'ellipsis-start',
    safeCurrent - 1,
    safeCurrent,
    safeCurrent + 1,
    'ellipsis-end',
    totalPages,
  ];
}

export function resolveErrorMessage(error) {
  if (typeof error === 'string' && error.trim() !== '') {
    return error.trim();
  }

  if (error && typeof error.message === 'string' && error.message.trim() !== '') {
    return error.message.trim();
  }

  return 'Không thể tải dữ liệu. Vui lòng thử lại.';
}

export function formatCount(value) {
  return Number.isSafeInteger(value) ? NUMBER_FORMATTER.format(value) : '0';
}
