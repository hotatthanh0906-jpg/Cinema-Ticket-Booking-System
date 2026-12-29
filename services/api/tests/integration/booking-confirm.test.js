import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import knex from 'knex';
import { z } from 'zod';
import config from '../../knexfile.js';
import { up as upCinemas } from '../../migrations/001_cinemas.js';
import { up as upUsers } from '../../migrations/002_users.js';
import { up as upCatalog } from '../../migrations/003_catalog.js';
import { up as upBooking } from '../../migrations/004_booking.js';
import { up as upBookingConfirmedPayment } from '../../migrations/006_booking_confirmed_payment.js';
import { up as upBookingPaymentInitiating } from '../../migrations/007_booking_payment_initiating.js';
import { up as upBookingRefundDue } from '../../migrations/008_booking_refund_due.js';
import { createBookingService } from '../../src/modules/booking/booking.service.js';
import { createSeatHoldService } from '../../src/modules/booking/seat-hold.service.js';

const NOW = new Date('2026-12-25T12:00:00.000Z');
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
  schema = `booking_confirm_${randomUUID().replaceAll('-', '')}`;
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

async function createBaseFixture({
  paymentClientOverrides = {},
  notificationClientOverrides = {},
  loggerOverrides = {},
} = {}) {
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
    title: 'Phim Xác Nhận',
    titleSearch: 'phim xac nhan',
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

  const paymentClient = {
    createPayment: vi.fn().mockImplementation(async ({ bookingId, amount, currency }) => ({
      data: { paymentId: randomUUID(), bookingId, amount, currency, status: 'pending' },
    })),
    simulatePayment: vi.fn().mockResolvedValue({ data: { status: 'pending' } }),
    refundPayment: vi.fn().mockResolvedValue({ data: { status: 'refunded' } }),
    ...paymentClientOverrides,
  };

  const notificationClient = {
    sendBookingConfirmation: vi.fn().mockResolvedValue({ data: { queued: true } }),
    ...notificationClientOverrides,
  };

  const logger = {
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    ...loggerOverrides,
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
    now: () => NOW,
  });

  const bookingService = createBookingService({
    db: testDb,
    getPriceMap: async () => DEFAULT_PRICES,
    paymentClient,
    notificationClient,
    logger,
    now: () => NOW,
  });

  const actor1 = { type: 'user', userId: user1.id };
  const actor2 = { type: 'user', userId: user2.id };
  const hold = await holdService.createHold({
    showtimeId: showtime.id,
    seatIds: [seats[0].id, seats[1].id],
    actor: actor1,
  });
  const { booking } = await bookingService.createBooking({
    holdId: hold.holdId,
    contact: CONTACT,
    combos: [],
    actor: actor1,
  });
  const { payment } = await bookingService.createPayment({
    bookingId: booking.id,
    actor: actor1,
  });

  return {
    booking,
    payment,
    actor1,
    actor2,
    hold,
    showtime,
    seats,
    paymentClient,
    notificationClient,
    logger,
    holdService,
    bookingService,
  };
}

describe('bookingService confirm, fail, refund and retryPendingRefunds (3.5d)', () => {
  it('xác nhận thành công: chuyển confirmed, tạo vé, xóa hold, gửi email sau commit', async () => {
    await setupIsolatedPool();
    let seenStatusDuringEmail = null;
    const { booking, payment, notificationClient, paymentClient, bookingService } =
      await createBaseFixture({
        notificationClientOverrides: {
          sendBookingConfirmation: vi.fn().mockImplementation(async () => {
            const row = await testDb('bookings').where({ id: booking.id }).first();
            seenStatusDuringEmail = row.status;
          }),
        },
      });

    const result = await bookingService.confirmPayment({
      bookingId: booking.id,
      paymentId: payment.paymentId,
      amount: booking.totalAmount,
    });

    expect(result.status).toBe('confirmed');
    expect(seenStatusDuringEmail).toBe('confirmed');
    expect(paymentClient.refundPayment).not.toHaveBeenCalled();
    expect(notificationClient.sendBookingConfirmation).toHaveBeenCalledTimes(1);

    const dbBooking = await testDb('bookings').where({ id: booking.id }).first();
    expect(dbBooking.status).toBe('confirmed');
    expect(dbBooking.confirmedAt).toBeTruthy();

    const dbPayment = await testDb('booking_payments')
      .where({ paymentId: payment.paymentId })
      .first();
    expect(dbPayment.status).toBe('succeeded');

    const tickets = await testDb('tickets').where({ bookingId: booking.id });
    expect(tickets).toHaveLength(2);
    expect(tickets.every((t) => t.status === 'valid' && t.ticketCode.length === 20)).toBe(true);

    const holds = await testDb('seat_holds').where({ bookingId: booking.id });
    expect(holds).toHaveLength(0);
  });

  it('lỗi gửi email xác nhận không làm hỏng booking đã confirmed và có log an toàn', async () => {
    await setupIsolatedPool();
    const { booking, payment, logger, bookingService } = await createBaseFixture({
      notificationClientOverrides: {
        sendBookingConfirmation: vi.fn().mockRejectedValue(new Error('SMTP secret-pass failed')),
      },
    });

    const result = await bookingService.confirmPayment({
      bookingId: booking.id,
      paymentId: payment.paymentId,
      amount: booking.totalAmount,
    });

    expect(result.status).toBe('confirmed');
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain('secret-pass');
  });

  it('gọi trùng và song song cùng paymentId chỉ tạo đúng 1 bộ vé', async () => {
    await setupIsolatedPool();
    const { booking, payment, notificationClient, bookingService } = await createBaseFixture();

    const [r1, r2, r3] = await Promise.all([
      bookingService.confirmPayment({
        bookingId: booking.id,
        paymentId: payment.paymentId,
        amount: booking.totalAmount,
      }),
      bookingService.confirmPayment({
        bookingId: booking.id,
        paymentId: payment.paymentId,
        amount: booking.totalAmount,
      }),
      bookingService.confirmPayment({
        bookingId: booking.id,
        paymentId: payment.paymentId,
        amount: booking.totalAmount,
      }),
    ]);

    const statuses = [r1.status, r2.status, r3.status];
    expect(statuses.filter((s) => s === 'confirmed')).toHaveLength(1);
    expect(statuses.filter((s) => s === 'already_processed')).toHaveLength(2);

    const tickets = await testDb('tickets').where({ bookingId: booking.id });
    expect(tickets).toHaveLength(2);
    expect(notificationClient.sendBookingConfirmation).toHaveBeenCalledTimes(1);
  });

  it('webhook đến trễ khi booking expired nhưng ghế còn trống vẫn xác nhận và tạo vé', async () => {
    await setupIsolatedPool();
    const { booking, payment, paymentClient, notificationClient, bookingService } =
      await createBaseFixture();

    await testDb('bookings').where({ id: booking.id }).update({ status: 'expired' });
    await testDb('seat_holds').where({ bookingId: booking.id }).del();

    const result = await bookingService.confirmPayment({
      bookingId: booking.id,
      paymentId: payment.paymentId,
      amount: booking.totalAmount,
    });

    expect(result.status).toBe('confirmed');
    expect(paymentClient.refundPayment).not.toHaveBeenCalled();
    expect(notificationClient.sendBookingConfirmation).toHaveBeenCalledTimes(1);

    const tickets = await testDb('tickets').where({ bookingId: booking.id });
    expect(tickets).toHaveLength(2);
  });

  it('webhook đến trễ khi booking expired và ghế đã mất: ghi payment succeeded, không tạo vé, hoàn tiền', async () => {
    await setupIsolatedPool();
    const {
      booking,
      payment,
      actor2,
      showtime,
      seats,
      paymentClient,
      holdService,
      bookingService,
    } = await createBaseFixture();

    await testDb('bookings').where({ id: booking.id }).update({ status: 'expired' });
    await testDb('seat_holds').where({ bookingId: booking.id }).del();

    // Khách 2 đã giữ lại ghế 0, 1.
    await holdService.createHold({
      showtimeId: showtime.id,
      seatIds: [seats[0].id, seats[1].id],
      actor: actor2,
    });

    const result = await bookingService.confirmPayment({
      bookingId: booking.id,
      paymentId: payment.paymentId,
      amount: booking.totalAmount,
    });

    expect(result.status).toBe('seat_lost');
    const dbPayment = await testDb('booking_payments')
      .where({ paymentId: payment.paymentId })
      .first();
    expect(dbPayment.status).toBe('succeeded');
    expect(await testDb('tickets').where({ bookingId: booking.id })).toHaveLength(0);
    expect(paymentClient.refundPayment).toHaveBeenCalledTimes(1);
    expect(paymentClient.refundPayment).toHaveBeenCalledWith(payment.paymentId, {
      amount: booking.totalAmount,
    });
  });

  it('booking cancelled hoặc suất đã hủy nhận succeeded: ghi succeeded, không tạo vé, hoàn tiền', async () => {
    await setupIsolatedPool();
    const { booking, payment, showtime, paymentClient, bookingService } = await createBaseFixture();

    await testDb('bookings').where({ id: booking.id }).update({ status: 'cancelled' });
    const cancelledResult = await bookingService.confirmPayment({
      bookingId: booking.id,
      paymentId: payment.paymentId,
      amount: booking.totalAmount,
    });
    expect(cancelledResult.status).toBe('booking_cancelled');
    expect(paymentClient.refundPayment).toHaveBeenCalledTimes(1);
    expect(await testDb('tickets').where({ bookingId: booking.id })).toHaveLength(0);

    // Kịch bản suất đã hủy với payment mới trên booking pending_payment.
    const payment2Id = randomUUID();
    await testDb('bookings').where({ id: booking.id }).update({ status: 'pending_payment' });
    await testDb('showtimes').where({ id: showtime.id }).update({ status: 'cancelled' });
    const showtimeCancelledResult = await bookingService.confirmPayment({
      bookingId: booking.id,
      paymentId: payment2Id,
      amount: booking.totalAmount,
    });
    expect(showtimeCancelledResult.status).toBe('showtime_cancelled');
    expect(paymentClient.refundPayment).toHaveBeenCalledTimes(2);
    const dbBooking = await testDb('bookings').where({ id: booking.id }).first();
    expect(dbBooking.status).toBe('expired');
    const dbPayment2 = await testDb('booking_payments').where({ paymentId: payment2Id }).first();
    expect(dbPayment2.status).toBe('succeeded');
  });

  it('sai số tiền không xác nhận đặt chỗ, không tạo vé và có log lỗi', async () => {
    await setupIsolatedPool();
    const { booking, payment, logger, paymentClient, bookingService } = await createBaseFixture();

    const result = await bookingService.confirmPayment({
      bookingId: booking.id,
      paymentId: payment.paymentId,
      amount: booking.totalAmount - 1000,
    });

    expect(result.status).toBe('amount_mismatch');
    expect(logger.error).toHaveBeenCalledTimes(1);
    expect(paymentClient.refundPayment).not.toHaveBeenCalled();

    const dbBooking = await testDb('bookings').where({ id: booking.id }).first();
    expect(dbBooking.status).toBe('pending_payment');
    expect(await testDb('tickets').where({ bookingId: booking.id })).toHaveLength(0);
  });

  it('markPaymentFailed không ghi đè succeeded và giữ booking pending_payment khi còn pending', async () => {
    await setupIsolatedPool();
    const { booking, payment, bookingService } = await createBaseFixture();

    const failPending = await bookingService.markPaymentFailed({
      bookingId: booking.id,
      paymentId: payment.paymentId,
    });
    expect(failPending).toEqual({ updated: true });
    expect((await testDb('bookings').where({ id: booking.id }).first()).status).toBe(
      'pending_payment',
    );
    expect(
      (await testDb('booking_payments').where({ paymentId: payment.paymentId }).first()).status,
    ).toBe('failed');

    // Payment mới confirm thành công rồi bị gửi failed sau đó.
    const { payment: payment2 } = await bookingService.createPayment({
      bookingId: booking.id,
      actor: {
        type: 'user',
        userId: (await testDb('bookings').where({ id: booking.id }).first()).userId,
      },
    });
    await bookingService.confirmPayment({
      bookingId: booking.id,
      paymentId: payment2.paymentId,
      amount: booking.totalAmount,
    });

    const failAfterSuccess = await bookingService.markPaymentFailed({
      bookingId: booking.id,
      paymentId: payment2.paymentId,
    });
    expect(failAfterSuccess).toEqual({ updated: false });
    expect(
      (await testDb('booking_payments').where({ paymentId: payment2.paymentId }).first()).status,
    ).toBe('succeeded');
  });

  it('hai payment cùng thành công: giữ 1 bộ vé, hoàn payment thừa và markRefunded không cộng refund_amount', async () => {
    await setupIsolatedPool();
    const { booking, payment, paymentClient, bookingService } = await createBaseFixture();

    const payment2Id = randomUUID();
    // Với migration 007 (uq_booking_payments_open), payment thứ 2 đến từ lần thử cũ đã `failed`
    // hoặc webhook đến sau khi đã có 1 dòng `pending`.
    await testDb('booking_payments').insert({
      bookingId: booking.id,
      paymentId: payment2Id,
      amount: booking.totalAmount,
      status: 'failed',
    });

    const [r1, r2] = await Promise.all([
      bookingService.confirmPayment({
        bookingId: booking.id,
        paymentId: payment.paymentId,
        amount: booking.totalAmount,
      }),
      bookingService.confirmPayment({
        bookingId: booking.id,
        paymentId: payment2Id,
        amount: booking.totalAmount,
      }),
    ]);

    const statuses = [r1.status, r2.status];
    expect(statuses.filter((s) => s === 'confirmed')).toHaveLength(1);
    expect(statuses.filter((s) => s === 'already_confirmed')).toHaveLength(1);

    const excessPaymentId = r1.status === 'already_confirmed' ? payment.paymentId : payment2Id;
    expect(paymentClient.refundPayment).toHaveBeenCalledTimes(1);
    expect(paymentClient.refundPayment).toHaveBeenCalledWith(excessPaymentId, {
      amount: booking.totalAmount,
    });

    // markRefunded cho payment thừa trên booking confirmed -> KHÔNG cộng refund_amount.
    const refundExcess = await bookingService.markRefunded({
      bookingId: booking.id,
      paymentId: excessPaymentId,
    });
    expect(refundExcess).toEqual({ status: 'refunded', refundAdded: 0 });
    expect(Number((await testDb('bookings').where({ id: booking.id }).first()).refundAmount)).toBe(
      0,
    );
  });

  it('hoàn tiền lỗi rồi chạy lại retryPendingRefunds; một lỗi không chặn các dòng còn lại; markRefunded idempotent', async () => {
    await setupIsolatedPool();
    const {
      booking,
      payment,
      actor2,
      showtime,
      seats,
      paymentClient,
      holdService,
      bookingService,
    } = await createBaseFixture();

    // Booking 1: cancelled nhưng có 1 payment succeeded chưa refund.
    await testDb('bookings').where({ id: booking.id }).update({ status: 'cancelled' });
    await testDb('booking_payments')
      .where({ paymentId: payment.paymentId })
      .update({ status: 'succeeded' });

    // Booking 2: confirmed có 2 payment succeeded (p2a sớm hơn p2b).
    const hold2 = await holdService.createHold({
      showtimeId: showtime.id,
      seatIds: [seats[2].id, seats[3].id],
      actor: actor2,
    });
    const { booking: booking2 } = await bookingService.createBooking({
      holdId: hold2.holdId,
      contact: CONTACT,
      combos: [],
      actor: actor2,
    });
    const p2a = randomUUID();
    const p2b = randomUUID();
    await testDb('bookings')
      .where({ id: booking2.id })
      .update({
        status: 'confirmed',
        confirmedAt: new Date('2026-12-25T12:01:00Z'),
        confirmedPaymentId: p2a,
      });
    await testDb('booking_payments').insert([
      {
        bookingId: booking2.id,
        paymentId: p2a,
        amount: booking2.totalAmount,
        status: 'succeeded',
        updatedAt: new Date('2026-12-25T12:01:00Z'),
      },
      {
        bookingId: booking2.id,
        paymentId: p2b,
        amount: booking2.totalAmount,
        status: 'succeeded',
        updatedAt: new Date('2026-12-25T12:02:00Z'),
      },
    ]);

    // Lần 1: payment 1 lỗi, p2b thành công (không bị chặn).
    paymentClient.refundPayment.mockImplementation(async (id) => {
      if (id === payment.paymentId) {
        throw new Error('temporary network failure');
      }
      return { data: { status: 'refunded' } };
    });

    const firstRun = await bookingService.retryPendingRefunds();
    expect(firstRun).toEqual({ attempted: 2, succeeded: 1, failed: 1 });
    expect(paymentClient.refundPayment).toHaveBeenCalledWith(p2b, { amount: booking2.totalAmount });
    expect(paymentClient.refundPayment).not.toHaveBeenCalledWith(p2a, expect.anything());

    // Đánh dấu p2b đã refunded -> lần 2 chỉ còn retry payment 1 và thành công.
    await bookingService.markRefunded({ bookingId: booking2.id, paymentId: p2b });
    paymentClient.refundPayment.mockResolvedValue({ data: { status: 'refunded' } });

    const secondRun = await bookingService.retryPendingRefunds();
    expect(secondRun).toEqual({ attempted: 1, succeeded: 1, failed: 0 });

    // markRefunded gọi trùng trên booking cancelled không cộng refund_amount 2 lần.
    const r1 = await bookingService.markRefunded({
      bookingId: booking.id,
      paymentId: payment.paymentId,
    });
    const r2 = await bookingService.markRefunded({
      bookingId: booking.id,
      paymentId: payment.paymentId,
    });
    expect(r1).toEqual({ status: 'refunded', refundAdded: booking.totalAmount });
    expect(r2).toEqual({ status: 'already_refunded', refundAdded: 0 });
    expect(Number((await testDb('bookings').where({ id: booking.id }).first()).refundAmount)).toBe(
      booking.totalAmount,
    );
  });

  it('confirmPayment song song với createHold trên cùng ghế không deadlock và nhất quán', async () => {
    await setupIsolatedPool();
    const {
      booking,
      payment,
      actor2,
      showtime,
      seats,
      paymentClient,
      holdService,
      bookingService,
    } = await createBaseFixture();

    // Booking vừa hết hạn và hold cũ chưa bị xóa (để cả confirmPayment lẫn createHold đều có thể chạy).
    await testDb('bookings').where({ id: booking.id }).update({ status: 'expired' });
    await testDb('seat_holds').where({ bookingId: booking.id }).del();

    const [confirmResult, holdResult] = await Promise.allSettled([
      bookingService.confirmPayment({
        bookingId: booking.id,
        paymentId: payment.paymentId,
        amount: booking.totalAmount,
      }),
      holdService.createHold({
        showtimeId: showtime.id,
        seatIds: [seats[0].id, seats[1].id],
        actor: actor2,
      }),
    ]);

    expect(confirmResult.status).toBe('fulfilled');

    if (confirmResult.value.status === 'confirmed') {
      expect(holdResult.status).toBe('rejected');
      expect(holdResult.reason.code).toBe('SEAT_UNAVAILABLE');
      expect(await testDb('tickets').where({ bookingId: booking.id })).toHaveLength(2);
      expect(paymentClient.refundPayment).not.toHaveBeenCalled();
    } else {
      expect(confirmResult.value.status).toBe('seat_lost');
      expect(holdResult.status).toBe('fulfilled');
      expect(await testDb('tickets').where({ bookingId: booking.id })).toHaveLength(0);
      expect(paymentClient.refundPayment).toHaveBeenCalledTimes(1);
    }
  });

  it('createPayment và simulatePayment log nguyên nhân an toàn khi gặp lỗi', async () => {
    await setupIsolatedPool();
    const { booking, payment, actor1, paymentClient, logger, bookingService } =
      await createBaseFixture();

    await testDb('booking_payments')
      .where({ paymentId: payment.paymentId })
      .update({ status: 'failed' });

    const secretErr = new Error('timeout http://internal:3002 secret-token');
    secretErr.code = 'ETIMEDOUT';
    paymentClient.createPayment.mockRejectedValueOnce(secretErr);

    await expect(
      bookingService.createPayment({ bookingId: booking.id, actor: actor1 }),
    ).rejects.toMatchObject({ code: 'INTERNAL_ERROR', status: 502 });
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({ bookingId: booking.id, errorCode: 'ETIMEDOUT' }),
      expect.any(String),
    );
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain('secret-token');

    logger.error.mockClear();
    const simErr = new Error('upstream secret-token');
    simErr.status = 500;
    paymentClient.simulatePayment.mockRejectedValueOnce(simErr);

    await expect(
      bookingService.simulatePayment({
        bookingId: booking.id,
        paymentId: payment.paymentId,
        outcome: 'success',
        actor: actor1,
      }),
    ).rejects.toMatchObject({ code: 'INTERNAL_ERROR', status: 502 });
    expect(logger.error).toHaveBeenCalledWith(
      expect.objectContaining({
        bookingId: booking.id,
        paymentId: payment.paymentId,
        outcome: 'success',
        errorStatus: 500,
      }),
      expect.any(String),
    );
    expect(JSON.stringify(logger.error.mock.calls)).not.toContain('secret-token');
  });

  it('retryPendingRefunds không tự hoàn tiền vé đã confirmed rồi cancelled; nếu có payment thừa thì chỉ hoàn cái thừa', async () => {
    await setupIsolatedPool();
    const {
      booking,
      payment,
      actor2,
      showtime,
      seats,
      paymentClient,
      holdService,
      bookingService,
    } = await createBaseFixture();

    // Booking 1: đã confirmed (confirmed_at NOT NULL) rồi khách hủy (cancelled) với đúng 1 payment succeeded.
    await testDb('bookings')
      .where({ id: booking.id })
      .update({
        status: 'cancelled',
        confirmedAt: new Date('2026-12-25T12:00:30Z'),
        cancelledAt: new Date('2026-12-25T12:05:00Z'),
      });
    await testDb('booking_payments')
      .where({ paymentId: payment.paymentId })
      .update({ status: 'succeeded', updatedAt: new Date('2026-12-25T12:00:30Z') });

    const singlePaymentRun = await bookingService.retryPendingRefunds();
    expect(singlePaymentRun).toEqual({ attempted: 0, succeeded: 0, failed: 0 });
    expect(paymentClient.refundPayment).not.toHaveBeenCalled();

    // Booking 2: đã confirmed (confirmed_at NOT NULL) rồi cancelled, có 2 payment succeeded (p2a sớm hơn p2b).
    const hold2 = await holdService.createHold({
      showtimeId: showtime.id,
      seatIds: [seats[2].id, seats[3].id],
      actor: actor2,
    });
    const { booking: booking2 } = await bookingService.createBooking({
      holdId: hold2.holdId,
      contact: CONTACT,
      combos: [],
      actor: actor2,
    });
    const p2a = randomUUID();
    const p2b = randomUUID();
    await testDb('bookings')
      .where({ id: booking2.id })
      .update({
        status: 'cancelled',
        confirmedAt: new Date('2026-12-25T12:01:00Z'),
        cancelledAt: new Date('2026-12-25T12:06:00Z'),
        confirmedPaymentId: p2a,
      });
    await testDb('booking_payments').insert([
      {
        bookingId: booking2.id,
        paymentId: p2a,
        amount: booking2.totalAmount,
        status: 'succeeded',
        updatedAt: new Date('2026-12-25T12:01:00Z'),
      },
      {
        bookingId: booking2.id,
        paymentId: p2b,
        amount: booking2.totalAmount,
        status: 'succeeded',
        updatedAt: new Date('2026-12-25T12:02:00Z'),
      },
    ]);

    const excessRun = await bookingService.retryPendingRefunds();
    expect(excessRun).toEqual({ attempted: 1, succeeded: 1, failed: 0 });
    expect(paymentClient.refundPayment).toHaveBeenCalledTimes(1);
    expect(paymentClient.refundPayment).toHaveBeenCalledWith(p2b, {
      amount: booking2.totalAmount,
    });
    expect(paymentClient.refundPayment).not.toHaveBeenCalledWith(p2a, expect.anything());
    expect(paymentClient.refundPayment).not.toHaveBeenCalledWith(
      payment.paymentId,
      expect.anything(),
    );
  });

  it('dựa vào confirmed_payment_id thay vì updated_at: P2 updated_at sớm hơn P1 nhưng P1 xác nhận thì chỉ hoàn P2', async () => {
    await setupIsolatedPool();
    const { booking, payment, paymentClient, bookingService } = await createBaseFixture();

    const p2Id = randomUUID();
    await testDb('booking_payments')
      .where({ paymentId: payment.paymentId })
      .update({ status: 'succeeded', updatedAt: new Date('2026-12-25T12:05:00Z') });
    await testDb('booking_payments').insert({
      bookingId: booking.id,
      paymentId: p2Id,
      amount: booking.totalAmount,
      status: 'succeeded',
      // Cố tình đặt updated_at của P2 SỚM HƠN P1.
      updatedAt: new Date('2026-12-25T12:01:00Z'),
    });
    await testDb('bookings')
      .where({ id: booking.id })
      .update({
        status: 'confirmed',
        confirmedAt: new Date('2026-12-25T12:05:00Z'),
        confirmedPaymentId: payment.paymentId,
      });

    const retryRes = await bookingService.retryPendingRefunds();
    expect(retryRes).toEqual({ attempted: 1, succeeded: 1, failed: 0 });
    expect(paymentClient.refundPayment).toHaveBeenCalledTimes(1);
    expect(paymentClient.refundPayment).toHaveBeenCalledWith(p2Id, {
      amount: booking.totalAmount,
    });
    expect(paymentClient.refundPayment).not.toHaveBeenCalledWith(
      payment.paymentId,
      expect.anything(),
    );

    // Booking có confirmed_at NOT NULL nhưng confirmed_payment_id NULL -> không tự hoàn bất kỳ payment nào.
    await testDb('bookings').where({ id: booking.id }).update({ confirmedPaymentId: null });
    paymentClient.refundPayment.mockClear();
    const nullIdRes = await bookingService.retryPendingRefunds();
    expect(nullIdRes).toEqual({ attempted: 0, succeeded: 0, failed: 0 });
    expect(paymentClient.refundPayment).not.toHaveBeenCalled();
  });

  it('payload gửi Notification khớp hợp đồng phẳng bookingConfirmationSchema (PR #54)', async () => {
    await setupIsolatedPool();
    const { booking, payment, notificationClient, bookingService } = await createBaseFixture();

    // Chép hợp đồng từ PR #54 (services/notification/src/modules/notifications/schema.js).
    const notificationContractSchema = z.object({
      to: z.string().trim().email(),
      booking: z.object({
        code: z.string().trim().min(1).max(200),
        movieTitle: z.string().trim().min(1).max(200),
        cinemaName: z.string().trim().min(1).max(200),
        roomName: z.string().trim().min(1).max(200),
        startsAt: z.string().datetime({ offset: true }),
        totalAmount: z.number().int().nonnegative(),
      }),
      tickets: z
        .array(
          z.object({
            ticketCode: z.string().trim().min(1).max(200),
            seatLabel: z.string().trim().min(1).max(200),
          }),
        )
        .min(1),
    });

    await bookingService.confirmPayment({
      bookingId: booking.id,
      paymentId: payment.paymentId,
      amount: booking.totalAmount,
    });

    expect(notificationClient.sendBookingConfirmation).toHaveBeenCalledTimes(1);
    const payload = notificationClient.sendBookingConfirmation.mock.calls[0][0];
    const parsed = notificationContractSchema.safeParse(payload);
    expect(parsed.success).toBe(true);
    expect(payload.booking.movieTitle).toBe('Phim Xác Nhận');
    expect(payload.booking.roomName).toBe('Phòng 1');
    expect(payload.booking.showtime).toBeUndefined();
    expect(payload.tickets).toHaveLength(2);
    expect(Object.keys(payload.tickets[0]).sort()).toEqual(['seatLabel', 'ticketCode']);
  });
});
