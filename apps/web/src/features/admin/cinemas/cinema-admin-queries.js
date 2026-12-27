import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { adminPricingKeys } from '../pricing/pricing-admin-queries.js';
import { adminShowtimeKeys } from '../showtimes/showtime-admin-queries.js';
import {
  createAdminCinema,
  createAdminRoom,
  deleteAdminCinema,
  deleteAdminRoom,
  getAdminCinema,
  getAdminRoom,
  listAdminCinemas,
  listAdminRooms,
  replaceAdminRoomSeats,
  updateAdminCinema,
  updateAdminRoom,
} from './cinema-admin-api.js';

export const adminCinemaKeys = {
  all: ['admin', 'cinemas'],
  lists: () => ['admin', 'cinemas', 'list'],
  list: (query) => ['admin', 'cinemas', 'list', query],
  detail: (cinemaId) => ['admin', 'cinemas', 'detail', cinemaId],
  roomsRoot: (cinemaId) => ['admin', 'cinemas', cinemaId, 'rooms'],
  rooms: (cinemaId, query) => ['admin', 'cinemas', cinemaId, 'rooms', query],
  roomDetail: (roomId) => ['admin', 'rooms', 'detail', roomId],
  roomDetailSession: (roomId, sessionId) => ['admin', 'rooms', 'detail', roomId, sessionId],
};

function normalizeLookupCinemaId(cinemaId) {
  return typeof cinemaId === 'string' ? cinemaId.trim().toLowerCase() : '';
}

function invalidateCinemaLookupQueries(queryClient) {
  queryClient.invalidateQueries({ queryKey: adminShowtimeKeys.cinemasLookup() });
  queryClient.invalidateQueries({ queryKey: adminPricingKeys.cinemaLookup() });
}

function invalidateCinemaRoomsLookupQuery(queryClient, cinemaId) {
  const normalized = normalizeLookupCinemaId(cinemaId);
  if (!normalized) return;
  queryClient.invalidateQueries({ queryKey: adminShowtimeKeys.cinemaRoomsLookup(normalized) });
}

function serializeSeatForComparison(seat) {
  const row = typeof seat?.row === 'string' ? seat.row.trim().toUpperCase() : '';
  const number = Number.isFinite(Number(seat?.number)) ? Number(seat.number) : '';
  const type = typeof seat?.type === 'string' ? seat.type.trim() : '';
  const colSpan =
    Number.isInteger(seat?.colSpan) && seat.colSpan > 0 ? seat.colSpan : type === 'couple' ? 2 : 1;
  return `${row}\0${number}\0${type}\0${colSpan}`;
}

export function areSeatLayoutsEqual(seatsA, seatsB) {
  const listA = Array.isArray(seatsA) ? seatsA : [];
  const listB = Array.isArray(seatsB) ? seatsB : [];
  if (listA.length !== listB.length) return false;
  const serializedA = listA.map(serializeSeatForComparison).sort();
  const serializedB = listB.map(serializeSeatForComparison).sort();
  for (let index = 0; index < serializedA.length; index += 1) {
    if (serializedA[index] !== serializedB[index]) {
      return false;
    }
  }
  return true;
}

export function useAdminCinemas(query) {
  return useQuery({
    queryKey: adminCinemaKeys.list(query),
    queryFn: ({ signal }) => listAdminCinemas(query, { signal }),
    staleTime: 15_000,
  });
}

export function useAdminCinema(cinemaId) {
  return useQuery({
    queryKey: adminCinemaKeys.detail(cinemaId),
    queryFn: ({ signal }) => getAdminCinema(cinemaId, { signal }),
    enabled: Boolean(cinemaId),
    staleTime: 30_000,
  });
}

export function useAdminRooms(cinemaId, query) {
  return useQuery({
    queryKey: adminCinemaKeys.rooms(cinemaId, query),
    queryFn: ({ signal }) => listAdminRooms(cinemaId, query, { signal }),
    enabled: Boolean(cinemaId),
    staleTime: 15_000,
  });
}

export function useAdminRoom(roomId, sessionId) {
  const queryKey =
    sessionId !== undefined && sessionId !== null
      ? adminCinemaKeys.roomDetailSession(roomId, sessionId)
      : adminCinemaKeys.roomDetail(roomId);

  return useQuery({
    queryKey,
    queryFn: ({ signal }) => getAdminRoom(roomId, { signal }),
    enabled: Boolean(roomId),
    staleTime: 0,
    gcTime: 0,
    refetchOnMount: 'always',
  });
}

export function useCreateCinemaMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (values) => createAdminCinema(values),
    onSuccess: (cinema) => {
      if (cinema?.id) {
        queryClient.setQueryData(adminCinemaKeys.detail(cinema.id), cinema);
      }
      queryClient.invalidateQueries({ queryKey: adminCinemaKeys.lists() });
      queryClient.invalidateQueries({ queryKey: ['catalog', 'cinemas'] });
      invalidateCinemaLookupQueries(queryClient);
    },
  });
}

export function useUpdateCinemaMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ cinemaId, values }) => updateAdminCinema(cinemaId, values),
    onSuccess: (cinema, { cinemaId }) => {
      queryClient.setQueryData(adminCinemaKeys.detail(cinemaId), cinema);
      queryClient.invalidateQueries({ queryKey: adminCinemaKeys.lists() });
      queryClient.invalidateQueries({ queryKey: ['catalog', 'cinemas'] });
      invalidateCinemaLookupQueries(queryClient);
    },
  });
}

export function useDeleteCinemaMutation() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (cinemaId) => deleteAdminCinema(cinemaId),
    onSuccess: (_, cinemaId) => {
      queryClient.removeQueries({ queryKey: adminCinemaKeys.detail(cinemaId) });
      queryClient.removeQueries({ queryKey: adminCinemaKeys.roomsRoot(cinemaId) });
      queryClient.invalidateQueries({ queryKey: adminCinemaKeys.lists() });
      queryClient.invalidateQueries({ queryKey: ['catalog', 'cinemas'] });
      invalidateCinemaLookupQueries(queryClient);
      invalidateCinemaRoomsLookupQuery(queryClient, cinemaId);
    },
  });
}

export function useCreateRoomMutation(cinemaId) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (values) => createAdminRoom(cinemaId, values),
    onSuccess: (room) => {
      queryClient.invalidateQueries({ queryKey: adminCinemaKeys.roomsRoot(cinemaId) });
      invalidateCinemaRoomsLookupQuery(queryClient, cinemaId ?? room?.cinemaId);
    },
  });
}

export function useUpdateRoomMutation(cinemaId) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ roomId, values }) => updateAdminRoom(roomId, values),
    onSuccess: (room, { roomId }) => {
      queryClient.invalidateQueries({ queryKey: adminCinemaKeys.roomsRoot(cinemaId) });
      queryClient.invalidateQueries({ queryKey: adminCinemaKeys.roomDetail(roomId) });
      invalidateCinemaRoomsLookupQuery(queryClient, cinemaId ?? room?.cinemaId);
      return room;
    },
  });
}

export function useDeleteRoomMutation(cinemaId) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: (roomId) => deleteAdminRoom(roomId),
    onSuccess: (_, roomId) => {
      queryClient.removeQueries({ queryKey: adminCinemaKeys.roomDetail(roomId) });
      queryClient.invalidateQueries({ queryKey: adminCinemaKeys.roomsRoot(cinemaId) });
      invalidateCinemaRoomsLookupQuery(queryClient, cinemaId);
    },
  });
}

export function useReplaceRoomSeatsMutation(cinemaId) {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({ roomId, seats }) => replaceAdminRoomSeats(roomId, seats),
    onSuccess: (_, { roomId }) => {
      queryClient.removeQueries({
        queryKey: adminCinemaKeys.roomDetail(roomId),
        type: 'inactive',
      });
      queryClient.invalidateQueries({ queryKey: adminCinemaKeys.roomsRoot(cinemaId) });
    },
  });
}
