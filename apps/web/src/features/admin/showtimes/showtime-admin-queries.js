import { useMemo } from 'react';
import { useMutation, useQueries, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  changeAdminShowtimeStatus,
  createAdminShowtime,
  deleteAdminShowtime,
  isInvalidStateConflictError,
  listAdminShowtimes,
  listAllAdminCinemas,
  listAllAdminMovies,
  listAllCinemaRooms,
  updateAdminShowtime,
} from './showtime-admin-api.js';

export const adminShowtimeKeys = {
  all: ['admin', 'catalog'],
  showtimesRoot: () => ['admin', 'catalog', 'showtimes'],
  showtimesList: (query) => ['admin', 'catalog', 'showtimes', 'list', query],
  moviesLookup: () => ['admin', 'catalog', 'lookup', 'movies'],
  cinemasLookup: () => ['admin', 'catalog', 'lookup', 'cinemas'],
  cinemaRoomsLookupRoot: () => ['admin', 'catalog', 'lookup', 'rooms'],
  cinemaRoomsLookup: (cinemaId) => ['admin', 'catalog', 'lookup', 'rooms', cinemaId],
};

function invalidateShowtimeCaches(queryClient) {
  queryClient.invalidateQueries({ queryKey: ['catalog'] });
  queryClient.invalidateQueries({ queryKey: ['admin', 'catalog'] });
}

function refreshRoomLookupsOnInvalidState(queryClient, error) {
  if (isInvalidStateConflictError(error)) {
    void queryClient.invalidateQueries({
      queryKey: adminShowtimeKeys.cinemaRoomsLookupRoot(),
    });
  }
}

export function useAdminShowtimes(query, { enabled = true } = {}) {
  return useQuery({
    queryKey: adminShowtimeKeys.showtimesList(query),
    queryFn: ({ signal }) => listAdminShowtimes(query, { signal }),
    enabled,
    staleTime: 15_000,
  });
}

export function useAllAdminMovies({ enabled = true } = {}) {
  return useQuery({
    queryKey: adminShowtimeKeys.moviesLookup(),
    queryFn: ({ signal }) => listAllAdminMovies({ signal }),
    enabled,
    staleTime: 60_000,
  });
}

export function useAllAdminCinemas({ enabled = true } = {}) {
  return useQuery({
    queryKey: adminShowtimeKeys.cinemasLookup(),
    queryFn: ({ signal }) => listAllAdminCinemas({ signal }),
    enabled,
    staleTime: 60_000,
  });
}

export function useCinemaRoomsLookup(cinemaId, { enabled = true } = {}) {
  const normalized = typeof cinemaId === 'string' ? cinemaId.trim().toLowerCase() : '';
  return useQuery({
    queryKey: adminShowtimeKeys.cinemaRoomsLookup(normalized),
    queryFn: ({ signal }) => listAllCinemaRooms(normalized, { signal }),
    enabled: Boolean(normalized) && enabled,
    staleTime: 60_000,
  });
}

export function useRoomsForCinemas(cinemaIds, { enabled = true } = {}) {
  const uniqueIds = useMemo(() => {
    const seen = new Set();
    const list = [];
    for (const id of Array.isArray(cinemaIds) ? cinemaIds : []) {
      if (typeof id !== 'string') continue;
      const normalized = id.trim().toLowerCase();
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      list.push(normalized);
    }
    return list;
  }, [cinemaIds]);

  const queries = useQueries({
    queries: uniqueIds.map((cinemaId) => ({
      queryKey: adminShowtimeKeys.cinemaRoomsLookup(cinemaId),
      queryFn: ({ signal }) => listAllCinemaRooms(cinemaId, { signal }),
      enabled,
      staleTime: 60_000,
    })),
  });

  return useMemo(() => {
    const roomById = new Map();
    for (const query of queries) {
      for (const room of Array.isArray(query.data) ? query.data : []) {
        if (room?.id) {
          roomById.set(room.id.toLowerCase(), room);
        }
      }
    }
    const isFetching = queries.some((query) => query.isPending || query.isFetching);
    return { roomById, isFetching };
  }, [queries]);
}

export function useCreateShowtimeMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: (values) => createAdminShowtime(values),
    onSuccess: () => invalidateShowtimeCaches(queryClient),
    onError: (error) => refreshRoomLookupsOnInvalidState(queryClient, error),
  });
}

export function useUpdateShowtimeMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: ({ showtimeId, values }) => updateAdminShowtime(showtimeId, values),
    onSuccess: () => invalidateShowtimeCaches(queryClient),
    onError: (error) => refreshRoomLookupsOnInvalidState(queryClient, error),
  });
}

export function useChangeShowtimeStatusMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: ({ showtimeId, status }) => changeAdminShowtimeStatus(showtimeId, status),
    onSuccess: () => invalidateShowtimeCaches(queryClient),
    onError: (error, variables) => {
      if (variables?.status === 'on_sale') {
        refreshRoomLookupsOnInvalidState(queryClient, error);
      }
    },
  });
}

export function useDeleteShowtimeMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    retry: false,
    mutationFn: (showtimeId) => deleteAdminShowtime(showtimeId),
    onSuccess: () => invalidateShowtimeCaches(queryClient),
  });
}
