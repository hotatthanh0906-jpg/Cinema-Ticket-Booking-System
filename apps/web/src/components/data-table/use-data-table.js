import { useCallback, useMemo, useRef } from 'react';
import { useLocation, useNavigate } from 'react-router';
import {
  DEFAULT_PAGE,
  DEFAULT_PAGE_SIZE,
  buildQueryFromSearchParams,
  isValidPageSize,
  normalizeFilterOptions,
  normalizeKeyList,
  parsePositiveInt,
  parseSort,
} from './table-query.js';

export function useDataTable({
  sortKeys = [],
  filterKeys = [],
  defaultSort = '',
  filters = [],
} = {}) {
  const location = useLocation();
  const navigate = useNavigate();

  const searchParams = useMemo(() => new URLSearchParams(location.search), [location.search]);

  const normalizedSortKeys = normalizeKeyList(sortKeys);
  const normalizedFilters = normalizeFilterOptions(filters);
  const normalizedFilterKeys = normalizeKeyList(
    [...(Array.isArray(filterKeys) ? filterKeys : []), ...normalizedFilters.map(([key]) => key)],
    { excludeReserved: true },
  );

  const sortSignature = JSON.stringify(normalizedSortKeys);
  const filterKeySignature = JSON.stringify(normalizedFilterKeys);
  const filterOptionsSignature = JSON.stringify(normalizedFilters);

  const sortKeySet = useMemo(() => new Set(JSON.parse(sortSignature)), [sortSignature]);
  const filterKeyList = useMemo(() => JSON.parse(filterKeySignature), [filterKeySignature]);
  const filterKeySet = useMemo(() => new Set(filterKeyList), [filterKeyList]);
  const filterOptionMap = useMemo(
    () =>
      new Map(JSON.parse(filterOptionsSignature).map(([key, values]) => [key, new Set(values)])),
    [filterOptionsSignature],
  );

  const query = useMemo(
    () =>
      buildQueryFromSearchParams(searchParams, {
        sortKeySet,
        filterKeyList,
        filterOptionMap,
        defaultSort,
      }),
    [searchParams, sortKeySet, filterKeyList, filterOptionMap, defaultSort],
  );

  const pendingSearch = useRef(null);
  const updateSearchParams = useCallback(
    (updater, navigateOptions) => {
      // Combine synchronous setters from one action before the router renders again.
      const pending = pendingSearch.current;
      const sameAction = pending?.location === location;
      const next = new URLSearchParams(sameAction ? pending.params : searchParams);
      updater(next);
      const searchString = next.toString();
      const update = { location, params: next };
      pendingSearch.current = update;
      queueMicrotask(() => {
        if (pendingSearch.current === update) pendingSearch.current = null;
      });

      navigate(
        {
          search: searchString ? `?${searchString}` : '',
          hash: location.hash,
        },
        sameAction ? { replace: true } : navigateOptions,
      );
    },
    [location, navigate, searchParams],
  );

  const setPage = useCallback(
    (nextPage, options) => {
      const parsed = parsePositiveInt(nextPage);

      if (parsed === null) {
        return;
      }

      const navigateOptions = options?.replace ? { replace: true } : undefined;

      updateSearchParams((next) => {
        if (parsed === DEFAULT_PAGE) {
          next.delete('page');
        } else {
          next.set('page', String(parsed));
        }
      }, navigateOptions);
    },
    [updateSearchParams],
  );

  const setPageSize = useCallback(
    (nextPageSize) => {
      if (!isValidPageSize(nextPageSize)) {
        return;
      }

      const parsed = parsePositiveInt(nextPageSize);

      updateSearchParams((next) => {
        if (parsed === DEFAULT_PAGE_SIZE) {
          next.delete('pageSize');
        } else {
          next.set('pageSize', String(parsed));
        }

        next.delete('page');
      });
    },
    [updateSearchParams],
  );

  const setSort = useCallback(
    (nextSort) => {
      const isClearing = nextSort === '' || nextSort === null || nextSort === undefined;

      if (isClearing) {
        updateSearchParams((next) => {
          next.delete('sort');
          next.delete('page');
        });
        return;
      }

      const parsed = parseSort(nextSort, sortKeySet);

      if (!parsed) {
        return;
      }

      updateSearchParams((next) => {
        next.set('sort', parsed);
        next.delete('page');
      });
    },
    [updateSearchParams, sortKeySet],
  );

  const setFilter = useCallback(
    (key, value) => {
      if (typeof key !== 'string' || !filterKeySet.has(key)) {
        return;
      }

      const normalized = value === null || value === undefined ? '' : String(value).trim();

      if (normalized !== '') {
        const allowedValues = filterOptionMap.get(key);

        if (allowedValues && !allowedValues.has(normalized)) {
          return;
        }
      }

      updateSearchParams((next) => {
        if (normalized === '') {
          next.delete(key);
        } else {
          next.set(key, normalized);
        }

        next.delete('page');
      });
    },
    [updateSearchParams, filterKeySet, filterOptionMap],
  );

  const reset = useCallback(() => {
    updateSearchParams((next) => {
      next.delete('page');
      next.delete('pageSize');
      next.delete('sort');

      for (const key of filterKeyList) {
        next.delete(key);
      }
    });
  }, [updateSearchParams, filterKeyList]);

  return {
    query,
    setPage,
    setPageSize,
    setSort,
    setFilter,
    reset,
  };
}
