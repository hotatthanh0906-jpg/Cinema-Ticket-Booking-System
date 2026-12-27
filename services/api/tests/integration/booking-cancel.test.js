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
import { createBookingRepository } from '../../src/modules/booking/booking.repository.js';
import { createBookingService } from '../../src/modules/booking/booking.service.js';
import { createSeatHoldService } from '../../src/modules/booking/seat-hold.service.js';
import { hashOpaqueToken } from '../../src/utils/opaque-token.js';

const NOW = new Date('2026-12-25T10:00:00.000Z');
const FIVE_HOURS_LATER = new Date('2026-12-25T15:00:00.000Z');
const TWO_HOURS_LATER = new Date('2026-12-25T12:00:00.000Z');
const DEFAULT_PRICES = { standard: 100000, vip: 120000, couple: 220000 };

const CONTACT = {
  fullName: 'Nguyễn Văn An',
  email: 'nguyen@gmail.com',
  phone: '0901234567',
};

let adminDb;
let testDb;
let schema;

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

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
  schema = `booking_cancel_${randomUUID().replaceAll('-', '')}`;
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

async function createFixture({
  startsAt = FIVE_HOURS_LATER,
  nowFn = () => NOW,
  paymentClientOverrides = {},
  notificationClientOverrides = {},
  loggerOverrides = {},
} = {}) {
  const cinemaA = await insert('cinemas', { name: `Rạp A ${randomUUID()}` });
  const cinemaB = await insert('cinemas', { name: `Rạp B ${randomUUID()}` });
  const roomA = await insert('rooms', { cinemaId: cinemaA.id, name: 'Phòng A1' });
  const seat1 = await insert('seats', {
    roomId: roomA.id,
    rowLabel: 'A',
    seatNumber: 1,
    type: 'standard',
    colSpan: 1,
  });
  const seat2 = await insert('seats', {
    roomId: roomA.id,
    rowLabel: 'A',
    seatNumber: 2,
    type: 'standard',
    colSpan: 1,
  });
  const movie = await insert('movies', {
    title: 'Phim Test Hủy',
    titleSearch: 'phim test huy',
    durationMinutes: 100,
    ageRating: 'P',
    status: 'now_showing',
  });
  const endsAt = new Date(startsAt.getTime() + 100 * 60 * 1000);
  const blockedUntil = new Date(endsAt.getTime() + 15 * 60 * 1000);
  const showtime = await insert('showtimes', {
    movieId: movie.id,
    roomId: roomA.id,
    startsAt,
    endsAt,
    blockedUntil,
    format: '2D',
    languageMode: 'subtitled',
    status: 'on_sale',
  });

  const userA = await insert('users', {
    email: `user-a-${randomUUID()}@example.com`,
    passwordHash: 'hash',
    fullName: 'Customer A',
    role: 'customer',
    status: 'active',
  });
  const userB = await insert('users', {
    email: `user-b-${randomUUID()}@example.com`,
    passwordHash: 'hash',
    fullName: 'Customer B',
    role: 'customer',
    status: 'active',
  });
  const managerA = await insert('users', {
    email: `mgr-a-${randomUUID()}@example.com`,
    passwordHash: 'hash',
    fullName: 'Manager A',
    role: 'manager',
    cinemaId: cinemaA.id,
    status: 'active',
  });
  const managerB = await insert('users', {
    email: `mgr-b-${randomUUID()}@example.com`,
    passwordHash: 'hash',
    fullName: 'Manager B',
    role: 'manager',
    cinemaId: cinemaB.id,
    status: 'active',
  });
  const staffA = await insert('users', {
    email: `staff-a-${randomUUID()}@example.com`,
    passwordHash: 'hash',
    fullName: 'Staff A',
    role: 'staff',
    cinemaId: cinemaA.id,
    status: 'active',
  });
  const admin = await insert('users', {
    email: `admin-${randomUUID()}@example.com`,
    passwordHash: 'hash',
    fullName: 'Admin',
    role: 'admin',
    status: 'active',
  });

  const paymentClient = {
    createPayment: vi.fn().mockResolvedValue({ data: { paymentId: randomUUID() } }),
    simulatePayment: vi.fn().mockResolvedValue({ data: { status: 'pending' } }),
    refundPayment: vi.fn().mockResolvedValue({ data: { status: 'refunded' } }),
    ...paymentClientOverrides,
  };
  const notificationClient = {
    sendBookingConfirmation: vi.fn().mockResolvedValue({ ok: true }),
    sendBookingCancellation: vi.fn().mockResolvedValue({ ok: true }),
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
      roomId: roomA.id,
      cinemaId: cinemaA.id,
      startsAt,
      endsAt,
      format: '2D',
      status: 'on_sale',
    }),
    getPriceMap: async () => DEFAULT_PRICES,
    now: nowFn,
  });
  const bookingService = createBookingService({
    db: testDb,
    getPriceMap: async () => DEFAULT_PRICES,
    paymentClient,
    notificationClient,
    logger,
    now: nowFn,
  });

  const actorUserA = { type: 'user', userId: userA.id, role: 'customer', cinemaId: null };
  const actorUserB = { type: 'user', userId: userB.id, role: 'customer', cinemaId: null };
  const actorGuest = { type: 'guest', guestTokenHash: hashOpaqueToken('guest-token-cancel-1') };
  const actorManagerA = {
    type: 'user',
    userId: managerA.id,
    role: 'manager',
    cinemaId: cinemaA.id,
  };
  const actorManagerB = {
    type: 'user',
    userId: managerB.id,
    role: 'manager',
    cinemaId: cinemaB.id,
  };
  const actorStaffA = { type: 'user', userId: staffA.id, role: 'staff', cinemaId: cinemaA.id };
  const actorAdmin = { type: 'user', userId: admin.id, role: 'admin', cinemaId: null };

  return {
    cinemaA,
    cinemaB,
    roomA,
    seat1,
    seat2,
    movie,
    showtime,
    userA,
    userB,
    holdService,
    bookingService,
    paymentClient,
    notificationClient,
    logger,
    actorUserA,
    actorUserB,
    actorGuest,
    actorManagerA,
    actorManagerB,
    actorStaffA,
    actorAdmin,
  };
}

async function createConfirmedBooking(fixture, { actor = fixture.actorUserA, seatIds } = {}) {
  const hold = await fixture.holdService.createHold({
    showtimeId: fixture.showtime.id,
    seatIds: seatIds ?? [fixture.seat1.id, fixture.seat2.id],
    actor,
  });
  const { booking } = await fixture.bookingService.createBooking({
    holdId: hold.holdId,
    contact: CONTACT,
    combos: [],
    actor,
  });
  const paymentId = randomUUID();
  fixture.paymentClient.createPayment.mockResolvedValueOnce({ data: { paymentId } });
  await fixture.bookingService.createPayment({ bookingId: booking.id, actor });
  await fixture.bookingService.confirmPayment({
    bookingId: booking.id,
    paymentId,
    amount: booking.totalAmount,
  });
  return { booking, paymentId };
}

describe('bookingService cancel, lookup, history & concurrency (3.6c)', () => {
  it('hủy confirmed đủ điều kiện (>= 4h, chưa check-in): set cancelled, cancelled_at, refund_due_amount = totalAmount, hủy vé và refund sau commit', async () => {
    await setupIsolatedPool();
    const fixture = await createFixture();
    const { booking, paymentId } = await createConfirmedBooking(fixture);

    // Đảm bảo refundPayment chỉ được gọi sau khi transaction hủy đã commit trên DB.
    let statusSeenDuringRefund = null;
    let refundDueSeenDuringRefund = null;
    fixture.paymentClient.refundPayment.mockImplementationOnce(async () => {
      const committed = await testDb('bookings').where({ id: booking.id }).first();
      statusSeenDuringRefund = committed.status;
      refundDueSeenDuringRefund = committed.refundDueAmount;
      return { data: { status: 'refunded' } };
    });

    const cancelled = await fixture.bookingService.cancelBooking({
      bookingId: booking.id,
      actor: fixture.actorUserA,
      requestId: 'req-cancel-1',
    });

    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.cancelledAt).toBeTruthy();
    expect(statusSeenDuringRefund).toBe('cancelled');
    expect(refundDueSeenDuringRefund).toBe(booking.totalAmount);
    expect(fixture.paymentClient.refundPayment).toHaveBeenCalledWith(paymentId, {
      amount: booking.totalAmount,
      requestId: 'req-cancel-1',
    });

    const tickets = await testDb('tickets').where({ bookingId: booking.id });
    expect(tickets.every((t) => t.status === 'cancelled')).toBe(true);

    // Ghế đã được trả lại: người khác đặt/giữ được.
    const newHold = await fixture.holdService.createHold({
      showtimeId: fixture.showtime.id,
      seatIds: [fixture.seat1.id, fixture.seat2.id],
      actor: fixture.actorUserB,
    });
    expect(newHold.holdId).toBeTruthy();
  });

  it('refund lỗi không làm hỏng hủy; retryPendingRefunds thử lại đủ 100% chỉ confirmed_payment_id; markRefunded gửi email sau commit và idempotent', async () => {
    await setupIsolatedPool();
    const fixture = await createFixture();
    const { booking, paymentId } = await createConfirmedBooking(fixture);

    fixture.paymentClient.refundPayment.mockRejectedValueOnce(new Error('network down'));

    const cancelled = await fixture.bookingService.cancelBooking({
      bookingId: booking.id,
      actor: fixture.actorUserA,
    });
    expect(cancelled.status).toBe('cancelled');

    const afterCancel = await testDb('bookings').where({ id: booking.id }).first();
    expect(afterCancel.refundDueAmount).toBe(booking.totalAmount);
    expect(afterCancel.refundAmount).toBe(0);

    // Lần retry tiếp theo thành công và chỉ gọi đúng confirmed_payment_id đủ 100%.
    fixture.paymentClient.refundPayment.mockResolvedValueOnce({ data: { status: 'refunded' } });
    const retry1 = await fixture.bookingService.retryPendingRefunds();
    expect(retry1).toEqual({ attempted: 1, succeeded: 1, failed: 0 });
    expect(fixture.paymentClient.refundPayment).toHaveBeenLastCalledWith(paymentId, {
      amount: booking.totalAmount,
    });

    // Webhook payment.refunded về: cộng đủ 100% và gửi email sau commit.
    let refundAmountSeenDuringEmail = null;
    fixture.notificationClient.sendBookingCancellation.mockImplementationOnce(async () => {
      const committed = await testDb('bookings').where({ id: booking.id }).first();
      refundAmountSeenDuringEmail = committed.refundAmount;
      return { ok: true };
    });

    const m1 = await fixture.bookingService.markRefunded({
      bookingId: booking.id,
      paymentId,
      requestId: 'req-refund-1',
    });
    expect(m1).toEqual({ status: 'refunded', refundAdded: booking.totalAmount });
    expect(refundAmountSeenDuringEmail).toBe(booking.totalAmount);
    expect(fixture.notificationClient.sendBookingCancellation).toHaveBeenCalledTimes(1);
    expect(fixture.notificationClient.sendBookingCancellation).toHaveBeenCalledWith({
      to: CONTACT.email,
      booking: { code: booking.code, refundAmount: booking.totalAmount },
      requestId: 'req-refund-1',
    });

    // Webhook gửi lại (kể cả khác eventId) -> không cộng dồn, không gửi email lần 2.
    const m2 = await fixture.bookingService.markRefunded({ bookingId: booking.id, paymentId });
    expect(m2).toEqual({ status: 'already_refunded', refundAdded: 0 });
    expect(fixture.notificationClient.sendBookingCancellation).toHaveBeenCalledTimes(1);

    // Retry sau khi đã hoàn đủ -> không gọi lại.
    const retry2 = await fixture.bookingService.retryPendingRefunds();
    expect(retry2).toEqual({ attempted: 0, succeeded: 0, failed: 0 });
  });

  it('Payment trả 409 INVALID_STATE khi refund: log cảnh báo, không coi là lỗi, chờ webhook', async () => {
    await setupIsolatedPool();
    const fixture = await createFixture();
    const { booking } = await createConfirmedBooking(fixture);

    const invalidStateError = new Error(
      'Chỉ có thể hoàn tiền cho giao dịch đã thanh toán thành công',
    );
    invalidStateError.status = 409;
    invalidStateError.code = 'INVALID_STATE';
    fixture.paymentClient.refundPayment.mockRejectedValue(invalidStateError);

    const cancelled = await fixture.bookingService.cancelBooking({
      bookingId: booking.id,
      actor: fixture.actorUserA,
    });
    expect(cancelled.status).toBe('cancelled');
    expect(fixture.logger.warn).toHaveBeenCalled();

    const retry = await fixture.bookingService.retryPendingRefunds();
    expect(retry).toEqual({ attempted: 1, succeeded: 1, failed: 0 });
  });

  it('áp dụng hạn 4 giờ và vé checked_in cho cả customer, manager và admin', async () => {
    await setupIsolatedPool();
    const fixtureNear = await createFixture({ startsAt: TWO_HOURS_LATER });
    const { booking: nearBooking } = await createConfirmedBooking(fixtureNear);

    for (const actor of [
      fixtureNear.actorUserA,
      fixtureNear.actorManagerA,
      fixtureNear.actorAdmin,
    ]) {
      await expect(
        fixtureNear.bookingService.cancelBooking({
          bookingId: nearBooking.id,
          actor,
          cinemaScope: actor.role === 'manager' ? actor.cinemaId : null,
        }),
      ).rejects.toMatchObject({ status: 409, code: 'CANCELLATION_NOT_ALLOWED' });
    }

    // Đặt chỗ còn >= 4h nhưng có vé checked_in -> vẫn bị chặn 409 cho mọi vai trò.
    const fixtureCheckedIn = await createFixture({ startsAt: FIVE_HOURS_LATER });
    const { booking: checkedBooking } = await createConfirmedBooking(fixtureCheckedIn);
    await testDb('tickets')
      .where({ bookingId: checkedBooking.id })
      .update({ status: 'checked_in' });

    for (const actor of [
      fixtureCheckedIn.actorUserA,
      fixtureCheckedIn.actorManagerA,
      fixtureCheckedIn.actorAdmin,
    ]) {
      await expect(
        fixtureCheckedIn.bookingService.cancelBooking({
          bookingId: checkedBooking.id,
          actor,
          cinemaScope: actor.role === 'manager' ? actor.cinemaId : null,
        }),
      ).rejects.toMatchObject({ status: 409, code: 'CANCELLATION_NOT_ALLOWED' });
    }
  });

  it('hủy pending_payment: nhả hold, status=expired, ghi cancelled_at, KHÔNG set refund_due_amount; webhook succeeded đến sau được hoàn tiền', async () => {
    await setupIsolatedPool();
    const fixture = await createFixture();
    const hold = await fixture.holdService.createHold({
      showtimeId: fixture.showtime.id,
      seatIds: [fixture.seat1.id, fixture.seat2.id],
      actor: fixture.actorUserA,
    });
    const { booking } = await fixture.bookingService.createBooking({
      holdId: hold.holdId,
      contact: CONTACT,
      combos: [],
      actor: fixture.actorUserA,
    });
    const paymentId = randomUUID();
    fixture.paymentClient.createPayment.mockResolvedValueOnce({ data: { paymentId } });
    await fixture.bookingService.createPayment({
      bookingId: booking.id,
      actor: fixture.actorUserA,
    });

    const cancelled = await fixture.bookingService.cancelBooking({
      bookingId: booking.id,
      actor: fixture.actorUserA,
    });
    expect(cancelled.status).toBe('expired');
    expect(cancelled.cancelledAt).toBeTruthy();
    expect(fixture.paymentClient.refundPayment).not.toHaveBeenCalled();

    const row = await testDb('bookings').where({ id: booking.id }).first();
    expect(row.status).toBe('expired');
    expect(row.cancelledAt).toBeTruthy();
    expect(row.refundDueAmount).toBe(0);
    expect(await testDb('seat_holds').where({ bookingId: booking.id })).toHaveLength(0);

    // Hủy lại booking đã expired -> 409 CANCELLATION_NOT_ALLOWED.
    await expect(
      fixture.bookingService.cancelBooking({ bookingId: booking.id, actor: fixture.actorUserA }),
    ).rejects.toMatchObject({ status: 409, code: 'CANCELLATION_NOT_ALLOWED' });

    // Webhook payment.succeeded đến sau dù ghế vẫn trống -> KHÔNG tạo vé, gọi hoàn tiền!
    const confirmResult = await fixture.bookingService.confirmPayment({
      bookingId: booking.id,
      paymentId,
      amount: booking.totalAmount,
    });
    expect(confirmResult.status).toBe('booking_cancelled');
    expect(await testDb('tickets').where({ bookingId: booking.id })).toHaveLength(0);
    expect(fixture.paymentClient.refundPayment).toHaveBeenCalledWith(paymentId, {
      amount: booking.totalAmount,
    });
  });

  it('race xác định: cancelBooking (pending_payment) trong lúc createPayment đang ở pha initiating -> lưu paymentId failed (409) và webhook succeeded đến sau được hoàn tiền', async () => {
    await setupIsolatedPool();
    const enteredPhase2 = createDeferred();
    const allowPhase2Finish = createDeferred();
    const latePaymentId = randomUUID();

    const fixture = await createFixture({
      paymentClientOverrides: {
        createPayment: vi.fn(async () => {
          enteredPhase2.resolve();
          await allowPhase2Finish.promise;
          return { data: { paymentId: latePaymentId } };
        }),
      },
    });

    const hold = await fixture.holdService.createHold({
      showtimeId: fixture.showtime.id,
      seatIds: [fixture.seat1.id, fixture.seat2.id],
      actor: fixture.actorUserA,
    });
    const { booking } = await fixture.bookingService.createBooking({
      holdId: hold.holdId,
      contact: CONTACT,
      combos: [],
      actor: fixture.actorUserA,
    });

    const createPaymentPromise = fixture.bookingService.createPayment({
      bookingId: booking.id,
      actor: fixture.actorUserA,
    });

    // Ép thứ tự: đợi createPayment đã chèn initiating và vào Pha 2.
    await enteredPhase2.promise;
    const initiatingRow = await testDb('booking_payments').where({ bookingId: booking.id }).first();
    expect(initiatingRow.status).toBe('initiating');

    // Hủy booking ngay khi createPayment đang chờ HTTP.
    const cancelled = await fixture.bookingService.cancelBooking({
      bookingId: booking.id,
      actor: fixture.actorUserA,
    });
    expect(cancelled.status).toBe('expired');
    expect(cancelled.cancelledAt).toBeTruthy();

    // Cho Pha 2 trả về muộn -> Pha 3 phải lưu paymentId với status=failed và trả 409 INVALID_STATE.
    allowPhase2Finish.resolve();
    await expect(createPaymentPromise).rejects.toMatchObject({
      status: 409,
      code: 'INVALID_STATE',
    });

    const savedPayment = await testDb('booking_payments')
      .where({ paymentId: latePaymentId })
      .first();
    expect(savedPayment.status).toBe('failed');

    // Webhook succeeded đến sau cho latePaymentId -> không tạo vé, hoàn tiền.
    const confirmResult = await fixture.bookingService.confirmPayment({
      bookingId: booking.id,
      paymentId: latePaymentId,
      amount: booking.totalAmount,
    });
    expect(confirmResult.status).toBe('booking_cancelled');
    expect(await testDb('tickets').where({ bookingId: booking.id })).toHaveLength(0);
    expect(fixture.paymentClient.refundPayment).toHaveBeenCalledWith(latePaymentId, {
      amount: booking.totalAmount,
    });
  });

  it('race xác định chiều A: check-in giữ khóa ticket chưa commit -> cancelBooking chờ và trả 409 CANCELLATION_NOT_ALLOWED', async () => {
    await setupIsolatedPool();
    const fixture = await createFixture();
    const { booking } = await createConfirmedBooking(fixture);
    const ticket = await testDb('tickets').where({ bookingId: booking.id }).first();

    const checkInLocked = createDeferred();
    const releaseCheckIn = createDeferred();

    // Mô phỏng PR #49 check-in: UPDATE tickets SET status = 'checked_in' WHERE id = ? AND status = 'valid'.
    const checkInPromise = testDb.transaction(async (trx) => {
      const updated = await trx('tickets')
        .where({ id: ticket.id, status: 'valid' })
        .update({ status: 'checked_in', checkedInAt: NOW, updatedAt: NOW })
        .returning('*');
      expect(updated).toHaveLength(1);
      checkInLocked.resolve();
      await releaseCheckIn.promise;
    });

    await checkInLocked.promise;

    const cancelPromise = fixture.bookingService.cancelBooking({
      bookingId: booking.id,
      actor: fixture.actorUserA,
    });

    // Chờ một nhịp để đảm bảo cancelBooking đang chờ khóa ticket (không chạy vượt qua).
    await new Promise((r) => setTimeout(r, 80));
    releaseCheckIn.resolve();

    await checkInPromise;
    await expect(cancelPromise).rejects.toMatchObject({
      status: 409,
      code: 'CANCELLATION_NOT_ALLOWED',
    });

    const finalTicket = await testDb('tickets').where({ id: ticket.id }).first();
    expect(finalTicket.status).toBe('checked_in');
  });

  it('race xác định chiều B: cancelBooking giữ khóa ticket chưa commit -> check-in cập nhật 0 dòng sau khi hủy commit', async () => {
    await setupIsolatedPool();
    const fixture = await createFixture();
    const { booking } = await createConfirmedBooking(fixture);
    const ticket = await testDb('tickets').where({ bookingId: booking.id }).first();
    const repo = createBookingRepository();

    const cancelLocked = createDeferred();
    const releaseCancel = createDeferred();

    const cancelTxPromise = testDb.transaction(async (trx) => {
      await repo.lockBookingForUpdate(trx, booking.id);
      await repo.lockShowtimeForShare(trx, fixture.showtime.id);
      await repo.lockTicketsForBookingForUpdate(trx, booking.id);
      await repo.cancelTicketsByBookingId(trx, booking.id);
      await repo.updateBookingStatus(trx, booking.id, {
        status: 'cancelled',
        cancelledAt: trx.fn.now(),
        refundDueAmount: booking.totalAmount,
      });
      cancelLocked.resolve();
      await releaseCancel.promise;
    });

    await cancelLocked.promise;

    const checkInPromise = testDb('tickets')
      .where({ id: ticket.id, status: 'valid' })
      .update({ status: 'checked_in', checkedInAt: NOW, updatedAt: NOW })
      .returning('*');

    await new Promise((r) => setTimeout(r, 80));
    releaseCancel.resolve();

    await cancelTxPromise;
    const checkInUpdated = await checkInPromise;
    expect(checkInUpdated).toHaveLength(0);

    const finalTicket = await testDb('tickets').where({ id: ticket.id }).first();
    expect(finalTicket.status).toBe('cancelled');
  });

  it('race xác định: cancelBooking giữ khóa pending_payment -> expirePendingBookings (SKIP LOCKED) bỏ qua và giữ cancelled_at', async () => {
    await setupIsolatedPool();
    const fixture = await createFixture();
    const repo = createBookingRepository();
    const hold = await fixture.holdService.createHold({
      showtimeId: fixture.showtime.id,
      seatIds: [fixture.seat1.id, fixture.seat2.id],
      actor: fixture.actorUserA,
    });
    const { booking } = await fixture.bookingService.createBooking({
      holdId: hold.holdId,
      contact: CONTACT,
      combos: [],
      actor: fixture.actorUserA,
    });

    // Đưa expires_at về quá khứ để expiry job cũng nhắm tới dòng này.
    await testDb('bookings')
      .where({ id: booking.id })
      .update({ expiresAt: new Date(NOW.getTime() - 60_000) });

    const cancelLocked = createDeferred();
    const releaseCancel = createDeferred();

    const cancelTxPromise = testDb.transaction(async (trx) => {
      await repo.lockBookingForUpdate(trx, booking.id);
      cancelLocked.resolve();
      await releaseCancel.promise;
      await repo.updateBookingStatus(trx, booking.id, {
        status: 'expired',
        cancelledAt: trx.fn.now(),
      });
      await repo.deleteHoldsByBookingId(trx, booking.id);
    });

    await cancelLocked.promise;
    const expiredByJob = await repo.expirePendingBookings(testDb, NOW);
    expect(expiredByJob).toBe(0);

    releaseCancel.resolve();
    await cancelTxPromise;

    const finalBooking = await testDb('bookings').where({ id: booking.id }).first();
    expect(finalBooking.status).toBe('expired');
    expect(finalBooking.cancelledAt).toBeTruthy();
  });

  it('tra cứu/hủy guest: sai code và sai email cùng trả 404 giống hệt nhau; che PII và trả ticketCode khi confirmed', async () => {
    await setupIsolatedPool();
    const fixture = await createFixture();
    const { booking } = await createConfirmedBooking(fixture, { actor: fixture.actorGuest });

    const found = await fixture.bookingService.lookupGuestBooking({
      code: booking.code,
      email: 'NGUYEN@GMAIL.COM',
    });
    expect(found.code).toBe(booking.code);
    expect(found.contactEmail).toBe('n***@gmail.com');
    expect(found.contactPhone).toBe('*******567');
    expect(found.tickets).toHaveLength(2);
    expect(found.tickets[0].ticketCode).toBeTruthy();

    let wrongCodeErr;
    let wrongEmailErr;
    try {
      await fixture.bookingService.lookupGuestBooking({ code: 'NOPE1234', email: CONTACT.email });
    } catch (e) {
      wrongCodeErr = e;
    }
    try {
      await fixture.bookingService.lookupGuestBooking({
        code: booking.code,
        email: 'other@gmail.com',
      });
    } catch (e) {
      wrongEmailErr = e;
    }
    expect(wrongCodeErr).toMatchObject({ status: 404, code: 'NOT_FOUND' });
    expect(wrongEmailErr).toMatchObject({
      status: wrongCodeErr.status,
      code: wrongCodeErr.code,
      message: wrongCodeErr.message,
    });

    const cancelled = await fixture.bookingService.cancelBooking({
      code: booking.code,
      email: CONTACT.email,
    });
    expect(cancelled.status).toBe('cancelled');
    expect(cancelled.contactEmail).toBe('n***@gmail.com');
  });

  it('IDOR và phân quyền: customer B / manager rạp B nhận 404; staff nhận 403; listMyBookings khớp DTO PR #47', async () => {
    await setupIsolatedPool();
    const fixture = await createFixture();
    const { booking } = await createConfirmedBooking(fixture, { actor: fixture.actorUserA });

    await expect(
      fixture.bookingService.getMyBookingById({
        bookingId: booking.id,
        userId: fixture.userB.id,
      }),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });

    await expect(
      fixture.bookingService.cancelBooking({
        bookingId: booking.id,
        actor: fixture.actorUserB,
      }),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });

    await expect(
      fixture.bookingService.cancelBooking({
        bookingId: booking.id,
        actor: fixture.actorManagerB,
        cinemaScope: fixture.cinemaB.id,
      }),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });

    await expect(
      fixture.bookingService.cancelBooking({
        bookingId: booking.id,
        actor: fixture.actorStaffA,
      }),
    ).rejects.toMatchObject({ status: 403, code: 'FORBIDDEN' });

    await expect(
      fixture.bookingService.listAdminBookings({
        actor: fixture.actorManagerB,
        cinemaScope: fixture.cinemaB.id,
        filters: { cinemaId: fixture.cinemaA.id },
      }),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });

    const history = await fixture.bookingService.listMyBookings({
      userId: fixture.userA.id,
      page: 1,
      pageSize: 20,
      sort: 'createdAt:desc',
    });
    expect(history.meta).toEqual({ page: 1, pageSize: 20, total: 1, totalPages: 1 });
    expect(history.data[0]).toMatchObject({
      id: booking.id,
      code: booking.code,
      status: 'confirmed',
      totalAmount: booking.totalAmount,
    });
    expect(history.data[0].createdAt).toBeTruthy();

    // Manager đúng cụm rạp hủy hộ thành công.
    const mgrCancelled = await fixture.bookingService.cancelBooking({
      bookingId: booking.id,
      actor: fixture.actorManagerA,
      cinemaScope: fixture.cinemaA.id,
    });
    expect(mgrCancelled.status).toBe('cancelled');
  });

  it('booking confirmed có thêm payment thừa succeeded: hủy lỗi refund chính, webhook refunded của payment THỪA về -> không đổi refund_amount, không gửi email, job vẫn retry payment chính', async () => {
    await setupIsolatedPool();
    const fixture = await createFixture();
    const { booking, paymentId: primaryPaymentId } = await createConfirmedBooking(fixture);

    // Chèn thêm 1 payment thừa ở trạng thái succeeded.
    const excessPaymentId = randomUUID();
    await insert('booking_payments', {
      bookingId: booking.id,
      paymentId: excessPaymentId,
      amount: booking.totalAmount,
      status: 'succeeded',
    });

    // Hủy booking với refund payment chính bị lỗi mạng.
    fixture.paymentClient.refundPayment.mockImplementationOnce(async (id) => {
      if (id === primaryPaymentId) {
        throw new Error('primary refund network error');
      }
      return { data: { status: 'refunded' } };
    });

    const cancelled = await fixture.bookingService.cancelBooking({
      bookingId: booking.id,
      actor: fixture.actorUserA,
    });
    expect(cancelled.status).toBe('cancelled');

    // Webhook payment.refunded của payment THỪA về.
    const excessResult = await fixture.bookingService.markRefunded({
      bookingId: booking.id,
      paymentId: excessPaymentId,
      requestId: 'req-excess-refund',
    });
    expect(excessResult).toEqual({ status: 'refunded', refundAdded: 0 });

    const bookingAfterExcess = await testDb('bookings').where({ id: booking.id }).first();
    expect(bookingAfterExcess.refundAmount).toBe(0);
    expect(bookingAfterExcess.refundDueAmount).toBe(booking.totalAmount);
    expect(fixture.notificationClient.sendBookingCancellation).not.toHaveBeenCalled();

    // Job retryPendingRefunds vẫn retry đúng payment chính (đủ 100%).
    fixture.paymentClient.refundPayment.mockResolvedValueOnce({ data: { status: 'refunded' } });
    const retryResult = await fixture.bookingService.retryPendingRefunds();
    expect(retryResult).toEqual({ attempted: 1, succeeded: 1, failed: 0 });
    expect(fixture.paymentClient.refundPayment).toHaveBeenLastCalledWith(primaryPaymentId, {
      amount: booking.totalAmount,
    });
  });
});
