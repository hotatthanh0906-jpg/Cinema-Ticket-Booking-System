import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  createAdminGenre,
  createAdminMovie,
  deleteAdminGenre,
  deleteAdminMovie,
  listAdminGenres,
  listAdminMovies,
  listAllAdminGenres,
  updateAdminGenre,
  updateAdminMovie,
} from './movie-admin-api.js';

export const adminCatalogMovieKeys = {
  all: ['admin', 'catalog'],
  moviesList: (query) => ['admin', 'catalog', 'movies', 'list', query],
  movieDetail: (movieId) => ['admin', 'catalog', 'movies', 'detail', movieId],
  genresList: (query) => ['admin', 'catalog', 'genres', 'list', query],
  genresLookup: () => ['admin', 'catalog', 'genres', 'lookup'],
};

function invalidateCatalogQueries(queryClient) {
  queryClient.invalidateQueries({ queryKey: ['admin', 'catalog'] });
  queryClient.invalidateQueries({ queryKey: ['catalog'] });
}

export function useAdminMovies(query, { enabled = true } = {}) {
  return useQuery({
    queryKey: adminCatalogMovieKeys.moviesList(query),
    queryFn: ({ signal }) => listAdminMovies(query, { signal }),
    enabled,
    staleTime: 15_000,
  });
}

export function useAdminGenres(query, { enabled = true } = {}) {
  return useQuery({
    queryKey: adminCatalogMovieKeys.genresList(query),
    queryFn: ({ signal }) => listAdminGenres(query, { signal }),
    enabled,
    staleTime: 15_000,
  });
}

export function useAdminGenreOptions({ enabled = true } = {}) {
  return useQuery({
    queryKey: adminCatalogMovieKeys.genresLookup(),
    queryFn: ({ signal }) => listAllAdminGenres({ signal }),
    enabled,
    staleTime: 30_000,
  });
}

export function useCreateMovieMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (values) => createAdminMovie(values),
    onSuccess: (movie) => {
      if (movie?.id) {
        queryClient.setQueryData(adminCatalogMovieKeys.movieDetail(movie.id), movie);
      }
      invalidateCatalogQueries(queryClient);
    },
  });
}

export function useUpdateMovieMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ movieId, values }) => updateAdminMovie(movieId, values),
    onSuccess: (movie, { movieId }) => {
      if (movie) {
        queryClient.setQueryData(adminCatalogMovieKeys.movieDetail(movieId), movie);
      }
      invalidateCatalogQueries(queryClient);
    },
  });
}

export function useDeleteMovieMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (movieId) => deleteAdminMovie(movieId),
    onSuccess: (_, movieId) => {
      queryClient.removeQueries({ queryKey: adminCatalogMovieKeys.movieDetail(movieId) });
      invalidateCatalogQueries(queryClient);
    },
  });
}

export function useCreateGenreMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (values) => createAdminGenre(values),
    onSuccess: () => {
      invalidateCatalogQueries(queryClient);
    },
  });
}

export function useUpdateGenreMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ genreId, values }) => updateAdminGenre(genreId, values),
    onSuccess: () => {
      invalidateCatalogQueries(queryClient);
    },
  });
}

export function useDeleteGenreMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (genreId) => deleteAdminGenre(genreId),
    onSuccess: () => {
      invalidateCatalogQueries(queryClient);
    },
  });
}
