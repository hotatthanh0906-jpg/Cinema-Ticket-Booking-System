import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import knex from 'knex';
import config from '../../knexfile.js';
import { up as upCinemas } from '../../migrations/001_cinemas.js';
import { up as upUsers } from '../../migrations/002_users.js';
import { up as upCatalog } from '../../migrations/003_catalog.js';
import { up as upBooking } from '../../migrations/004_booking.js';
import { up as upBookingConfirmedPayment } from '../../migrations/006_booking_confirmed_payment.js';
import { up as upBookingPaymentInitiating } from '../../migrations/007_booking_payment_initiating.js';
import { up as upBookingRefundDue } from '../../migrations/008_booking_refund_due.js';
import { AppError } from '../../src/utils/app-error.js';
import { hashOpaqueToken } from '../../src/utils/opaque-token.js';
import { createBookingService } from '../../src/modules/booking/booking.service.js';
import { createSeatHoldService } from '../../src/modules/booking/seat-hold.service.js';

const NOW_ISO = '2026-12-25T12:00:00.000Z';
const NOW = new Date(NOW_ISO);
const DEFAULT_PRICES = { standard: 80000, vip: 100000, couple: 190000 };

const CONTACT = {
  fullName: 'Nguyễn Văn An',
  email: 'an@example.com',
  phone: '+84901234567',
};

let adminDb;
let testDb;
let schema;

function createConnectionString() {
  const connectionString = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString || new URL(connectionString).pathname !== '/cinema_core_test') {
    throw new Error('Set TEST_DATABASE_URL to the cinema_core_test database.');
  }
  return connectionString;
}

beforeAll(() => {
  const connectionString = createConnectionString();
  adminDb = knex({
    ...config.test,
    connection: { ...config.test.connection, connectionString },
  });
});

afterEach(async () => {
  if (testDb) {
    await testDb.destroy();
    testDb = undefined;
  }
  if (schema) {
    await adminDb.raw('DROP SCHEMA IF EXISTS ?? CASCADE', [schema]);
    schema = undefined;
  }
});

afterAll(async () => {
  await adminDb?.destroy();
});

async function setupIsolatedPool() {
  const connectionString = createConnectionString();
  schema = `booking_create_${randomUUID().replaceAll('-', '')}`;
  await adminDb.schema.createSchema(schema);

  testDb = knex({
    ...config.test,
    searchPath: [schema, 'public'],
    pool: {
      ...config.test.pool,
      min: 1,
      max: 6,
    },
    connection: {
      ...config.test.connection,
      connectionString,
    },
  });

  const { rows } = await testDb.raw('SELECT current_schema() AS current');
  if (rows[0]?.current !== schema) {
    throw new Error(`Expected current_schema() to be "${schema}", got "${rows[0]?.current}".`);
  }

  await upCinemas(testDb);
  await upUsers(testDb);
  await upCatalog(testDb);
  await upBooking(testDb);
  await upBookingConfirmedPayment(testDb);
  await upBookingPaymentInitiating(testDb);
  await upBookingRefundDue(testDb);
}

async function insert(table, values) {
  const [row] = await testDb(table).insert(values).returning('*');
  return row;
}

async function createBaseFixture({ showtimeStatus = 'on_sale' } = {}) {
  const cinema = await insert('cinemas', { name: `Rạp ${randomUUID()}` });
  const otherCinema = await insert('cinemas', { name: `Rạp khác ${randomUUID()}` });
  const room = await insert('rooms', { cinemaId: cinema.id, name: 'Phòng 1' });

  const seats = [];
  for (let n = 1; n <= 4; n += 1) {
    seats.push(
      await insert('seats', {
        roomId: room.id,
        rowLabel: 'A',
        seatNumber: n,
        type: n <= 2 ? 'standard' : 'vip',
        colSpan: 1,
      }),
    );
  }

  const movie = await insert('movies', {
    title: 'Phim Hành Động',
    titleSearch: 'phim hanh dong',
    durationMinutes: 120,
    ageRating: 'T13',
    status: 'now_showing',
  });

  const startsAt = new Date('2026-12-25T15:00:00Z');
  const endsAt = new Date('2026-12-25T17:00:00Z');
  const blockedUntil = new Date('2026-12-25T17:15:00Z');
  const showtime = await insert('showtimes', {
    movieId: movie.id,
    roomId: room.id,
    startsAt,
    endsAt,
    blockedUntil,
    format: '2D',
    languageMode: 'subtitled',
    status: showtimeStatus,
  });

  const user1 = await insert('users', {
    email: `u1-${randomUUID()}@example.com`,
    passwordHash: 'hash-1',
    fullName: 'Khách 1',
    role: 'customer',
    status: 'active',
  });
  const user2 = await insert('users', {
    email: `u2-${randomUUID()}@example.com`,
    passwordHash: 'hash-2',
    fullName: 'Khách 2',
    role: 'customer',
    status: 'active',
  });

  const activeCombo = await insert('combos', {
    name: 'Combo 1 người',
    price: 79000,
    isActive: true,
  });
  const inactiveCombo = await insert('combos', {
    name: 'Combo ngừng bán',
    price: 99000,
    isActive: false,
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
    status: showtimeStatus,
    room: { id: room.id, name: room.name },
  };

  return {
    cinema,
    otherCinema,
    room,
    seats,
    movie,
    showtime,
    showtimeForSale,
    user1,
    user2,
    activeCombo,
    inactiveCombo,
  };
}

function makeServices(fixture, overrides = {}) {
  const now = overrides.now ?? (() => NOW);
  const getPriceMap = overrides.getPriceMap ?? vi.fn().mockResolvedValue(DEFAULT_PRICES);
  const getShowtimeForSale =
    overrides.getShowtimeForSale ?? vi.fn().mockResolvedValue(fixture.showtimeForSale);

  const holdService = createSeatHoldService({
    db: testDb,
    getShowtimeForSale,
    getPriceMap,
    now,
  });

  const bookingService = createBookingService({
    db: testDb,
    getPriceMap,
    now,
    codeGenerator: overrides.codeGenerator,
  });

  return { holdService, bookingService, getPriceMap };
}

describe('createBookingService (integration)', () => {
  it('tạo đặt chỗ thành công cho guest kèm snapshot ghế và combo', async () => {
    await setupIsolatedPool();
    const fixture = await createBaseFixture();
    const { holdService, bookingService } = makeServices(fixture);

    const hold = await holdService.createHold({
      showtimeId: fixture.showtime.id,
      seatIds: [fixture.seats[0].id, fixture.seats[1].id, fixture.seats[2].id, fixture.seats[3].id],
      actor: null,
    });
    const guestActor = { type: 'guest', guestTokenHash: hashOpaqueToken(hold.guestToken) };

    const result = await bookingService.createBooking({
      holdId: hold.holdId,
      contact: CONTACT,
      combos: [{ comboId: fixture.activeCombo.id, quantity: 2 }],
      actor: guestActor,
    });

    expect(result.created).toBe(true);
    expect(result.booking.status).toBe('pending_payment');
    expect(result.booking.code).toMatch(/^[A-HJ-NP-Z2-9]{8}$/);
    expect(result.booking.seatAmount).toBe(360000);
    expect(result.booking.comboAmount).toBe(158000);
    expect(result.booking.totalAmount).toBe(518000);
    expect(result.booking.seats).toEqual([
      { label: 'A1', type: 'standard', price: 80000 },
      { label: 'A2', type: 'standard', price: 80000 },
      { label: 'A3', type: 'vip', price: 100000 },
      { label: 'A4', type: 'vip', price: 100000 },
    ]);
    expect(result.booking.combos).toEqual([
      { name: 'Combo 1 người', quantity: 2, unitPrice: 79000 },
    ]);
    expect(result.booking.tickets).toEqual([]);

    const holdRows = await testDb('seat_holds').where({ holdId: hold.holdId });
    expect(holdRows).toHaveLength(4);
    expect(holdRows.every((row) => row.bookingId === result.booking.id)).toBe(true);
  });

  it('tạo đặt chỗ thành công cho customer (user)', async () => {
    await setupIsolatedPool();
    const fixture = await createBaseFixture();
    const { holdService, bookingService } = makeServices(fixture);
    const userActor = { type: 'user', userId: fixture.user1.id };

    const hold = await holdService.createHold({
      showtimeId: fixture.showtime.id,
      seatIds: [fixture.seats[0].id],
      actor: userActor,
    });

    const result = await bookingService.createBooking({
      holdId: hold.holdId,
      contact: CONTACT,
      combos: [],
      actor: userActor,
    });

    expect(result.created).toBe(true);
    expect(result.booking.totalAmount).toBe(80000);
    const row = await testDb('bookings').where({ id: result.booking.id }).first();
    expect(row.userId).toBe(fixture.user1.id);
    expect(row.guestTokenHash).toBeNull();
  });

  it('từ chối combo ngừng bán với 422 VALIDATION_ERROR', async () => {
    await setupIsolatedPool();
    const fixture = await createBaseFixture();
    const { holdService, bookingService } = makeServices(fixture);
    const userActor = { type: 'user', userId: fixture.user1.id };

    const hold = await holdService.createHold({
      showtimeId: fixture.showtime.id,
      seatIds: [fixture.seats[0].id],
      actor: userActor,
    });

    await expect(
      bookingService.createBooking({
        holdId: hold.holdId,
        contact: CONTACT,
        combos: [{ comboId: fixture.inactiveCombo.id, quantity: 1 }],
        actor: userActor,
      }),
    ).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });

    const holdRows = await testDb('seat_holds').where({ holdId: hold.holdId });
    expect(holdRows.every((row) => row.bookingId === null)).toBe(true);
  });

  it('từ chối hold đã hết hạn với 409 HOLD_EXPIRED', async () => {
    await setupIsolatedPool();
    const fixture = await createBaseFixture();
    const userActor = { type: 'user', userId: fixture.user1.id };
    const holdId = randomUUID();

    await insert('seat_holds', {
      holdId,
      showtimeId: fixture.showtime.id,
      seatId: fixture.seats[0].id,
      userId: fixture.user1.id,
      expiresAt: new Date('2026-12-25T11:59:59.000Z'),
    });

    const { bookingService } = makeServices(fixture);
    await expect(
      bookingService.createBooking({
        holdId,
        contact: CONTACT,
        combos: [],
        actor: userActor,
      }),
    ).rejects.toMatchObject({ status: 409, code: 'HOLD_EXPIRED' });
  });

  it('từ chối suất chiếu ở trạng thái draft với 409 INVALID_STATE', async () => {
    await setupIsolatedPool();
    const fixture = await createBaseFixture({ showtimeStatus: 'draft' });
    const userActor = { type: 'user', userId: fixture.user1.id };
    const holdId = randomUUID();

    await insert('seat_holds', {
      holdId,
      showtimeId: fixture.showtime.id,
      seatId: fixture.seats[0].id,
      userId: fixture.user1.id,
      expiresAt: new Date('2026-12-25T12:10:00.000Z'),
    });

    const { bookingService } = makeServices(fixture);
    await expect(
      bookingService.createBooking({
        holdId,
        contact: CONTACT,
        combos: [],
        actor: userActor,
      }),
    ).rejects.toMatchObject({ status: 409, code: 'INVALID_STATE' });
  });

  it('sai chủ sở hữu trả 404 NOT_FOUND trước cả khi kiểm tra hết hạn', async () => {
    await setupIsolatedPool();
    const fixture = await createBaseFixture();
    const holdId = randomUUID();

    await insert('seat_holds', {
      holdId,
      showtimeId: fixture.showtime.id,
      seatId: fixture.seats[0].id,
      userId: fixture.user1.id,
      expiresAt: new Date('2026-12-25T11:00:00.000Z'),
    });

    const { bookingService } = makeServices(fixture);
    await expect(
      bookingService.createBooking({
        holdId,
        contact: CONTACT,
        combos: [],
        actor: { type: 'user', userId: fixture.user2.id },
      }),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });
  });

  it('gọi lại cùng holdId trả created: false (200) với chính booking cũ', async () => {
    await setupIsolatedPool();
    const fixture = await createBaseFixture();
    const { holdService, bookingService } = makeServices(fixture);
    const userActor = { type: 'user', userId: fixture.user1.id };

    const hold = await holdService.createHold({
      showtimeId: fixture.showtime.id,
      seatIds: [fixture.seats[0].id],
      actor: userActor,
    });

    const first = await bookingService.createBooking({
      holdId: hold.holdId,
      contact: CONTACT,
      combos: [],
      actor: userActor,
    });
    const second = await bookingService.createBooking({
      holdId: hold.holdId,
      contact: CONTACT,
      combos: [],
      actor: userActor,
    });

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.booking.id).toBe(first.booking.id);
    expect(second.booking.code).toBe(first.booking.code);

    const rows = await testDb('bookings').select('id');
    expect(rows).toHaveLength(1);
  });

  it('getBookingById kiểm tra quyền chủ sở hữu, manager theo rạp và admin', async () => {
    await setupIsolatedPool();
    const fixture = await createBaseFixture();
    const { holdService, bookingService } = makeServices(fixture);
    const userActor = { type: 'user', userId: fixture.user1.id };

    const hold = await holdService.createHold({
      showtimeId: fixture.showtime.id,
      seatIds: [fixture.seats[0].id],
      actor: userActor,
    });
    const { booking } = await bookingService.createBooking({
      holdId: hold.holdId,
      contact: CONTACT,
      combos: [],
      actor: userActor,
    });

    const own = await bookingService.getBookingById({ bookingId: booking.id, actor: userActor });
    expect(own.id).toBe(booking.id);

    await expect(
      bookingService.getBookingById({
        bookingId: booking.id,
        actor: { type: 'user', userId: fixture.user2.id },
      }),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });

    const managerSame = await bookingService.getBookingById({
      bookingId: booking.id,
      actor: {
        type: 'user',
        userId: fixture.user2.id,
        role: 'manager',
        cinemaId: fixture.cinema.id,
      },
      cinemaScope: fixture.cinema.id,
    });
    expect(managerSame.id).toBe(booking.id);

    await expect(
      bookingService.getBookingById({
        bookingId: booking.id,
        actor: {
          type: 'user',
          userId: fixture.user2.id,
          role: 'manager',
          cinemaId: fixture.otherCinema.id,
        },
        cinemaScope: fixture.otherCinema.id,
      }),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });

    const adminView = await bookingService.getBookingById({
      bookingId: booking.id,
      actor: { type: 'user', userId: fixture.user2.id, role: 'admin', cinemaId: null },
    });
    expect(adminView.id).toBe(booking.id);
  });

  it('hai createBooking song song cùng holdId: đúng 1 created: true, 1 created: false và 1 dòng DB', async () => {
    await setupIsolatedPool();
    const fixture = await createBaseFixture();
    const { holdService, bookingService } = makeServices(fixture);
    const userActor = { type: 'user', userId: fixture.user1.id };

    const hold = await holdService.createHold({
      showtimeId: fixture.showtime.id,
      seatIds: [fixture.seats[0].id, fixture.seats[1].id],
      actor: userActor,
    });

    const [a, b] = await Promise.all([
      bookingService.createBooking({
        holdId: hold.holdId,
        contact: CONTACT,
        combos: [],
        actor: userActor,
      }),
      bookingService.createBooking({
        holdId: hold.holdId,
        contact: CONTACT,
        combos: [],
        actor: userActor,
      }),
    ]);

    expect([a.created, b.created].sort()).toEqual([false, true]);
    expect(a.booking.id).toBe(b.booking.id);
    const rows = await testDb('bookings').select('id');
    expect(rows).toHaveLength(1);
  });

  it('createBooking song song với createHold cùng chủ không deadlock', async () => {
    await setupIsolatedPool();
    const fixture = await createBaseFixture();
    const { holdService, bookingService } = makeServices(fixture);
    const userActor = { type: 'user', userId: fixture.user1.id };

    const hold = await holdService.createHold({
      showtimeId: fixture.showtime.id,
      seatIds: [fixture.seats[0].id],
      actor: userActor,
    });

    const [bookingOutcome, holdOutcome] = await Promise.allSettled([
      bookingService.createBooking({
        holdId: hold.holdId,
        contact: CONTACT,
        combos: [],
        actor: userActor,
      }),
      holdService.createHold({
        showtimeId: fixture.showtime.id,
        seatIds: [fixture.seats[3].id],
        actor: userActor,
      }),
    ]);

    // Tuyệt đối không có lỗi deadlock (40P01).
    for (const outcome of [bookingOutcome, holdOutcome]) {
      if (outcome.status === 'rejected') {
        expect(outcome.reason?.code).not.toBe('40P01');
        expect(outcome.reason).toBeInstanceOf(AppError);
      }
    }

    // createHold chọn ghế khác (A4) phải thành công dù chạy trước hay sau createBooking.
    expect(holdOutcome.status).toBe('fulfilled');

    if (bookingOutcome.status === 'fulfilled') {
      // createBooking thắng trước: hold A1 đã gắn booking và vẫn phải còn nguyên.
      const attached = await testDb('seat_holds').where({ holdId: hold.holdId });
      expect(attached).toHaveLength(1);
      expect(attached[0].bookingId).toBe(bookingOutcome.value.booking.id);
    } else {
      // createHold thắng trước: hold cũ bị xóa -> createBooking trả 404 NOT_FOUND.
      expect(bookingOutcome.reason).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    }
  });
});
