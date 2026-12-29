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
import {
  runBookingExpiryCycle,
  startBookingExpiryJob,
} from '../../src/modules/booking/booking-expiry-job.js';
import { createBookingService } from '../../src/modules/booking/booking.service.js';
import { createSeatHoldService } from '../../src/modules/booking/seat-hold.service.js';

const NOW = new Date('2026-12-25T12:00:00.000Z');
const PAST = new Date('2026-12-25T11:55:00.000Z');
const FUTURE = new Date('2026-12-25T12:10:00.000Z');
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
  vi.restoreAllMocks();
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
  schema = `booking_expiry_${randomUUID().replaceAll('-', '')}`;
  await adminDb.schema.createSchema(schema);

  testDb = knex({
    ...config.test,
    searchPath: [schema, 'public'],
    pool: { ...config.test.pool, min: 1, max: 6 },
    connection: { ...config.test.connection, connectionString },
  });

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

async function createBaseFixture() {
  const cinema = await insert('cinemas', { name: `Rạp ${randomUUID()}` });
  const room = await insert('rooms', { cinemaId: cinema.id, name: 'Phòng 1' });
  const seats = [];
  for (let n = 1; n <= 4; n += 1) {
    seats.push(
      await insert('seats', {
        roomId: room.id,
        rowLabel: 'A',
        seatNumber: n,
        type: 'standard',
        colSpan: 1,
      }),
    );
  }

  const movie = await insert('movies', {
    title: 'Phim Hết Hạn',
    titleSearch: 'phim het han',
    durationMinutes: 120,
    ageRating: 'T13',
    status: 'now_showing',
  });

  const startsAt = new Date('2026-12-25T15:00:00Z');
  const endsAt = new Date('2026-12-25T17:00:00Z');
  const showtime = await insert('showtimes', {
    movieId: movie.id,
    roomId: room.id,
    startsAt,
    endsAt,
    blockedUntil: new Date('2026-12-25T17:15:00Z'),
    format: '2D',
    languageMode: 'subtitled',
    status: 'on_sale',
  });

  const user = await insert('users', {
    email: `u-${randomUUID()}@example.com`,
    passwordHash: 'hash',
    fullName: 'Khách 1',
    role: 'customer',
    status: 'active',
  });

  return { cinema, room, seats, movie, showtime, startsAt, endsAt, user };
}

describe('booking expiry job (3.5e)', () => {
  it('chuyển booking quá hạn sang expired, xóa hold quá hạn, giữ nguyên hold/booking hợp lệ và gọi retryPendingRefunds sau cùng', async () => {
    await setupIsolatedPool();
    const { showtime, seats, user } = await createBaseFixture();

    const expiredPending = await insert('bookings', {
      code: 'EXP00001',
      userId: user.id,
      contactName: CONTACT.fullName,
      contactEmail: CONTACT.email,
      contactPhone: CONTACT.phone,
      showtimeId: showtime.id,
      status: 'pending_payment',
      seatAmount: 80000,
      comboAmount: 0,
      totalAmount: 80000,
      refundAmount: 0,
      expiresAt: PAST,
    });
    const activePending = await insert('bookings', {
      code: 'ACT00001',
      userId: user.id,
      contactName: CONTACT.fullName,
      contactEmail: CONTACT.email,
      contactPhone: CONTACT.phone,
      showtimeId: showtime.id,
      status: 'pending_payment',
      seatAmount: 80000,
      comboAmount: 0,
      totalAmount: 80000,
      refundAmount: 0,
      expiresAt: FUTURE,
    });
    const confirmedOld = await insert('bookings', {
      code: 'CNF00001',
      userId: user.id,
      contactName: CONTACT.fullName,
      contactEmail: CONTACT.email,
      contactPhone: CONTACT.phone,
      showtimeId: showtime.id,
      status: 'confirmed',
      seatAmount: 80000,
      comboAmount: 0,
      totalAmount: 80000,
      refundAmount: 0,
      expiresAt: PAST,
      confirmedAt: PAST,
    });

    const expiredHold = await insert('seat_holds', {
      holdId: randomUUID(),
      showtimeId: showtime.id,
      seatId: seats[0].id,
      userId: user.id,
      bookingId: expiredPending.id,
      expiresAt: PAST,
    });
    const activeHold = await insert('seat_holds', {
      holdId: randomUUID(),
      showtimeId: showtime.id,
      seatId: seats[1].id,
      userId: user.id,
      bookingId: activePending.id,
      expiresAt: FUTURE,
    });

    const callOrder = [];
    const retryPendingRefunds = vi.fn().mockImplementation(async () => {
      callOrder.push('retryPendingRefunds');
      const dbExpired = await testDb('bookings').where({ id: expiredPending.id }).first();
      const dbHold = await testDb('seat_holds').where({ id: expiredHold.id }).first();
      expect(dbExpired.status).toBe('expired');
      expect(dbHold).toBeUndefined();
      return { attempted: 0, succeeded: 0, failed: 0 };
    });

    const result = await runBookingExpiryCycle({
      db: testDb,
      retryPendingRefunds,
      now: () => NOW,
    });

    expect(result).toEqual({
      expiredBookings: 1,
      deletedHolds: 1,
      refunds: { attempted: 0, succeeded: 0, failed: 0 },
      errors: 0,
    });
    expect(callOrder).toEqual(['retryPendingRefunds']);

    expect((await testDb('bookings').where({ id: expiredPending.id }).first()).status).toBe(
      'expired',
    );
    expect((await testDb('bookings').where({ id: activePending.id }).first()).status).toBe(
      'pending_payment',
    );
    expect((await testDb('bookings').where({ id: confirmedOld.id }).first()).status).toBe(
      'confirmed',
    );
    expect(await testDb('seat_holds').where({ id: expiredHold.id }).first()).toBeUndefined();
    expect(await testDb('seat_holds').where({ id: activeHold.id }).first()).toBeDefined();
  });

  it('lỗi ở một bước không chặn các bước sau và không lộ bí mật trong log', async () => {
    const repository = {
      expirePendingBookings: vi.fn().mockRejectedValue(new Error('db secret-password failed')),
      deleteExpiredSeatHolds: vi.fn().mockResolvedValue(2),
    };
    const retryPendingRefunds = vi
      .fn()
      .mockResolvedValue({ attempted: 1, succeeded: 1, failed: 0 });
    const logger = { info: vi.fn(), error: vi.fn() };

    const result = await runBookingExpiryCycle({
      db: {},
      repository,
      retryPendingRefunds,
      logger,
      now: () => NOW,
    });

    expect(result).toEqual({
      expiredBookings: 0,
      deletedHolds: 2,
      refunds: { attempted: 1, succeeded: 1, failed: 0 },
      errors: 1,
    });
    expect(repository.deleteExpiredSeatHolds).toHaveBeenCalledTimes(1);
    expect(retryPendingRefunds).toHaveBeenCalledTimes(1);
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain('secret-password');
  });

  it('startBookingExpiryJob không chạy chồng, lỗi không giết job và stop() dừng hẳn', async () => {
    let releaseFirst;
    const firstTickStarted = new Promise((resolve) => {
      releaseFirst = resolve;
    });
    let calls = 0;
    const repository = {
      expirePendingBookings: vi.fn().mockImplementation(async () => {
        calls += 1;
        if (calls === 1) {
          await firstTickStarted;
          throw new Error('transient error');
        }
        return 0;
      }),
      deleteExpiredSeatHolds: vi.fn().mockResolvedValue(0),
    };
    const logger = { info: vi.fn(), error: vi.fn() };

    const stop = startBookingExpiryJob({
      db: {},
      repository,
      logger,
      intervalMs: 25,
      runOnStart: true,
    });

    // Đợi qua nhiều interval trong khi tick 1 vẫn đang chạy -> không được chồng.
    await new Promise((r) => setTimeout(r, 90));
    expect(calls).toBe(1);

    // Giải phóng tick 1 (ném lỗi) -> job vẫn sống và chạy tick 2.
    releaseFirst();
    await new Promise((r) => setTimeout(r, 80));
    expect(calls).toBeGreaterThanOrEqual(2);

    stop();
    const callsAfterStop = calls;
    await new Promise((r) => setTimeout(r, 80));
    expect(calls).toBe(callsAfterStop);
  });

  it('chạy song song với confirmPayment trên booking quá hạn không deadlock và giữ dữ liệu nhất quán', async () => {
    await setupIsolatedPool();
    const { cinema, room, seats, movie, showtime, startsAt, endsAt, user } =
      await createBaseFixture();

    const paymentClient = {
      createPayment: vi.fn().mockImplementation(async ({ bookingId, amount, currency }) => ({
        data: { paymentId: randomUUID(), bookingId, amount, currency, status: 'pending' },
      })),
      simulatePayment: vi.fn(),
      refundPayment: vi.fn().mockResolvedValue({ data: { status: 'refunded' } }),
    };

    const holdService = createSeatHoldService({
      db: testDb,
      getShowtimeForSale: async () => ({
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
      }),
      getPriceMap: async () => DEFAULT_PRICES,
      now: () => PAST,
    });

    const bookingService = createBookingService({
      db: testDb,
      getPriceMap: async () => DEFAULT_PRICES,
      paymentClient,
      now: () => PAST,
    });

    const actor = { type: 'user', userId: user.id };
    const hold = await holdService.createHold({
      showtimeId: showtime.id,
      seatIds: [seats[0].id, seats[1].id],
      actor,
    });
    const { booking } = await bookingService.createBooking({
      holdId: hold.holdId,
      contact: CONTACT,
      combos: [],
      actor,
    });
    const { payment } = await bookingService.createPayment({ bookingId: booking.id, actor });

    // Đẩy expires_at về quá khứ so với NOW (hold vẫn còn để cạnh tranh trực tiếp với confirmPayment).
    await testDb('bookings').where({ id: booking.id }).update({ expiresAt: PAST });
    await testDb('seat_holds').where({ bookingId: booking.id }).update({ expiresAt: PAST });

    const [confirmResult, expiryResult] = await Promise.all([
      bookingService.confirmPayment({
        bookingId: booking.id,
        paymentId: payment.paymentId,
        amount: booking.totalAmount,
      }),
      runBookingExpiryCycle({
        db: testDb,
        retryPendingRefunds: () => bookingService.retryPendingRefunds(),
        now: () => NOW,
      }),
    ]);

    expect(confirmResult.status).toBe('confirmed');
    expect(expiryResult.errors).toBe(0);

    const dbBooking = await testDb('bookings').where({ id: booking.id }).first();
    expect(dbBooking.status).toBe('confirmed');
    expect(await testDb('tickets').where({ bookingId: booking.id })).toHaveLength(2);
    expect(await testDb('seat_holds').where({ bookingId: booking.id })).toHaveLength(0);
    expect(paymentClient.refundPayment).not.toHaveBeenCalled();
  });
});
