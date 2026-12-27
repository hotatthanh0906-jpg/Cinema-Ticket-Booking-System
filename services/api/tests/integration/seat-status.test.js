import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import knex from 'knex';
import config from '../../knexfile.js';
import { up as upCinemas } from '../../migrations/001_cinemas.js';
import { up as upUsers } from '../../migrations/002_users.js';
import { up as upCatalog } from '../../migrations/003_catalog.js';
import { up as upBooking } from '../../migrations/004_booking.js';
import { AppError } from '../../src/utils/app-error.js';
import { hashOpaqueToken } from '../../src/utils/opaque-token.js';
import { createSeatStatusService } from '../../src/modules/booking/seat-status.service.js';

const NOW_ISO = '2026-12-25T12:00:00.000Z';
const DEFAULT_PRICES = { standard: 80000, vip: 100000, couple: 190000 };

let db;
let trx;

beforeAll(() => {
  const connectionString = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString || new URL(connectionString).pathname !== '/cinema_core_test') {
    throw new Error('Set TEST_DATABASE_URL to the cinema_core_test database.');
  }
  db = knex({
    ...config.test,
    connection: { ...config.test.connection, connectionString },
  });
});

beforeEach(async () => {
  trx = await db.transaction();
});

afterEach(async () => {
  await trx?.rollback();
});

afterAll(async () => {
  await db?.destroy();
});

async function setupIsolatedDb() {
  const schema = `seat_status_${randomUUID().replaceAll('-', '')}`;
  await trx.schema.createSchema(schema);
  await trx.raw("SELECT set_config('search_path', quote_ident(?) || ', public', true)", [schema]);
  await upCinemas(trx);
  await upUsers(trx);
  await upCatalog(trx);
  await upBooking(trx);
}

async function insert(table, values) {
  const [row] = await trx(table).insert(values).returning('*');
  return row;
}

async function createBaseFixture({ roomName = 'Phòng 1', seatDefs } = {}) {
  const cinema = await insert('cinemas', { name: `Rạp ${randomUUID()}` });
  const room = await insert('rooms', { cinemaId: cinema.id, name: roomName });
  const defs = seatDefs ?? [
    { rowLabel: 'A', seatNumber: 1, type: 'standard', colSpan: 1 },
    { rowLabel: 'A', seatNumber: 2, type: 'standard', colSpan: 1 },
    { rowLabel: 'B', seatNumber: 1, type: 'vip', colSpan: 1 },
    { rowLabel: 'H', seatNumber: 1, type: 'couple', colSpan: 2 },
  ];

  const seats = [];
  for (const def of defs) {
    seats.push(await insert('seats', { roomId: room.id, ...def }));
  }

  const movie = await insert('movies', {
    title: 'Phim thử',
    titleSearch: 'phim thu',
    durationMinutes: 90,
    ageRating: 'P',
    status: 'now_showing',
  });
  const startsAt = new Date('2026-12-25T15:00:00Z');
  const endsAt = new Date('2026-12-25T16:30:00Z');
  const blockedUntil = new Date('2026-12-25T16:45:00Z');
  const showtime = await insert('showtimes', {
    movieId: movie.id,
    roomId: room.id,
    startsAt,
    endsAt,
    blockedUntil,
    format: '2D',
    languageMode: 'subtitled',
    status: 'on_sale',
  });

  const user1 = await insert('users', {
    email: `u1-${randomUUID()}@example.com`,
    passwordHash: 'hash-1',
    fullName: 'Người dùng 1',
    role: 'customer',
    status: 'active',
  });
  const user2 = await insert('users', {
    email: `u2-${randomUUID()}@example.com`,
    passwordHash: 'hash-2',
    fullName: 'Người dùng 2',
    role: 'customer',
    status: 'active',
  });

  const booking = await insert('bookings', {
    code: `C${randomUUID().replaceAll('-', '').slice(0, 7).toUpperCase()}`,
    userId: user1.id,
    contactName: 'Người dùng 1',
    contactEmail: user1.email,
    contactPhone: '0901234567',
    showtimeId: showtime.id,
    status: 'confirmed',
    seatAmount: 80000,
    comboAmount: 0,
    totalAmount: 80000,
    refundAmount: 0,
    expiresAt: new Date('2026-12-25T12:10:00Z'),
  });

  const showtimeForSale = {
    id: showtime.id,
    movieId: movie.id,
    roomId: room.id,
    cinemaId: cinema.id,
    startsAt,
    endsAt,
    format: '2D',
    languageMode: 'subtitled',
    status: 'on_sale',
    room: { id: room.id, name: room.name },
  };

  return { cinema, room, seats, movie, showtime, showtimeForSale, user1, user2, booking };
}

function makeService(fixture, overrides = {}) {
  const getShowtimeForSale =
    overrides.getShowtimeForSale ?? vi.fn().mockResolvedValue(fixture.showtimeForSale);
  const getPriceMap = overrides.getPriceMap ?? vi.fn().mockResolvedValue(DEFAULT_PRICES);
  const now = overrides.now ?? (() => new Date(NOW_ISO));

  const service = createSeatStatusService({
    db: trx,
    getShowtimeForSale,
    getPriceMap,
    now,
  });

  return { service, getShowtimeForSale, getPriceMap };
}

describe('seat-status.service', () => {
  it('1. marks all seats available when there are no tickets or holds', async () => {
    await setupIsolatedDb();
    const fixture = await createBaseFixture();
    const { service } = makeService(fixture);

    const res = await service.getSeatStatus({ showtimeId: fixture.showtime.id, actor: null });

    expect(res.data.showtimeId).toBe(fixture.showtime.id);
    expect(res.data.roomName).toBe('Phòng 1');
    expect(res.data.rows).toEqual(['A', 'B', 'H']);
    expect(res.data.seats.every((seat) => seat.status === 'available')).toBe(true);
  });

  it('2. marks a seat with a valid ticket as sold', async () => {
    await setupIsolatedDb();
    const fixture = await createBaseFixture();
    const seatA1 = fixture.seats[0];
    await insert('tickets', {
      bookingId: fixture.booking.id,
      showtimeId: fixture.showtime.id,
      seatId: seatA1.id,
      ticketCode: 'TICKET_VALID_0000001',
      seatLabel: 'A1',
      price: 80000,
      status: 'valid',
    });

    const { service } = makeService(fixture);
    const res = await service.getSeatStatus({ showtimeId: fixture.showtime.id, actor: null });
    expect(res.data.seats.find((s) => s.id === seatA1.id).status).toBe('sold');
  });

  it('3. marks a seat with a checked_in ticket as sold', async () => {
    await setupIsolatedDb();
    const fixture = await createBaseFixture();
    const seatA1 = fixture.seats[0];
    await insert('tickets', {
      bookingId: fixture.booking.id,
      showtimeId: fixture.showtime.id,
      seatId: seatA1.id,
      ticketCode: 'TICKET_CHECKED_00001',
      seatLabel: 'A1',
      price: 80000,
      status: 'checked_in',
    });

    const { service } = makeService(fixture);
    const res = await service.getSeatStatus({ showtimeId: fixture.showtime.id, actor: null });
    expect(res.data.seats.find((s) => s.id === seatA1.id).status).toBe('sold');
  });

  it('4. marks a seat with only a cancelled ticket as available', async () => {
    await setupIsolatedDb();
    const fixture = await createBaseFixture();
    const seatA1 = fixture.seats[0];
    await insert('tickets', {
      bookingId: fixture.booking.id,
      showtimeId: fixture.showtime.id,
      seatId: seatA1.id,
      ticketCode: 'TICKET_CANCEL_000001',
      seatLabel: 'A1',
      price: 80000,
      status: 'cancelled',
    });

    const { service } = makeService(fixture);
    const res = await service.getSeatStatus({ showtimeId: fixture.showtime.id, actor: null });
    expect(res.data.seats.find((s) => s.id === seatA1.id).status).toBe('available');
  });

  it('5. marks another user hold as held', async () => {
    await setupIsolatedDb();
    const fixture = await createBaseFixture();
    const seatA1 = fixture.seats[0];
    await insert('seat_holds', {
      holdId: randomUUID(),
      showtimeId: fixture.showtime.id,
      seatId: seatA1.id,
      userId: fixture.user2.id,
      expiresAt: new Date('2026-12-25T12:10:00Z'),
    });

    const { service } = makeService(fixture);
    const res = await service.getSeatStatus({
      showtimeId: fixture.showtime.id,
      actor: { type: 'user', userId: fixture.user1.id },
    });
    expect(res.data.seats.find((s) => s.id === seatA1.id).status).toBe('held');
  });

  it('6. marks the current user hold as heldByMe', async () => {
    await setupIsolatedDb();
    const fixture = await createBaseFixture();
    const seatA1 = fixture.seats[0];
    await insert('seat_holds', {
      holdId: randomUUID(),
      showtimeId: fixture.showtime.id,
      seatId: seatA1.id,
      userId: fixture.user1.id,
      expiresAt: new Date('2026-12-25T12:10:00Z'),
    });

    const { service } = makeService(fixture);
    const res = await service.getSeatStatus({
      showtimeId: fixture.showtime.id,
      actor: { type: 'user', userId: fixture.user1.id },
    });
    expect(res.data.seats.find((s) => s.id === seatA1.id).status).toBe('heldByMe');
  });

  it('7. marks the current guest hold as heldByMe when guestTokenHash matches', async () => {
    await setupIsolatedDb();
    const fixture = await createBaseFixture();
    const seatA1 = fixture.seats[0];
    const guestHash = hashOpaqueToken('guest-token-alpha');
    await insert('seat_holds', {
      holdId: randomUUID(),
      showtimeId: fixture.showtime.id,
      seatId: seatA1.id,
      guestTokenHash: guestHash,
      expiresAt: new Date('2026-12-25T12:10:00Z'),
    });

    const { service } = makeService(fixture);
    const res = await service.getSeatStatus({
      showtimeId: fixture.showtime.id,
      actor: { type: 'guest', guestTokenHash: guestHash },
    });
    expect(res.data.seats.find((s) => s.id === seatA1.id).status).toBe('heldByMe');
  });

  it('8. marks another guest hold as held when guestTokenHash differs', async () => {
    await setupIsolatedDb();
    const fixture = await createBaseFixture();
    const seatA1 = fixture.seats[0];
    await insert('seat_holds', {
      holdId: randomUUID(),
      showtimeId: fixture.showtime.id,
      seatId: seatA1.id,
      guestTokenHash: hashOpaqueToken('guest-token-other'),
      expiresAt: new Date('2026-12-25T12:10:00Z'),
    });

    const { service } = makeService(fixture);
    const res = await service.getSeatStatus({
      showtimeId: fixture.showtime.id,
      actor: { type: 'guest', guestTokenHash: hashOpaqueToken('guest-token-me') },
    });
    expect(res.data.seats.find((s) => s.id === seatA1.id).status).toBe('held');
  });

  it('9. never returns heldByMe when actor is null', async () => {
    await setupIsolatedDb();
    const fixture = await createBaseFixture();
    await insert('seat_holds', {
      holdId: randomUUID(),
      showtimeId: fixture.showtime.id,
      seatId: fixture.seats[0].id,
      userId: fixture.user1.id,
      expiresAt: new Date('2026-12-25T12:10:00Z'),
    });

    const { service } = makeService(fixture);
    const res = await service.getSeatStatus({ showtimeId: fixture.showtime.id, actor: null });
    expect(res.data.seats.some((s) => s.status === 'heldByMe')).toBe(false);
    expect(res.data.seats[0].status).toBe('held');
  });

  it('10. treats expired holds as available without deleting them', async () => {
    await setupIsolatedDb();
    const fixture = await createBaseFixture();
    const seatA1 = fixture.seats[0];
    await insert('seat_holds', {
      holdId: randomUUID(),
      showtimeId: fixture.showtime.id,
      seatId: seatA1.id,
      userId: fixture.user1.id,
      expiresAt: new Date('2026-12-25T11:59:59.000Z'),
    });

    const { service } = makeService(fixture);
    const res = await service.getSeatStatus({
      showtimeId: fixture.showtime.id,
      actor: { type: 'user', userId: fixture.user1.id },
    });
    expect(res.data.seats.find((s) => s.id === seatA1.id).status).toBe('available');
    expect(await trx('seat_holds').where({ seatId: seatA1.id })).toHaveLength(1);
  });

  it('11. treats a hold expiring exactly at now() as expired', async () => {
    await setupIsolatedDb();
    const fixture = await createBaseFixture();
    const seatA1 = fixture.seats[0];
    await insert('seat_holds', {
      holdId: randomUUID(),
      showtimeId: fixture.showtime.id,
      seatId: seatA1.id,
      userId: fixture.user1.id,
      expiresAt: new Date(NOW_ISO),
    });

    const { service } = makeService(fixture);
    const res = await service.getSeatStatus({
      showtimeId: fixture.showtime.id,
      actor: { type: 'user', userId: fixture.user1.id },
    });
    expect(res.data.seats.find((s) => s.id === seatA1.id).status).toBe('available');
  });

  it('12. prioritizes sold ticket over active hold on the same seat', async () => {
    await setupIsolatedDb();
    const fixture = await createBaseFixture();
    const seatA1 = fixture.seats[0];
    await insert('seat_holds', {
      holdId: randomUUID(),
      showtimeId: fixture.showtime.id,
      seatId: seatA1.id,
      userId: fixture.user1.id,
      expiresAt: new Date('2026-12-25T12:10:00Z'),
    });
    await insert('tickets', {
      bookingId: fixture.booking.id,
      showtimeId: fixture.showtime.id,
      seatId: seatA1.id,
      ticketCode: 'TICKET_WINS_HOLD_001',
      seatLabel: 'A1',
      price: 80000,
      status: 'valid',
    });

    const { service } = makeService(fixture);
    const res = await service.getSeatStatus({
      showtimeId: fixture.showtime.id,
      actor: { type: 'user', userId: fixture.user1.id },
    });
    expect(res.data.seats.find((s) => s.id === seatA1.id).status).toBe('sold');
  });

  it('13. returns exact integer prices per seat type including couple colSpan=2', async () => {
    await setupIsolatedDb();
    const fixture = await createBaseFixture();
    const { service } = makeService(fixture);

    const res = await service.getSeatStatus({ showtimeId: fixture.showtime.id, actor: null });
    const std = res.data.seats.find((s) => s.type === 'standard');
    const vip = res.data.seats.find((s) => s.type === 'vip');
    const couple = res.data.seats.find((s) => s.type === 'couple');

    expect(std).toMatchObject({ row: 'A', number: 1, colSpan: 1, price: 80000 });
    expect(vip).toMatchObject({ row: 'B', number: 1, colSpan: 1, price: 100000 });
    expect(couple).toMatchObject({ row: 'H', number: 1, colSpan: 2, price: 190000 });
  });

  it('14. sorts rows and seat numbers numerically (10 after 9)', async () => {
    await setupIsolatedDb();
    const fixture = await createBaseFixture({
      seatDefs: [
        { rowLabel: 'B', seatNumber: 1, type: 'vip', colSpan: 1 },
        { rowLabel: 'A', seatNumber: 10, type: 'standard', colSpan: 1 },
        { rowLabel: 'A', seatNumber: 2, type: 'standard', colSpan: 1 },
        { rowLabel: 'A', seatNumber: 9, type: 'standard', colSpan: 1 },
        { rowLabel: 'A', seatNumber: 1, type: 'standard', colSpan: 1 },
      ],
    });

    const { service } = makeService(fixture);
    const res = await service.getSeatStatus({ showtimeId: fixture.showtime.id, actor: null });

    expect(res.data.rows).toEqual(['A', 'B']);
    expect(res.data.seats.map((s) => `${s.row}${s.number}`)).toEqual([
      'A1',
      'A2',
      'A9',
      'A10',
      'B1',
    ]);
  });

  it('15. sets serverTime to ISO UTC of injected now()', async () => {
    await setupIsolatedDb();
    const fixture = await createBaseFixture();
    const { service } = makeService(fixture);

    const res = await service.getSeatStatus({ showtimeId: fixture.showtime.id, actor: null });
    expect(res.serverTime).toBe(NOW_ISO);
  });

  it('16. propagates 404 and 409 errors from getShowtimeForSale unchanged', async () => {
    await setupIsolatedDb();
    const fixture = await createBaseFixture();
    const notFoundErr = new AppError('NOT_FOUND', 404, 'Không tìm thấy suất chiếu');
    const invalidStateErr = new AppError('INVALID_STATE', 409, 'Suất chiếu không còn mở bán');

    const svc404 = makeService(fixture, {
      getShowtimeForSale: vi.fn().mockRejectedValue(notFoundErr),
    }).service;
    await expect(svc404.getSeatStatus({ showtimeId: 'missing', actor: null })).rejects.toBe(
      notFoundErr,
    );

    const svc409 = makeService(fixture, {
      getShowtimeForSale: vi.fn().mockRejectedValue(invalidStateErr),
    }).service;
    await expect(
      svc409.getSeatStatus({ showtimeId: fixture.showtime.id, actor: null }),
    ).rejects.toBe(invalidStateErr);
  });

  it('17. throws a clear error when priceMap is missing a seat type price', async () => {
    await setupIsolatedDb();
    const fixture = await createBaseFixture();
    const { service } = makeService(fixture, {
      getPriceMap: vi.fn().mockResolvedValue({ standard: 80000, vip: 100000 }),
    });

    await expect(
      service.getSeatStatus({ showtimeId: fixture.showtime.id, actor: null }),
    ).rejects.toThrow(/couple/);
  });

  it('18. executes exactly 3 database queries for a 114-seat IMAX room', async () => {
    await setupIsolatedDb();
    const seatDefs = [];
    for (const row of ['A', 'B', 'C', 'D', 'E', 'F']) {
      for (let n = 1; n <= 12; n += 1) {
        seatDefs.push({ rowLabel: row, seatNumber: n, type: 'standard', colSpan: 1 });
      }
    }
    for (const row of ['G', 'H', 'I']) {
      for (let n = 1; n <= 12; n += 1) {
        seatDefs.push({ rowLabel: row, seatNumber: n, type: 'vip', colSpan: 1 });
      }
    }
    for (const n of [1, 3, 5, 7, 9, 11]) {
      seatDefs.push({ rowLabel: 'J', seatNumber: n, type: 'couple', colSpan: 2 });
    }
    expect(seatDefs).toHaveLength(114);

    const fixture = await createBaseFixture({ roomName: 'Phòng 3 (IMAX)', seatDefs });
    const { service } = makeService(fixture);

    let queryCount = 0;
    const onQuery = () => {
      queryCount += 1;
    };
    trx.on('query', onQuery);
    try {
      const res = await service.getSeatStatus({ showtimeId: fixture.showtime.id, actor: null });
      expect(res.data.seats).toHaveLength(114);
      expect(queryCount).toBe(3);
    } finally {
      trx.off('query', onQuery);
    }
  });

  it('19. sets response roomName from showtime.room.name', async () => {
    await setupIsolatedDb();
    const fixture = await createBaseFixture({ roomName: 'Phòng 2' });
    const { service } = makeService(fixture, {
      getShowtimeForSale: vi.fn().mockResolvedValue({
        ...fixture.showtimeForSale,
        room: { id: fixture.room.id, name: 'Phòng IMAX Đặc Biệt' },
      }),
    });

    const res = await service.getSeatStatus({ showtimeId: fixture.showtime.id, actor: null });
    expect(res.data.roomName).toBe('Phòng IMAX Đặc Biệt');
  });

  it('20. throws a clear error when showtime.room.name is missing', async () => {
    await setupIsolatedDb();
    const fixture = await createBaseFixture();
    const { service } = makeService(fixture, {
      getShowtimeForSale: vi.fn().mockResolvedValue({
        ...fixture.showtimeForSale,
        room: { id: fixture.room.id },
      }),
    });

    await expect(
      service.getSeatStatus({ showtimeId: fixture.showtime.id, actor: null }),
    ).rejects.toThrow(/showtime\.room\.name/);
  });

  it('21. marks a hold attached to a booking_id as held even for its owner', async () => {
    await setupIsolatedDb();
    const fixture = await createBaseFixture();
    const seatA1 = fixture.seats[0];
    await insert('seat_holds', {
      holdId: randomUUID(),
      showtimeId: fixture.showtime.id,
      seatId: seatA1.id,
      userId: fixture.user1.id,
      bookingId: fixture.booking.id,
      expiresAt: new Date('2026-12-25T12:10:00Z'),
    });

    const { service } = makeService(fixture);
    const res = await service.getSeatStatus({
      showtimeId: fixture.showtime.id,
      actor: { type: 'user', userId: fixture.user1.id },
    });
    expect(res.data.seats.find((s) => s.id === seatA1.id).status).toBe('held');
  });
});
