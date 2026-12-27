import { QueryClientProvider } from '@tanstack/react-query';
import { act, renderHook, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/lib/query-client';
import { clearAccessToken, setAccessToken } from '@/lib/auth';
import {
  useCreateCinemaMutation,
  useCreateRoomMutation,
  useDeleteCinemaMutation,
  useDeleteRoomMutation,
  useUpdateCinemaMutation,
  useUpdateRoomMutation,
} from '@/features/admin/cinemas/cinema-admin-queries.js';
import {
  adminPricingKeys,
  useAdminCinemaLookup,
} from '@/features/admin/pricing/pricing-admin-queries.js';
import {
  adminShowtimeKeys,
  useAllAdminCinemas,
  useCinemaRoomsLookup,
  useRoomsForCinemas,
} from '@/features/admin/showtimes/showtime-admin-queries.js';

const CINEMA_A = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Lumia Quận 1',
  address: '123 Lê Lợi',
  city: 'TP. Hồ Chí Minh',
};

const CINEMA_B = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Lumia Hoàn Kiếm',
  address: '45 Tràng Tiền',
  city: 'Hà Nội',
};

const ROOM_A1 = {
  id: 'aaaa1111-1111-4111-8111-111111111111',
  cinemaId: CINEMA_A.id,
  name: 'Phòng 1',
  status: 'active',
};

const ROOM_B1 = {
  id: 'bbbb1111-1111-4111-8111-111111111111',
  cinemaId: CINEMA_B.id,
  name: 'Phòng B1',
  status: 'active',
};

const UNRELATED_KEYS = [
  adminShowtimeKeys.moviesLookup(),
  adminShowtimeKeys.showtimesList({ page: 1, pageSize: 20, sort: 'startsAt:asc' }),
  adminPricingKeys.priceRuleList({ page: 1, pageSize: 20 }),
  adminPricingKeys.comboList({ page: 1, pageSize: 20 }),
  ['admin', 'catalog', 'genres', 'lookup'],
  ['unrelated', 'settings'],
];

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function seedFreshUnrelatedEntries(queryClient) {
  for (const key of UNRELATED_KEYS) {
    queryClient.setQueryData(key, { seeded: true });
    const query = queryClient.getQueryCache().find({ queryKey: key, exact: true });
    query?.setState({ isInvalidated: false });
  }
}

function expectUnrelatedEntriesFresh(queryClient) {
  for (const key of UNRELATED_KEYS) {
    const state = queryClient.getQueryState(key);
    expect(state?.isInvalidated).toBe(false);
    expect(state?.data).toEqual({ seeded: true });
  }
}

function createWrapper(queryClient) {
  return function Wrapper({ children }) {
    return <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>;
  };
}

beforeEach(() => {
  setAccessToken('test-only-admin-token');
});

afterEach(() => {
  clearAccessToken();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Vô hiệu hóa cache tra cứu 6.4 khi thêm/sửa/xóa cụm rạp và phòng chiếu', () => {
  it('create/update/delete cụm rạp làm mới đúng cache tra cứu cụm rạp (suất chiếu + bảng giá) và phòng bị xóa, không chạm khóa không liên quan', async () => {
    const queryClient = createQueryClient();
    const wrapper = createWrapper(queryClient);

    let cinemas = [CINEMA_A, CINEMA_B];
    const roomsByCinema = {
      [CINEMA_A.id]: [ROOM_A1],
      [CINEMA_B.id]: [ROOM_B1],
    };
    const getCounts = { cinemas: 0, roomsA: 0, roomsB: 0 };

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        const parsed = new URL(url, 'http://localhost');

        if (parsed.pathname === '/api/v1/cinemas' && method === 'GET') {
          getCounts.cinemas += 1;
          return jsonResponse({
            data: [...cinemas],
            meta: { page: 1, pageSize: 100, total: cinemas.length, totalPages: 1 },
          });
        }
        if (parsed.pathname === `/api/v1/cinemas/${CINEMA_A.id}/rooms` && method === 'GET') {
          getCounts.roomsA += 1;
          return jsonResponse({
            data: [...(roomsByCinema[CINEMA_A.id] ?? [])],
            meta: {
              page: 1,
              pageSize: 100,
              total: (roomsByCinema[CINEMA_A.id] ?? []).length,
              totalPages: 1,
            },
          });
        }
        if (parsed.pathname === `/api/v1/cinemas/${CINEMA_B.id}/rooms` && method === 'GET') {
          getCounts.roomsB += 1;
          return jsonResponse({
            data: [...(roomsByCinema[CINEMA_B.id] ?? [])],
            meta: {
              page: 1,
              pageSize: 100,
              total: (roomsByCinema[CINEMA_B.id] ?? []).length,
              totalPages: 1,
            },
          });
        }
        if (parsed.pathname === '/api/v1/cinemas' && method === 'POST') {
          const body = JSON.parse(init.body);
          const created = { id: '33333333-3333-4333-8333-333333333333', ...body };
          cinemas = [...cinemas, created];
          return jsonResponse({ data: created }, 201);
        }
        if (parsed.pathname === `/api/v1/cinemas/${CINEMA_A.id}` && method === 'PATCH') {
          const body = JSON.parse(init.body);
          cinemas = cinemas.map((c) => (c.id === CINEMA_A.id ? { ...c, ...body } : c));
          return jsonResponse({ data: cinemas.find((c) => c.id === CINEMA_A.id) });
        }
        if (parsed.pathname === `/api/v1/cinemas/${CINEMA_A.id}` && method === 'DELETE') {
          cinemas = cinemas.filter((c) => c.id !== CINEMA_A.id);
          roomsByCinema[CINEMA_A.id] = [];
          return new Response(null, { status: 204 });
        }
        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    seedFreshUnrelatedEntries(queryClient);

    const { result } = renderHook(
      () => ({
        showtimeCinemas: useAllAdminCinemas(),
        pricingCinemas: useAdminCinemaLookup(),
        singleRoomsA: useCinemaRoomsLookup(CINEMA_A.id),
        multiRooms: useRoomsForCinemas([CINEMA_A.id, CINEMA_B.id]),
        createCinema: useCreateCinemaMutation(),
        updateCinema: useUpdateCinemaMutation(),
        deleteCinema: useDeleteCinemaMutation(),
      }),
      { wrapper },
    );

    await waitFor(() => {
      expect(result.current.showtimeCinemas.isSuccess).toBe(true);
      expect(result.current.pricingCinemas.isSuccess).toBe(true);
      expect(result.current.singleRoomsA.isSuccess).toBe(true);
      expect(result.current.multiRooms.roomById.has(ROOM_A1.id)).toBe(true);
      expect(result.current.multiRooms.roomById.has(ROOM_B1.id)).toBe(true);
    });

    // Confirm cached entries are fresh (staleTime = 60s) before mutations.
    expect(queryClient.getQueryState(adminShowtimeKeys.cinemasLookup())?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(adminPricingKeys.cinemaLookup())?.isInvalidated).toBe(false);
    expect(
      queryClient.getQueryState(adminShowtimeKeys.cinemaRoomsLookup(CINEMA_A.id))?.isInvalidated,
    ).toBe(false);
    expect(
      queryClient.getQueryState(adminShowtimeKeys.cinemaRoomsLookup(CINEMA_B.id))?.isInvalidated,
    ).toBe(false);

    const initialRoomsAFetches = getCounts.roomsA;
    const initialRoomsBFetches = getCounts.roomsB;

    // 1. Create cinema -> refetches showtimes & pricing cinema lookups; leaves rooms & unrelated fresh.
    await act(async () => {
      await result.current.createCinema.mutateAsync({
        name: 'Lumia Đà Nẵng',
        address: '99 Bạch Đằng',
        city: 'Đà Nẵng',
      });
    });

    await waitFor(() => {
      expect(result.current.showtimeCinemas.data?.map((c) => c.name)).toContain('Lumia Đà Nẵng');
      expect(result.current.pricingCinemas.data?.map((c) => c.name)).toContain('Lumia Đà Nẵng');
    });
    expect(getCounts.roomsA).toBe(initialRoomsAFetches);
    expect(getCounts.roomsB).toBe(initialRoomsBFetches);
    expect(
      queryClient.getQueryState(adminShowtimeKeys.cinemaRoomsLookup(CINEMA_A.id))?.isInvalidated,
    ).toBe(false);
    expect(
      queryClient.getQueryState(adminShowtimeKeys.cinemaRoomsLookup(CINEMA_B.id))?.isInvalidated,
    ).toBe(false);
    expectUnrelatedEntriesFresh(queryClient);

    // 2. Update cinema A -> refetches showtimes & pricing cinema lookups; leaves rooms & unrelated fresh.
    await act(async () => {
      await result.current.updateCinema.mutateAsync({
        cinemaId: CINEMA_A.id,
        values: { name: 'Lumia Sài Gòn Center' },
      });
    });

    await waitFor(() => {
      expect(result.current.showtimeCinemas.data?.map((c) => c.name)).toContain(
        'Lumia Sài Gòn Center',
      );
      expect(result.current.pricingCinemas.data?.map((c) => c.name)).toContain(
        'Lumia Sài Gòn Center',
      );
    });
    expect(getCounts.roomsA).toBe(initialRoomsAFetches);
    expect(getCounts.roomsB).toBe(initialRoomsBFetches);
    expectUnrelatedEntriesFresh(queryClient);

    // 3. Delete cinema A -> refetches both cinema lookups AND cinema A room lookup (single + multi),
    // while leaving cinema B room lookup & unrelated keys untouched.
    await act(async () => {
      await result.current.deleteCinema.mutateAsync(CINEMA_A.id.toUpperCase());
    });

    await waitFor(() => {
      expect(result.current.showtimeCinemas.data?.some((c) => c.id === CINEMA_A.id)).toBe(false);
      expect(result.current.pricingCinemas.data?.some((c) => c.id === CINEMA_A.id)).toBe(false);
      expect(result.current.singleRoomsA.data).toEqual([]);
      expect(result.current.multiRooms.roomById.has(ROOM_A1.id)).toBe(false);
    });
    expect(getCounts.roomsA).toBe(initialRoomsAFetches + 1);
    expect(getCounts.roomsB).toBe(initialRoomsBFetches);
    expect(result.current.multiRooms.roomById.has(ROOM_B1.id)).toBe(true);
    expect(
      queryClient.getQueryState(adminShowtimeKeys.cinemaRoomsLookup(CINEMA_B.id))?.isInvalidated,
    ).toBe(false);
    expectUnrelatedEntriesFresh(queryClient);
  });

  it('create/update/delete phòng chiếu chỉ làm mới danh sách phòng tra cứu của cụm rạp bị ảnh hưởng (cả truy vấn đơn và nhiều rạp), không chạm rạp khác hay khóa không liên quan', async () => {
    const queryClient = createQueryClient();
    const wrapper = createWrapper(queryClient);

    const roomsByCinema = {
      [CINEMA_A.id]: [ROOM_A1],
      [CINEMA_B.id]: [ROOM_B1],
    };
    const getCounts = { cinemas: 0, roomsA: 0, roomsB: 0 };
    const createdRoomId = 'aaaa2222-2222-4222-8222-222222222222';

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        const parsed = new URL(url, 'http://localhost');

        if (parsed.pathname === '/api/v1/cinemas' && method === 'GET') {
          getCounts.cinemas += 1;
          return jsonResponse({
            data: [CINEMA_A, CINEMA_B],
            meta: { page: 1, pageSize: 100, total: 2, totalPages: 1 },
          });
        }
        if (parsed.pathname === `/api/v1/cinemas/${CINEMA_A.id}/rooms` && method === 'GET') {
          getCounts.roomsA += 1;
          return jsonResponse({
            data: [...roomsByCinema[CINEMA_A.id]],
            meta: {
              page: 1,
              pageSize: 100,
              total: roomsByCinema[CINEMA_A.id].length,
              totalPages: 1,
            },
          });
        }
        if (parsed.pathname === `/api/v1/cinemas/${CINEMA_B.id}/rooms` && method === 'GET') {
          getCounts.roomsB += 1;
          return jsonResponse({
            data: [...roomsByCinema[CINEMA_B.id]],
            meta: {
              page: 1,
              pageSize: 100,
              total: roomsByCinema[CINEMA_B.id].length,
              totalPages: 1,
            },
          });
        }
        if (
          parsed.pathname.toLowerCase() === `/api/v1/cinemas/${CINEMA_A.id}/rooms` &&
          method === 'POST'
        ) {
          const body = JSON.parse(init.body);
          const created = {
            id: createdRoomId,
            cinemaId: CINEMA_A.id,
            name: body.name,
            status: 'active',
          };
          roomsByCinema[CINEMA_A.id] = [...roomsByCinema[CINEMA_A.id], created];
          return jsonResponse({ data: created }, 201);
        }
        if (parsed.pathname === `/api/v1/rooms/${createdRoomId}` && method === 'PATCH') {
          const body = JSON.parse(init.body);
          roomsByCinema[CINEMA_A.id] = roomsByCinema[CINEMA_A.id].map((room) =>
            room.id === createdRoomId ? { ...room, ...body } : room,
          );
          return jsonResponse({
            data: roomsByCinema[CINEMA_A.id].find((room) => room.id === createdRoomId),
          });
        }
        if (parsed.pathname === `/api/v1/rooms/${createdRoomId}` && method === 'DELETE') {
          roomsByCinema[CINEMA_A.id] = roomsByCinema[CINEMA_A.id].filter(
            (room) => room.id !== createdRoomId,
          );
          return new Response(null, { status: 204 });
        }
        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    seedFreshUnrelatedEntries(queryClient);

    const { result } = renderHook(
      () => ({
        showtimeCinemas: useAllAdminCinemas(),
        pricingCinemas: useAdminCinemaLookup(),
        singleRoomsA: useCinemaRoomsLookup(CINEMA_A.id),
        multiRooms: useRoomsForCinemas([CINEMA_A.id, CINEMA_B.id]),
        createRoomA: useCreateRoomMutation(CINEMA_A.id),
        updateRoomAUpper: useUpdateRoomMutation(CINEMA_A.id.toUpperCase()),
        deleteRoomA: useDeleteRoomMutation(CINEMA_A.id),
      }),
      { wrapper },
    );

    await waitFor(() => {
      expect(result.current.showtimeCinemas.isSuccess).toBe(true);
      expect(result.current.pricingCinemas.isSuccess).toBe(true);
      expect(result.current.singleRoomsA.isSuccess).toBe(true);
      expect(result.current.multiRooms.roomById.has(ROOM_A1.id)).toBe(true);
      expect(result.current.multiRooms.roomById.has(ROOM_B1.id)).toBe(true);
    });

    const initialCinemaFetches = getCounts.cinemas;
    const initialRoomsAFetches = getCounts.roomsA;
    const initialRoomsBFetches = getCounts.roomsB;

    // 1. Create room in cinema A -> both single + multi room queries for cinema A refetch.
    await act(async () => {
      await result.current.createRoomA.mutateAsync({ name: 'Phòng Dolby' });
    });

    await waitFor(() => {
      expect(result.current.singleRoomsA.data?.map((r) => r.name)).toContain('Phòng Dolby');
      expect(result.current.multiRooms.roomById.get(createdRoomId)?.name).toBe('Phòng Dolby');
    });
    expect(getCounts.roomsA).toBe(initialRoomsAFetches + 1);
    expect(getCounts.roomsB).toBe(initialRoomsBFetches);
    expect(getCounts.cinemas).toBe(initialCinemaFetches);
    expect(queryClient.getQueryState(adminShowtimeKeys.cinemasLookup())?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(adminPricingKeys.cinemaLookup())?.isInvalidated).toBe(false);
    expect(
      queryClient.getQueryState(adminShowtimeKeys.cinemaRoomsLookup(CINEMA_B.id))?.isInvalidated,
    ).toBe(false);
    expectUnrelatedEntriesFresh(queryClient);

    // 2. Update room in cinema A (with uppercase cinemaId) -> refreshes only cinema A rooms.
    await act(async () => {
      await result.current.updateRoomAUpper.mutateAsync({
        roomId: createdRoomId,
        values: { name: 'Phòng IMAX Laser', status: 'active' },
      });
    });

    await waitFor(() => {
      expect(result.current.singleRoomsA.data?.map((r) => r.name)).toContain('Phòng IMAX Laser');
      expect(result.current.multiRooms.roomById.get(createdRoomId)?.name).toBe('Phòng IMAX Laser');
    });
    expect(getCounts.roomsA).toBe(initialRoomsAFetches + 2);
    expect(getCounts.roomsB).toBe(initialRoomsBFetches);
    expect(getCounts.cinemas).toBe(initialCinemaFetches);
    expect(
      queryClient.getQueryState(adminShowtimeKeys.cinemaRoomsLookup(CINEMA_B.id))?.isInvalidated,
    ).toBe(false);
    expectUnrelatedEntriesFresh(queryClient);

    // 3. Delete room in cinema A -> refreshes only cinema A rooms.
    await act(async () => {
      await result.current.deleteRoomA.mutateAsync(createdRoomId);
    });

    await waitFor(() => {
      expect(result.current.singleRoomsA.data?.some((r) => r.id === createdRoomId)).toBe(false);
      expect(result.current.multiRooms.roomById.has(createdRoomId)).toBe(false);
    });
    expect(getCounts.roomsA).toBe(initialRoomsAFetches + 3);
    expect(getCounts.roomsB).toBe(initialRoomsBFetches);
    expect(getCounts.cinemas).toBe(initialCinemaFetches);
    expect(result.current.multiRooms.roomById.has(ROOM_B1.id)).toBe(true);
    expect(
      queryClient.getQueryState(adminShowtimeKeys.cinemaRoomsLookup(CINEMA_B.id))?.isInvalidated,
    ).toBe(false);
    expectUnrelatedEntriesFresh(queryClient);
  });

  it('cũng đánh dấu invalidated cho các mục cache tươi chưa mount (inactive) mà không chạm các khóa không liên quan', async () => {
    const queryClient = createQueryClient();
    const wrapper = createWrapper(queryClient);

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        const parsed = new URL(url, 'http://localhost');

        if (parsed.pathname === `/api/v1/cinemas/${CINEMA_A.id}/rooms` && method === 'POST') {
          return jsonResponse(
            {
              data: {
                id: 'aaaa3333-3333-4333-8333-333333333333',
                cinemaId: CINEMA_A.id,
                name: 'Phòng 3',
                status: 'active',
              },
            },
            201,
          );
        }
        if (parsed.pathname === `/api/v1/cinemas/${CINEMA_A.id}` && method === 'PATCH') {
          return jsonResponse({ data: { ...CINEMA_A, name: 'Lumia Q1 Đổi Tên' } });
        }
        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    // Pre-populate fresh inactive entries directly in the real QueryClient.
    queryClient.setQueryData(adminShowtimeKeys.cinemasLookup(), [CINEMA_A, CINEMA_B]);
    queryClient.setQueryData(adminPricingKeys.cinemaLookup(), [CINEMA_A, CINEMA_B]);
    queryClient.setQueryData(adminShowtimeKeys.cinemaRoomsLookup(CINEMA_A.id), [ROOM_A1]);
    queryClient.setQueryData(adminShowtimeKeys.cinemaRoomsLookup(CINEMA_B.id), [ROOM_B1]);
    seedFreshUnrelatedEntries(queryClient);

    const { result } = renderHook(
      () => ({
        createRoomA: useCreateRoomMutation(CINEMA_A.id),
        updateCinema: useUpdateCinemaMutation(),
      }),
      { wrapper },
    );

    // Room create marks only cinema A room lookup invalidated.
    await act(async () => {
      await result.current.createRoomA.mutateAsync({ name: 'Phòng 3' });
    });
    expect(
      queryClient.getQueryState(adminShowtimeKeys.cinemaRoomsLookup(CINEMA_A.id))?.isInvalidated,
    ).toBe(true);
    expect(
      queryClient.getQueryState(adminShowtimeKeys.cinemaRoomsLookup(CINEMA_B.id))?.isInvalidated,
    ).toBe(false);
    expect(queryClient.getQueryState(adminShowtimeKeys.cinemasLookup())?.isInvalidated).toBe(false);
    expect(queryClient.getQueryState(adminPricingKeys.cinemaLookup())?.isInvalidated).toBe(false);
    expectUnrelatedEntriesFresh(queryClient);

    // Cinema update marks showtimes & pricing cinema lookups invalidated, leaving cinema B rooms & unrelated fresh.
    await act(async () => {
      await result.current.updateCinema.mutateAsync({
        cinemaId: CINEMA_A.id,
        values: { name: 'Lumia Q1 Đổi Tên' },
      });
    });
    expect(queryClient.getQueryState(adminShowtimeKeys.cinemasLookup())?.isInvalidated).toBe(true);
    expect(queryClient.getQueryState(adminPricingKeys.cinemaLookup())?.isInvalidated).toBe(true);
    expect(
      queryClient.getQueryState(adminShowtimeKeys.cinemaRoomsLookup(CINEMA_B.id))?.isInvalidated,
    ).toBe(false);
    expectUnrelatedEntriesFresh(queryClient);
  });
});
