import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import knex from 'knex';
import config from '../../knexfile.js';
import { up as upCinemas } from '../../migrations/001_cinemas.js';
import { up as upUsers } from '../../migrations/002_users.js';
import { up as upCatalog } from '../../migrations/003_catalog.js';
import { up as upBooking } from '../../migrations/004_booking.js';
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
  schema = `booking_pay_${randomUUID().replaceAll('-', '')}`;
  await adminDb.schema.createSchema(schema);

  testDb = knex({
    ...config.test,
    searchPath: [schema, 'public'],
    pool: { ...config.test.pool, min: 1, max: 4 },
    connection: { ...config.test.connection, connectionString },
  });

  await upCinemas(testDb);
  await upUsers(testDb);
  await upCatalog(testDb);
  await upBooking(testDb);
}

async function insert(table, values) {
  const [row] = await testDb(table).insert(values).returning('*');
  return row;
}

async function createBookingFixture(paymentClientOverrides = {}, nowFn = () => NOW) {
  const cinema = await insert('cinemas', { name: `Rạp ${randomUUID()}` });
  const room = await insert('rooms', { cinemaId: cinema.id, name: 'Phòng 1' });
  const seat1 = await insert('seats', {
    roomId: room.id,
    rowLabel: 'A',
    seatNumber: 1,
    type: 'standard',
    colSpan: 1,
  });
  const seat2 = await insert('seats', {
    roomId: room.id,
    rowLabel: 'A',
    seatNumber: 2,
    type: 'standard',
    colSpan: 1,
  });

  const movie = await insert('movies', {
    title: 'Phim Thanh Toán',
    titleSearch: 'phim thanh toan',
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
  const otherUser = await insert('users', {
    email: `other-${randomUUID()}@example.com`,
    passwordHash: 'hash',
    fullName: 'Khách 2',
    role: 'customer',
    status: 'active',
  });

  const paymentClient = {
    createPayment: vi.fn().mockImplementation(async ({ bookingId, amount, currency }) => ({
      data: {
        paymentId: randomUUID(),
        bookingId,
        amount,
        currency,
        status: 'pending',
      },
    })),
    simulatePayment: vi.fn().mockResolvedValue({
      data: { status: 'pending' },
    }),
    ...paymentClientOverrides,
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
    now: nowFn,
  });

  const bookingService = createBookingService({
    db: testDb,
    getPriceMap: async () => DEFAULT_PRICES,
    paymentClient,
    now: nowFn,
  });

  const actor = { type: 'user', userId: user.id };
  const hold = await holdService.createHold({
    showtimeId: showtime.id,
    seatIds: [seat1.id, seat2.id],
    actor,
  });
  const { booking } = await bookingService.createBooking({
    holdId: hold.holdId,
    contact: CONTACT,
    combos: [],
    actor,
  });

  return {
    booking,
    actor,
    otherActor: { type: 'user', userId: otherUser.id },
    paymentClient,
    bookingService,
    holdService,
    showtime,
    seats: [seat1, seat2],
  };
}

describe('bookingService payments (3.5c)', () => {
  it('createPayment tạo payment mới ngoài transaction và lưu booking_payments', async () => {
    await setupIsolatedPool();
    const { booking, actor, paymentClient, bookingService } = await createBookingFixture();
    const txSpy = vi.spyOn(testDb, 'transaction');

    const result = await bookingService.createPayment({
      bookingId: booking.id,
      actor,
      requestId: 'req-pay-1',
    });

    expect(txSpy).not.toHaveBeenCalled();
    expect(result.created).toBe(true);
    expect(result.payment.status).toBe('pending');
    expect(result.payment.paymentId).toBeTruthy();
    expect(paymentClient.createPayment).toHaveBeenCalledTimes(1);
    expect(paymentClient.createPayment).toHaveBeenCalledWith({
      bookingId: booking.id,
      amount: booking.totalAmount,
      requestId: 'req-pay-1',
    });

    const rows = await testDb('booking_payments').where({ bookingId: booking.id });
    expect(rows).toHaveLength(1);
    expect(rows[0].paymentId).toBe(result.payment.paymentId);
    expect(rows[0].status).toBe('pending');
    expect(Number(rows[0].amount)).toBe(booking.totalAmount);
  });

  it('createPayment tái dùng payment pending sẵn có và hỗ trợ guest', async () => {
    await setupIsolatedPool();
    const { showtime, seats, paymentClient, bookingService, holdService } =
      await createBookingFixture();

    const guestToken = 'guest-secret-token-for-pay';
    const guestActor = { type: 'guest', guestTokenHash: hashOpaqueToken(guestToken) };
    const otherShowtime = await insert('showtimes', {
      movieId: showtime.movieId,
      roomId: showtime.roomId,
      startsAt: new Date('2026-12-26T15:00:00Z'),
      endsAt: new Date('2026-12-26T17:00:00Z'),
      blockedUntil: new Date('2026-12-26T17:15:00Z'),
      format: '2D',
      languageMode: 'subtitled',
      status: 'on_sale',
    });
    const hold = await holdService.createHold({
      showtimeId: otherShowtime.id,
      seatIds: [seats[0].id, seats[1].id],
      actor: guestActor,
    });
    const { booking } = await bookingService.createBooking({
      holdId: hold.holdId,
      contact: CONTACT,
      combos: [],
      actor: guestActor,
    });

    const first = await bookingService.createPayment({ bookingId: booking.id, actor: guestActor });
    const second = await bookingService.createPayment({ bookingId: booking.id, actor: guestActor });

    expect(first.created).toBe(true);
    expect(second.created).toBe(false);
    expect(second.payment).toEqual(first.payment);
    expect(paymentClient.createPayment).toHaveBeenCalledTimes(1);
  });

  it('createPayment trả 401 khi thiếu actor, 404 khi sai chủ hoặc không tồn tại', async () => {
    await setupIsolatedPool();
    const { booking, otherActor, paymentClient, bookingService } = await createBookingFixture();

    await expect(
      bookingService.createPayment({ bookingId: booking.id, actor: null }),
    ).rejects.toMatchObject({ code: 'UNAUTHENTICATED', status: 401 });

    await expect(
      bookingService.createPayment({ bookingId: booking.id, actor: otherActor }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });

    await expect(
      bookingService.createPayment({ bookingId: randomUUID(), actor: otherActor }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });

    expect(paymentClient.createPayment).not.toHaveBeenCalled();
  });

  it('createPayment trả 409 khi không còn pending_payment hoặc đã hết hạn', async () => {
    await setupIsolatedPool();
    const { booking, actor, paymentClient, bookingService } = await createBookingFixture();

    await testDb('bookings').where({ id: booking.id }).update({ status: 'confirmed' });
    await expect(
      bookingService.createPayment({ bookingId: booking.id, actor }),
    ).rejects.toMatchObject({ code: 'INVALID_STATE', status: 409 });

    await testDb('bookings')
      .where({ id: booking.id })
      .update({ status: 'pending_payment', expiresAt: new Date(NOW.getTime() - 1000) });
    await expect(
      bookingService.createPayment({ bookingId: booking.id, actor }),
    ).rejects.toMatchObject({ code: 'HOLD_EXPIRED', status: 409 });

    expect(paymentClient.createPayment).not.toHaveBeenCalled();
  });

  it('createPayment lỗi/timeout từ Payment trả lỗi sạch, không lộ chi tiết và không tự retry', async () => {
    await setupIsolatedPool();
    const secretMsg = 'ECONNREFUSED http://internal-payment:3002 secret-api-key';
    const { booking, actor, paymentClient, bookingService } = await createBookingFixture({
      createPayment: vi.fn().mockRejectedValue(new Error(secretMsg)),
    });

    await expect(
      bookingService.createPayment({ bookingId: booking.id, actor }),
    ).rejects.toMatchObject({
      code: 'INTERNAL_ERROR',
      status: 502,
      details: [],
    });

    try {
      await bookingService.createPayment({ bookingId: booking.id, actor });
    } catch (err) {
      expect(err.message).not.toContain('internal-payment');
      expect(err.message).not.toContain('secret-api-key');
      expect(err.message).not.toContain('ECONNREFUSED');
    }

    // 2 lần gọi từ test -> client được gọi đúng 2 lần (mỗi lần không tự retry).
    expect(paymentClient.createPayment).toHaveBeenCalledTimes(2);
    const rows = await testDb('booking_payments').where({ bookingId: booking.id });
    expect(rows).toHaveLength(0);
  });

  it('createPayment trả lỗi sạch nếu Payment trả payload thiếu paymentId', async () => {
    await setupIsolatedPool();
    const { booking, actor, bookingService } = await createBookingFixture({
      createPayment: vi.fn().mockResolvedValue({ data: {} }),
    });

    await expect(
      bookingService.createPayment({ bookingId: booking.id, actor }),
    ).rejects.toMatchObject({ code: 'INTERNAL_ERROR', status: 502, details: [] });
  });

  it('hai createPayment song song (ngoài transaction) cùng gọi Payment và cùng lưu 2 dòng pending', async () => {
    await setupIsolatedPool();

    let releaseBoth;
    const bothEntered = new Promise((resolve) => {
      let count = 0;
      releaseBoth = () => {
        count += 1;
        if (count === 2) resolve();
      };
    });

    const slowCreate = vi.fn().mockImplementation(async ({ bookingId, amount, currency }) => {
      releaseBoth();
      await bothEntered;
      return {
        data: {
          paymentId: randomUUID(),
          bookingId,
          amount,
          currency,
          status: 'pending',
        },
      };
    });

    const { booking, actor, paymentClient, bookingService } = await createBookingFixture({
      createPayment: slowCreate,
    });

    const [first, second] = await Promise.all([
      bookingService.createPayment({ bookingId: booking.id, actor }),
      bookingService.createPayment({ bookingId: booking.id, actor }),
    ]);

    // Hành vi thực tế do không giữ transaction qua HTTP và bảng booking_payments không có unique(booking_id) WHERE status='pending':
    // cả 2 đều qua Pha 1, cùng gọi createPayment và cùng ghi 1 dòng pending riêng.
    expect(paymentClient.createPayment).toHaveBeenCalledTimes(2);
    expect(first.created).toBe(true);
    expect(second.created).toBe(true);
    expect(first.payment.paymentId).not.toBe(second.payment.paymentId);

    const rows = await testDb('booking_payments').where({ bookingId: booking.id });
    expect(rows).toHaveLength(2);
    expect(rows.every((row) => row.status === 'pending')).toBe(true);

    // Lần gọi thứ 3 sau khi commit sẽ tái dùng 1 payment pending hiện có.
    const third = await bookingService.createPayment({ bookingId: booking.id, actor });
    expect(third.created).toBe(false);
    expect(paymentClient.createPayment).toHaveBeenCalledTimes(2);
  });

  it('simulatePayment gọi client ngoài transaction và giữ status pending', async () => {
    await setupIsolatedPool();
    const { booking, actor, paymentClient, bookingService } = await createBookingFixture();
    const { payment } = await bookingService.createPayment({ bookingId: booking.id, actor });
    const txSpy = vi.spyOn(testDb, 'transaction');

    const result = await bookingService.simulatePayment({
      bookingId: booking.id,
      paymentId: payment.paymentId,
      outcome: 'success',
      actor,
    });

    expect(txSpy).not.toHaveBeenCalled();
    expect(result).toEqual({ paymentId: payment.paymentId, status: 'pending' });
    expect(paymentClient.simulatePayment).toHaveBeenCalledTimes(1);
    expect(paymentClient.simulatePayment).toHaveBeenCalledWith(payment.paymentId, {
      outcome: 'success',
    });
  });

  it('simulatePayment trả 404 sai chủ/sai payment, 409 hết hạn/sai trạng thái, lỗi Payment sạch', async () => {
    await setupIsolatedPool();
    const { booking, actor, otherActor, paymentClient, bookingService } =
      await createBookingFixture();
    const { payment } = await bookingService.createPayment({ bookingId: booking.id, actor });

    // Sai chủ
    await expect(
      bookingService.simulatePayment({
        bookingId: booking.id,
        paymentId: payment.paymentId,
        outcome: 'success',
        actor: otherActor,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });

    // Payment không thuộc booking
    await expect(
      bookingService.simulatePayment({
        bookingId: booking.id,
        paymentId: randomUUID(),
        outcome: 'success',
        actor,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND', status: 404 });

    // Booking không còn pending_payment
    await testDb('bookings').where({ id: booking.id }).update({ status: 'confirmed' });
    await expect(
      bookingService.simulatePayment({
        bookingId: booking.id,
        paymentId: payment.paymentId,
        outcome: 'success',
        actor,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_STATE', status: 409 });

    // Booking hết hạn
    await testDb('bookings')
      .where({ id: booking.id })
      .update({ status: 'pending_payment', expiresAt: new Date(NOW.getTime() - 1000) });
    await expect(
      bookingService.simulatePayment({
        bookingId: booking.id,
        paymentId: payment.paymentId,
        outcome: 'failed',
        actor,
      }),
    ).rejects.toMatchObject({ code: 'HOLD_EXPIRED', status: 409 });

    // Khôi phục hạn để test lỗi từ Payment client
    await testDb('bookings')
      .where({ id: booking.id })
      .update({ expiresAt: new Date(NOW.getTime() + 600_000) });

    const conflictErr = new Error('payment already processed secret');
    conflictErr.status = 409;
    paymentClient.simulatePayment.mockRejectedValueOnce(conflictErr);
    await expect(
      bookingService.simulatePayment({
        bookingId: booking.id,
        paymentId: payment.paymentId,
        outcome: 'success',
        actor,
      }),
    ).rejects.toMatchObject({ code: 'INVALID_STATE', status: 409 });

    paymentClient.simulatePayment.mockRejectedValueOnce(new Error('timeout internal-payment:3002'));
    await expect(
      bookingService.simulatePayment({
        bookingId: booking.id,
        paymentId: payment.paymentId,
        outcome: 'success',
        actor,
      }),
    ).rejects.toMatchObject({ code: 'INTERNAL_ERROR', status: 502, details: [] });
  });
});
