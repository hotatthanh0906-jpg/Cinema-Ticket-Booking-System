import { useQuery } from '@tanstack/react-query';
import {
  getMovieDetail,
  getMovieSuggestionsApi,
  listCinemas,
  listGenres,
  listMovies,
  listShowtimes,
} from '@/features/catalog/catalog-api.js';
import {
  SUGGESTION_MIN_LENGTH,
  normalizeSearch,
  normalizeUuid,
} from '@/features/catalog/movie-filters.js';

export const catalogQueryKeys = {
  all: ['catalog'],
  genres: () => ['catalog', 'genres'],
  cinemas: () => ['catalog', 'cinemas'],
  movies: (filters) => ['catalog', 'movies', filters],
  movieDetail: (movieId) => ['catalog', 'movie', movieId],
  suggestions: (q) => ['catalog', 'suggestions', q],
  showtimes: (filters) => ['catalog', 'showtimes', filters],
};

export function useMovies(filters, options = {}) {
  return useQuery({
    queryKey: catalogQueryKeys.movies(filters),
    queryFn: ({ signal }) => listMovies(filters, { signal }),
    staleTime: 30_000,
    ...options,
  });
}

export function useMovieDetail(movieId, options = {}) {
  const validId = normalizeUuid(movieId);
  return useQuery({
    queryKey: catalogQueryKeys.movieDetail(validId),
    queryFn: ({ signal }) => getMovieDetail(validId, { signal }),
    enabled: Boolean(validId) && (options.enabled ?? true),
    staleTime: 60_000,
  });
}

export function useGenres(options = {}) {
  return useQuery({
    queryKey: catalogQueryKeys.genres(),
    queryFn: ({ signal }) => listGenres({ signal }),
    staleTime: 5 * 60_000,
    ...options,
  });
}

export function useCinemas(options = {}) {
  return useQuery({
    queryKey: catalogQueryKeys.cinemas(),
    queryFn: ({ signal }) => listCinemas({ signal }),
    staleTime: 5 * 60_000,
    ...options,
  });
}

export function useMovieSuggestions(query, options = {}) {
  const normalized = normalizeSearch(query);
  const enabled =
    Array.from(normalized).length >= SUGGESTION_MIN_LENGTH && (options.enabled ?? true);

  return useQuery({
    queryKey: catalogQueryKeys.suggestions(normalized),
    queryFn: ({ signal }) => getMovieSuggestionsApi(query, { signal }),
    enabled,
    staleTime: 30_000,
  });
}

export function useShowtimes(filters, options = {}) {
  const enabled = options.enabled ?? true;
  return useQuery({
    queryKey: catalogQueryKeys.showtimes(filters),
    queryFn: ({ signal }) => listShowtimes(filters, { signal }),
    staleTime: 15_000,
    refetchInterval: enabled ? 60_000 : false,
    refetchIntervalInBackground: false,
    ...options,
    enabled,
  });
}
