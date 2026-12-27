import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { seed as seedCatalog } from '../../seeds/01_catalog.js';
import { seed as seedBookings } from '../../seeds/03_bookings.js';
import { createBookingRepository } from '../../src/modules/booking/booking.repository.js';
import { createBookingService } from '../../src/modules/booking/booking.service.js';
import { createCatalogTestDb } from '../helpers/catalog-test-db.js';

const SEED_CODES = ['SEEDAA01', 'SEEDAA02', 'SEEDAA03', 'SEEDAA04', 'SEEDAA05'];

async function cleanupSeedBookings(db) {
  const rows = await db('bookings').select('id').whereIn('code', SEED_CODES);
  if (rows.length === 0) return;
  const ids = rows.map((row) => row.id);
  await db('seat_holds').whereIn('booking_id', ids).del();
  await db('booking_payments').whereIn('booking_id', ids).del();
  await db('tickets').whereIn('booking_id', ids).del();
  await db('bookings').whereIn('id', ids).del();
}

describe('seed 03_bookings (guest only, idempotent)', () => {
  let db;
  let repository;
  let bookingService;

  beforeAll(async () => {
    db = createCatalogTestDb();
    repository = createBookingRepository();
    bookingService = createBookingService({ db, repository });
    await seedCatalog(db);
    await cleanupSeedBookings(db);
  });

  afterAll(async () => {
    await cleanupSeedBookings(db);
    await db.destroy();
  });

  it('chạy seed 2 lần không nhân đôi, đủ trạng thái, không kích hoạt job hoàn tiền/hết hạn, và lookup được đơn mẫu', async () => {
    await seedBookings(db);
    await seedBookings(db);

    const bookings = await db('bookings')
      .select(
        'id',
        'code',
        'user_id',
        'status',
        'total_amount',
        'refund_amount',
        'refund_due_amount',
        'confirmed_at',
        'cancelled_at',
      )
      .whereIn('code', SEED_CODES)
      .orderBy('code', 'asc');

    expect(bookings).toHaveLength(5);
    expect(bookings.every((row) => row.userId === null)).toBe(true);

    const byCode = new Map(bookings.map((row) => [row.code, row]));
    expect(byCode.get('SEEDAA01').status).toBe('confirmed');
    expect(byCode.get('SEEDAA02').status).toBe('confirmed');
    expect(byCode.get('SEEDAA03').status).toBe('cancelled');
    expect(Number(byCode.get('SEEDAA03').refundAmount)).toBe(
      Number(byCode.get('SEEDAA03').totalAmount),
    );
    expect(Number(byCode.get('SEEDAA03').refundDueAmount)).toBe(
      Number(byCode.get('SEEDAA03').totalAmount),
    );
    expect(byCode.get('SEEDAA04').status).toBe('pending_payment');
    expect(byCode.get('SEEDAA05').status).toBe('expired');

    const tickets = await db('tickets')
      .select('ticket_code', 'status', 'checked_in_at', 'booking_id')
      .whereIn(
        'booking_id',
        bookings.map((row) => row.id),
      );
    expect(tickets).toHaveLength(5);
    expect(tickets.some((t) => t.status === 'valid')).toBe(true);
    expect(tickets.some((t) => t.status === 'checked_in' && t.checkedInAt !== null)).toBe(true);
    expect(tickets.some((t) => t.status === 'cancelled')).toBe(true);

    const seedIds = new Set(bookings.map((row) => row.id));
    const pendingRefunds = await repository.findPendingRefundPayments(db);
    expect(pendingRefunds.filter((row) => seedIds.has(row.bookingId))).toHaveLength(0);

    const expiredCount = await repository.expirePendingBookings(db, new Date());
    expect(expiredCount).toBe(0);
    const pendingAfterExpiryJob = await db('bookings')
      .select('status')
      .where({ code: 'SEEDAA04' })
      .first();
    expect(pendingAfterExpiryJob.status).toBe('pending_payment');

    const lookedUp = await bookingService.lookupGuestBooking({
      code: 'SEEDAA01',
      email: 'khach.confirmed@example.com',
    });
    expect(lookedUp.code).toBe('SEEDAA01');
    expect(lookedUp.status).toBe('confirmed');
    expect(lookedUp.tickets).toHaveLength(2);
    expect(lookedUp.contactEmail).toContain('***');

    // SEEDAA04 không có dòng booking_payments để tạo payment thật không vướng uq_booking_payments_open.
    const pendingBookingId = byCode.get('SEEDAA04').id;
    const pendingPayments = await db('booking_payments')
      .select('id')
      .where({ bookingId: pendingBookingId });
    expect(pendingPayments).toHaveLength(0);

    const [createdPayment] = await db('booking_payments')
      .insert({
        bookingId: pendingBookingId,
        paymentId: null,
        amount: Number(byCode.get('SEEDAA04').totalAmount),
        status: 'initiating',
      })
      .returning(['id', 'status']);
    expect(createdPayment.status).toBe('initiating');
  });
});
