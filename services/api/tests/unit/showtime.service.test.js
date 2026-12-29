import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createShowtimeService,
  getShowtimeForSale,
} from '../../src/modules/catalog/showtime.service.js';
import { TestAppError } from '../helpers/test-app-error.js';

const NOW = new Date('2026-12-20T10:00:00Z');
const CINEMA = '11111111-1111-4111-8111-111111111111';
const OTHER_CINEMA = '22222222-2222-4222-8222-222222222222';
const ROOM = '33333333-3333-4333-8333-333333333333';
const ROOM_2 = '44444444-4444-4444-8444-444444444444';
const MOVIE = '55555555-5555-4555-8555-555555555555';
const SHOW = '66666666-6666-4666-8666-666666666666';
const PRICES = { standard: 75000, vip: 100000, couple: 190000 };

const admin = { id: 'u-admin', role: 'admin', cinemaId: null, cinemaScope: null };
const manager = { id: 'u-mgr', role: 'manager', cinemaId: CINEMA, cinemaScope: CINEMA };
const staff = { id: 'u-staff', role: 'staff', cinemaId: CINEMA, cinemaScope: CINEMA };
const customer = { id: 'u-cus', role: 'customer', cinemaId: null, cinemaScope: null };

function show(overrides = {}) {
  return {
    id: SHOW,
    movieId: MOVIE,
    roomId: ROOM,
    cinemaId: CINEMA,
    startsAt: new Date('2026-12-21T10:00:00Z'),
    endsAt: new Date('2026-12-21T12:00:00Z'),
    format: '2D',
    languageMode: 'subtitled',
    status: 'draft',
    movieTitle: 'Phim A',
    cinemaName: 'Cinema A',
    roomName: 'Phòng 1',
    ...overrides,
  };
}

const rejects = (promise, code, status) => expect(promise).rejects.toMatchObject({ code, status });

let repo;
let getPrices;
let service;

beforeEach(() => {
  getPrices = vi.fn().mockResolvedValue(PRICES);
  repo = {
    list: vi.fn(),
    findDetail: vi.fn().mockResolvedValue(show()),
    findShowtime: vi.fn().mockResolvedValue(show()),
    lockShowtime: vi.fn().mockResolvedValue(show()),
    lockRoom: vi.fn().mockResolvedValue({ id: ROOM, cinemaId: CINEMA, status: 'active' }),
    lockMovie: vi.fn().mockResolvedValue({ id: MOVIE, durationMinutes: 120 }),
    hasOverlap: vi.fn().mockResolvedValue(false),
    hasActiveTickets: vi.fn().mockResolvedValue(false),
    findPriceRules: vi.fn(),
    create: vi.fn().mockResolvedValue(SHOW),
    update: vi.fn(),
    remove: vi.fn().mockResolvedValue(1),
  };
  repo.transaction = vi.fn((operation) => operation(repo));
  service = createShowtimeService(repo, TestAppError, { now: () => NOW, getPrices });
});

describe('showtime list', () => {
  it('forces on_sale for guests and customers and ignores a requested status', async () => {
    repo.list.mockResolvedValue({ rows: [show({ status: 'on_sale' })], total: 41 });
    const result = await service.list({ page: 2, pageSize: 20, status: 'draft' }, customer);

    expect(repo.list).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'on_sale', scope: null, sort: 'startsAt:asc', now: NOW }),
    );
    expect(result.meta).toEqual({ page: 2, pageSize: 20, total: 41, totalPages: 3 });
    expect(result.data[0]).not.toHaveProperty('blockedUntil');
    expect(result.data[0].startsAt).toBe('2026-12-21T10:00:00.000Z');
  });

  it('applies the cinema scope and optional status for managers, none for admins', async () => {
    repo.list.mockResolvedValue({ rows: [], total: 0 });
    await service.list({ page: 1, pageSize: 20, status: 'draft', sort: 'startsAt:desc' }, manager);
    expect(repo.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: 'draft', scope: CINEMA, sort: 'startsAt:desc' }),
    );
    await service.list({ page: 1, pageSize: 20 }, admin);
    expect(repo.list).toHaveBeenLastCalledWith(
      expect.objectContaining({ status: undefined, scope: null }),
    );
  });

  it('keeps staff on public shows within their own cinema', async () => {
    repo.list.mockResolvedValue({ rows: [], total: 0 });
    await service.list({ page: 1, pageSize: 20, status: 'draft' }, staff);
    expect(repo.list).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'on_sale', scope: CINEMA }),
    );
  });

  it('reports the effective status of elapsed shows', async () => {
    repo.list.mockResolvedValue({
      rows: [show({ status: 'on_sale', startsAt: new Date('2026-12-20T09:00:00Z') })],
      total: 1,
    });
    const { data } = await service.list({ page: 1, pageSize: 20 }, admin);
    expect(data[0].status).toBe('started');
  });

  it('fails closed for missing or mismatched scope and unknown roles', async () => {
    const query = { page: 1, pageSize: 20 };
    await rejects(service.list(query, { ...manager, cinemaScope: null }), 'FORBIDDEN', 403);
    await rejects(service.list(query, { ...staff, cinemaScope: OTHER_CINEMA }), 'FORBIDDEN', 403);
    await rejects(service.list(query, { role: 'hacker' }), 'FORBIDDEN', 403);
    expect(repo.list).not.toHaveBeenCalled();
  });

  it('forwards showtime filter parameters while preserving role status and scope rules', async () => {
    repo.list.mockResolvedValue({ rows: [], total: 0 });
    const filters = {
      page: 1,
      pageSize: 20,
      movieId: MOVIE,
      cinemaId: CINEMA,
      date: '2026-12-21',
      format: 'IMAX',
      timeFrom: '18:00',
      timeTo: '23:59',
    };

    await service.list({ ...filters, status: 'draft' }, null);
    expect(repo.list).toHaveBeenLastCalledWith(
      expect.objectContaining({
        movieId: MOVIE,
        cinemaId: CINEMA,
        date: '2026-12-21',
        format: 'IMAX',
        timeFrom: '18:00',
        timeTo: '23:59',
        status: 'on_sale',
        scope: null,
      }),
    );

    await service.list({ ...filters, status: 'draft' }, admin);
    expect(repo.list).toHaveBeenLastCalledWith(
      expect.objectContaining({
        movieId: MOVIE,
        cinemaId: CINEMA,
        date: '2026-12-21',
        format: 'IMAX',
        timeFrom: '18:00',
        timeTo: '23:59',
        status: 'draft',
        scope: null,
      }),
    );
  });

  it('intersects explicit cinemaId with manager and staff cinema scope without leaking other cinemas', async () => {
    repo.list.mockResolvedValue({ rows: [], total: 0 });

    for (const actor of [manager, staff]) {
      repo.list.mockClear();
      const result = await service.list({ page: 1, pageSize: 20, cinemaId: OTHER_CINEMA }, actor);
      expect(result).toEqual({
        data: [],
        meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
      });
      if (repo.list.mock.calls.length > 0) {
        expect(repo.list).toHaveBeenCalledWith(
          expect.objectContaining({
            scope: CINEMA,
            cinemaId: OTHER_CINEMA,
            status: actor.role === 'staff' ? 'on_sale' : undefined,
          }),
        );
      }
    }
  });
});

describe('showtime get', () => {
  it('hides drafts from guests before any price lookup', async () => {
    await rejects(service.get(SHOW, null), 'NOT_FOUND', 404);
    expect(getPrices).not.toHaveBeenCalled();
  });

  it('returns detail with minPrice for a public on_sale show', async () => {
    repo.findDetail.mockResolvedValue(show({ status: 'on_sale' }));
    const result = await service.get(SHOW, null);
    expect(result).toMatchObject({
      status: 'on_sale',
      movie: { id: MOVIE, title: 'Phim A' },
      cinema: { id: CINEMA, name: 'Cinema A' },
      room: { id: ROOM, name: 'Phòng 1' },
      minPrice: 75000,
    });
    expect(repo.findDetail).toHaveBeenCalledWith(SHOW, null);
  });

  it('uses only the seat types in the room for minPrice', async () => {
    repo.findDetail.mockResolvedValue(show({ status: 'on_sale', seatTypes: ['vip'] }));
    expect((await service.get(SHOW, null)).minPrice).toBe(100000);
    repo.findDetail.mockResolvedValue(show({ status: 'on_sale', seatTypes: [] }));
    expect((await service.get(SHOW, null)).minPrice).toBe(75000);
    expect(await service.get(SHOW, null)).not.toHaveProperty('seatTypes');
  });

  it('scopes manager reads and answers 404 outside the cinema', async () => {
    repo.findDetail.mockResolvedValue(undefined);
    await rejects(service.get(SHOW, manager), 'NOT_FOUND', 404);
    expect(repo.findDetail).toHaveBeenCalledWith(SHOW, CINEMA);
  });

  it('propagates missing prices for on_sale but returns null for a draft', async () => {
    getPrices.mockRejectedValue(new TestAppError('INVALID_STATE', 409, 'Thiếu giá'));
    expect((await service.get(SHOW, admin)).minPrice).toBeNull();
    repo.findDetail.mockResolvedValue(show({ status: 'on_sale' }));
    await rejects(service.get(SHOW, admin), 'INVALID_STATE', 409);
  });

  it('rethrows unexpected price errors', async () => {
    getPrices.mockRejectedValue(new Error('db down'));
    await expect(service.get(SHOW, admin)).rejects.toThrow('db down');
  });
});

describe('showtime create', () => {
  const body = {
    movieId: MOVIE,
    roomId: ROOM,
    startsAt: '2026-12-21T10:00:00Z',
    format: '2D',
    languageMode: 'subtitled',
  };

  it('locks the room before the movie and stores a draft with derived times', async () => {
    await service.create(body, manager);
    expect(repo.lockRoom).toHaveBeenCalledWith(ROOM, CINEMA);
    expect(repo.lockRoom.mock.invocationCallOrder[0]).toBeLessThan(
      repo.lockMovie.mock.invocationCallOrder[0],
    );
    expect(repo.create).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'draft',
        createdBy: 'u-mgr',
        endsAt: new Date('2026-12-21T12:00:00Z'),
        blockedUntil: new Date('2026-12-21T12:15:00Z'),
      }),
    );
  });

  it('answers 404 for a missing or out-of-scope room without touching the movie', async () => {
    repo.lockRoom.mockResolvedValue(undefined);
    await rejects(service.create(body, manager), 'NOT_FOUND', 404);
    await rejects(service.create(body, admin), 'NOT_FOUND', 404);
    expect(repo.lockMovie).not.toHaveBeenCalled();
  });

  it('rejects creating a showtime in an inactive room without touching the movie', async () => {
    repo.lockRoom.mockResolvedValueOnce({ id: ROOM, cinemaId: CINEMA, status: 'inactive' });
    await rejects(service.create(body, manager), 'INVALID_STATE', 409);
    expect(repo.lockMovie).not.toHaveBeenCalled();
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('answers 422 for a missing movie and for an unusable duration', async () => {
    repo.lockMovie.mockResolvedValueOnce(undefined);
    await rejects(service.create(body, admin), 'VALIDATION_ERROR', 422);
    repo.lockMovie.mockResolvedValueOnce({ id: MOVIE, durationMinutes: null });
    await rejects(service.create(body, admin), 'VALIDATION_ERROR', 422);
  });

  it('rejects overlapping shows including cleanup time', async () => {
    repo.hasOverlap.mockResolvedValue(true);
    await rejects(service.create(body, admin), 'SHOWTIME_OVERLAP', 409);
    expect(repo.hasOverlap).toHaveBeenCalledWith(
      expect.objectContaining({ blockedUntil: new Date('2026-12-21T12:15:00Z') }),
    );
    expect(repo.create).not.toHaveBeenCalled();
  });

  it('maps only the room-overlap exclusion constraint', async () => {
    repo.create.mockRejectedValueOnce(
      Object.assign(new Error('x'), { code: '23P01', constraint: 'showtimes_no_room_overlap' }),
    );
    await rejects(service.create(body, admin), 'SHOWTIME_OVERLAP', 409);

    const other = Object.assign(new Error('other'), { code: '23P01', constraint: 'another' });
    repo.create.mockRejectedValueOnce(other);
    await expect(service.create(body, admin)).rejects.toBe(other);
  });

  it('requires a manager/admin with an id', async () => {
    await rejects(service.create(body, staff), 'FORBIDDEN', 403);
    await rejects(service.create(body, customer), 'FORBIDDEN', 403);
    await rejects(service.create(body, null), 'FORBIDDEN', 403);
    await rejects(service.create(body, { ...admin, id: undefined }), 'FORBIDDEN', 403);
    expect(repo.transaction).not.toHaveBeenCalled();
  });
});

describe('showtime update', () => {
  it('locks the target room before the showtime and recomputes times', async () => {
    repo.lockMovie.mockResolvedValue({ id: MOVIE, durationMinutes: 90 });
    await service.update(SHOW, { roomId: ROOM_2, startsAt: '2026-12-22T08:00:00Z' }, manager);

    expect(repo.lockRoom).toHaveBeenCalledWith(ROOM_2, CINEMA);
    expect(repo.lockRoom.mock.invocationCallOrder[0]).toBeLessThan(
      repo.lockShowtime.mock.invocationCallOrder[0],
    );
    expect(repo.hasOverlap).toHaveBeenCalledWith(expect.objectContaining({ excludeId: SHOW }));
    expect(repo.update).toHaveBeenCalledWith(
      SHOW,
      expect.objectContaining({
        roomId: ROOM_2,
        endsAt: new Date('2026-12-22T09:30:00Z'),
        blockedUntil: new Date('2026-12-22T09:45:00Z'),
      }),
    );
  });

  it('answers 404 when the new room is in another cinema', async () => {
    repo.lockRoom.mockResolvedValue(undefined);
    await rejects(service.update(SHOW, { roomId: ROOM_2 }, manager), 'NOT_FOUND', 404);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('answers 404 for an unknown or out-of-scope showtime', async () => {
    repo.findShowtime.mockResolvedValue(undefined);
    await rejects(service.update(SHOW, { format: '3D' }, manager), 'NOT_FOUND', 404);
  });

  it('rejects non-draft shows, including elapsed on_sale ones', async () => {
    repo.lockShowtime.mockResolvedValue(show({ status: 'on_sale' }));
    await rejects(service.update(SHOW, { format: '3D' }, admin), 'INVALID_STATE', 409);
  });

  it('rejects a concurrent room change detected after locking', async () => {
    repo.lockShowtime.mockResolvedValue(show({ roomId: ROOM_2 }));
    await rejects(service.update(SHOW, { format: '3D' }, admin), 'INVALID_STATE', 409);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('rejects updating a draft when the target room is inactive, including the same room', async () => {
    repo.lockRoom.mockResolvedValue({ id: ROOM, cinemaId: CINEMA, status: 'inactive' });
    await rejects(service.update(SHOW, { format: '3D' }, manager), 'INVALID_STATE', 409);
    await rejects(service.update(SHOW, { roomId: ROOM }, manager), 'INVALID_STATE', 409);

    repo.lockRoom.mockResolvedValueOnce({ id: ROOM_2, cinemaId: CINEMA, status: 'inactive' });
    await rejects(service.update(SHOW, { roomId: ROOM_2 }, manager), 'INVALID_STATE', 409);

    expect(repo.lockMovie).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('allows moving a draft from an inactive room to an active room', async () => {
    repo.lockRoom.mockResolvedValueOnce({ id: ROOM_2, cinemaId: CINEMA, status: 'active' });
    await service.update(SHOW, { roomId: ROOM_2 }, manager);

    expect(repo.lockRoom).toHaveBeenCalledWith(ROOM_2, CINEMA);
    expect(repo.update).toHaveBeenCalledWith(SHOW, expect.objectContaining({ roomId: ROOM_2 }));
  });

  it('maps an overlap raised by the database constraint', async () => {
    repo.update.mockRejectedValue(
      Object.assign(new Error('x'), { code: '23P01', constraint: 'showtimes_no_room_overlap' }),
    );
    await rejects(service.update(SHOW, { format: '3D' }, admin), 'SHOWTIME_OVERLAP', 409);
  });
});

describe('showtime status', () => {
  const afterOpen = () => repo.findDetail.mockResolvedValue(show({ status: 'on_sale' }));

  it('opens a future draft once, locking the room before the showtime and reusing prices', async () => {
    afterOpen();
    const result = await service.changeStatus(SHOW, 'on_sale', manager);
    expect(repo.findShowtime).toHaveBeenCalledWith(SHOW, CINEMA);
    expect(repo.lockRoom).toHaveBeenCalledWith(ROOM, CINEMA);
    expect(repo.lockShowtime).toHaveBeenCalledWith(SHOW, CINEMA);
    expect(repo.lockRoom.mock.invocationCallOrder[0]).toBeLessThan(
      repo.lockShowtime.mock.invocationCallOrder[0],
    );
    expect(getPrices).toHaveBeenCalledTimes(1);
    expect(repo.update).toHaveBeenCalledWith(SHOW, { status: 'on_sale' });
    expect(result).toMatchObject({ status: 'on_sale', minPrice: 75000 });
  });

  it('refuses to open a draft on an inactive room without looking up prices', async () => {
    repo.lockRoom.mockResolvedValueOnce({ id: ROOM, cinemaId: CINEMA, status: 'inactive' });
    await rejects(service.changeStatus(SHOW, 'on_sale', manager), 'INVALID_STATE', 409);
    expect(getPrices).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('returns 404 before locking the room when opening a missing or out-of-scope showtime', async () => {
    repo.findShowtime.mockResolvedValueOnce(undefined);
    await rejects(service.changeStatus(SHOW, 'on_sale', manager), 'NOT_FOUND', 404);
    expect(repo.lockRoom).not.toHaveBeenCalled();
    expect(repo.lockShowtime).not.toHaveBeenCalled();
  });

  it('rejects opening a draft when roomId changed concurrently after snapshot', async () => {
    repo.lockShowtime.mockResolvedValueOnce(show({ roomId: ROOM_2 }));
    await rejects(service.changeStatus(SHOW, 'on_sale', manager), 'INVALID_STATE', 409);
    expect(getPrices).not.toHaveBeenCalled();
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('refuses to open when prices are incomplete', async () => {
    getPrices.mockRejectedValue(new TestAppError('INVALID_STATE', 409, 'Thiếu giá'));
    await rejects(service.changeStatus(SHOW, 'on_sale', admin), 'INVALID_STATE', 409);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('refuses to open a show whose start has passed, checked right before the write', async () => {
    repo.lockShowtime.mockResolvedValue(show({ startsAt: new Date('2026-12-20T09:59:00Z') }));
    await rejects(service.changeStatus(SHOW, 'on_sale', admin), 'INVALID_STATE', 409);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('only opens drafts', async () => {
    repo.lockShowtime.mockResolvedValue(show({ status: 'on_sale' }));
    await rejects(service.changeStatus(SHOW, 'on_sale', admin), 'INVALID_STATE', 409);
  });

  it('cancels a draft and an effective on_sale show without tickets', async () => {
    repo.findDetail.mockResolvedValue(show({ status: 'cancelled' }));
    await service.changeStatus(SHOW, 'cancelled', admin);
    repo.lockShowtime.mockResolvedValue(show({ status: 'on_sale' }));
    await service.changeStatus(SHOW, 'cancelled', admin);
    expect(repo.update).toHaveBeenCalledTimes(2);
  });

  it('blocks cancelling a show with sold tickets', async () => {
    repo.lockShowtime.mockResolvedValue(show({ status: 'on_sale' }));
    repo.hasActiveTickets.mockResolvedValue(true);
    await rejects(service.changeStatus(SHOW, 'cancelled', admin), 'INVALID_STATE', 409);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('does not cancel shows that already started or finished', async () => {
    repo.lockShowtime.mockResolvedValue(
      show({ status: 'on_sale', startsAt: new Date('2026-12-20T09:00:00Z') }),
    );
    await rejects(service.changeStatus(SHOW, 'cancelled', admin), 'INVALID_STATE', 409);
    expect(repo.hasActiveTickets).not.toHaveBeenCalled();
  });

  it('rejects cancelling on_sale when clock reaches startsAt during hasActiveTickets', async () => {
    let currentNow = new Date('2026-12-21T09:59:59.999Z');
    const timedService = createShowtimeService(repo, TestAppError, {
      now: () => currentNow,
      getPrices,
    });
    repo.lockShowtime.mockResolvedValue(
      show({ status: 'on_sale', startsAt: new Date('2026-12-21T10:00:00.000Z') }),
    );
    repo.hasActiveTickets.mockImplementation(async () => {
      currentNow = new Date('2026-12-21T10:00:00.000Z');
      return false;
    });

    await rejects(timedService.changeStatus(SHOW, 'cancelled', admin), 'INVALID_STATE', 409);
    expect(repo.hasActiveTickets).toHaveBeenCalledTimes(1);
    expect(repo.update).not.toHaveBeenCalled();
  });

  it('maps a guarded cancel that affects no rows to INVALID_STATE', async () => {
    repo.lockShowtime.mockResolvedValue(show({ status: 'on_sale' }));
    repo.update.mockResolvedValue(0);

    await rejects(service.changeStatus(SHOW, 'cancelled', admin), 'INVALID_STATE', 409);
    expect(repo.update).toHaveBeenCalledWith(SHOW, { status: 'cancelled' }, { cancelGuard: true });
  });

  it('rejects unsupported targets and non-writers', async () => {
    await rejects(service.changeStatus(SHOW, 'started', admin), 'VALIDATION_ERROR', 422);
    await rejects(service.changeStatus(SHOW, 'on_sale', staff), 'FORBIDDEN', 403);
  });
});

describe('showtime remove', () => {
  it('deletes a draft inside the actor scope', async () => {
    await expect(service.remove(SHOW, manager)).resolves.toBeUndefined();
    expect(repo.lockShowtime).toHaveBeenCalledWith(SHOW, CINEMA);
    expect(repo.remove).toHaveBeenCalledWith(SHOW);
  });

  it('rejects non-drafts, missing shows and referenced shows', async () => {
    repo.lockShowtime.mockResolvedValueOnce(show({ status: 'cancelled' }));
    await rejects(service.remove(SHOW, admin), 'INVALID_STATE', 409);
    repo.lockShowtime.mockResolvedValueOnce(undefined);
    await rejects(service.remove(SHOW, manager), 'NOT_FOUND', 404);
    repo.remove.mockRejectedValue(Object.assign(new Error('fk'), { code: '23503' }));
    await rejects(service.remove(SHOW, admin), 'INVALID_STATE', 409);
  });
});

describe('getShowtimeForSale', () => {
  const deps = () => ({ repository: { findDetail: repo.findDetail }, AppError: TestAppError });

  it('returns the base DTO with the room for an on_sale show', async () => {
    // getShowtimeForSale uses the real clock, so use dates far in the future.
    repo.findDetail.mockResolvedValue(
      show({
        status: 'on_sale',
        startsAt: new Date('2098-12-31T00:00:00Z'),
        endsAt: new Date('2099-01-01T00:00:00Z'),
      }),
    );
    const result = await getShowtimeForSale(SHOW, deps());
    expect(result).toMatchObject({
      id: SHOW,
      status: 'on_sale',
      room: { id: ROOM, name: 'Phòng 1' },
    });
    expect(result).not.toHaveProperty('movie');
    expect(repo.findDetail).toHaveBeenCalledWith(SHOW, null);
  });

  it('throws NOT_FOUND for a missing show and INVALID_STATE otherwise', async () => {
    repo.findDetail.mockResolvedValueOnce(undefined);
    await rejects(getShowtimeForSale(SHOW, deps()), 'NOT_FOUND', 404);
    await rejects(getShowtimeForSale(SHOW, deps()), 'INVALID_STATE', 409); // draft
    repo.findDetail.mockResolvedValueOnce(
      show({
        status: 'on_sale',
        startsAt: new Date('2000-01-01T00:00:00Z'),
        endsAt: new Date('2000-01-01T02:00:00Z'),
      }),
    );
    await rejects(getShowtimeForSale(SHOW, deps()), 'INVALID_STATE', 409); // elapsed
  });
});
