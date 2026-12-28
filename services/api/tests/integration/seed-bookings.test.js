import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { seed as seedCatalog } from '../../seeds/01_catalog.js';
import { seed as seedBookings } from '../../seeds/03_bookings.js';
import { createBookingRepository } from '../../src/modules/booking/booking.repository.js';
import { createBookingService } from '../../src/modules/booking/booking.service.js';
import { createCatalogTestDb } from '../helpers/catalog-test-db.js';

const CORE_SEED_CODES = ['SEEDAA01', 'SEEDAA02', 'SEEDAA03', 'SEEDAA04', 'SEEDAA05'];
const DAY_MS = 86_400_000;

async function cleanupSeedBookings(db) {
  const rows = await db('bookings').select('id').where('code', 'like', 'SEED%');
  if (rows.length === 0) return;
  const ids = rows.map((row) => row.id);
  await db('seat_holds').whereIn('booking_id', ids).del();
  await db('booking_payments').whereIn('booking_id', ids).del();
  await db('tickets').whereIn('booking_id', ids).del();
  await db('bookings').whereIn('id', ids).del();
}

describe('seed 03_bookings (guest only, idempotent, cross-table seat guard)', () => {
  let db;
  let repository;
  let bookingService;

  beforeAll(async () => {
    db = createCatalogTestDb();
    repository = createBookingRepository();
    bookingService = createBookingService({ db, repository });
    await seedCatalog(db);
  });

  beforeEach(async () => {
    await cleanupSeedBookings(db);
  });

  afterAll(async () => {
    await cleanupSeedBookings(db);
    await db.destroy();
  });

  it('chạy seed 2 lần không nhân đôi, đủ ~40 confirmed quá khứ, 5 cancelled, 5 confirmed sắp chiếu, SEEDAA04 không có payment', async () => {
    await seedBookings(db);
    const firstCountRow = await db('bookings')
      .where('code', 'like', 'SEED%')
      .count('* as cnt')
      .first();
    const firstTicketCountRow = await db('tickets')
      .join('bookings as b', 'b.id', 'tickets.booking_id')
      .where('b.code', 'like', 'SEED%')
      .count('* as cnt')
      .first();

    await seedBookings(db);
    const bookings = await db('bookings as b')
      .join('showtimes as st', 'st.id', 'b.showtime_id')
      .select(
        'b.id',
        'b.code',
        'b.user_id',
        'b.status',
        'b.total_amount',
        'b.refund_amount',
        'b.refund_due_amount',
        'st.starts_at',
      )
      .where('b.code', 'like', 'SEED%')
      .orderBy('b.code', 'asc');

    const secondTicketCountRow = await db('tickets')
      .join('bookings as b', 'b.id', 'tickets.booking_id')
      .where('b.code', 'like', 'SEED%')
      .count('* as cnt')
      .first();

    expect(bookings).toHaveLength(Number(firstCountRow.cnt));
    expect(Number(secondTicketCountRow.cnt)).toBe(Number(firstTicketCountRow.cnt));
    expect(bookings).toHaveLength(52);
    expect(bookings.every((row) => row.userId === null)).toBe(true);

    const nowMs = Date.now();
    const pastConfirmed = bookings.filter(
      (b) => b.status === 'confirmed' && new Date(b.startsAt).getTime() < nowMs,
    );
    const futureConfirmed = bookings.filter(
      (b) => b.status === 'confirmed' && new Date(b.startsAt).getTime() > nowMs,
    );
    const cancelled = bookings.filter((b) => b.status === 'cancelled');

    expect(pastConfirmed).toHaveLength(40);
    expect(futureConfirmed).toHaveLength(5);
    expect(cancelled).toHaveLength(5);

    const byCode = new Map(bookings.map((row) => [row.code, row]));
    for (const code of CORE_SEED_CODES) {
      expect(byCode.has(code)).toBe(true);
    }
    expect(Number(byCode.get('SEEDAA03').refundAmount)).toBe(
      Number(byCode.get('SEEDAA03').totalAmount),
    );
    expect(byCode.get('SEEDAA04').status).toBe('pending_payment');
    expect(byCode.get('SEEDAA05').status).toBe('expired');

    const tickets = await db('tickets')
      .select('status', 'checked_in_at', 'booking_id')
      .whereIn(
        'booking_id',
        bookings.map((row) => row.id),
      );
    expect(tickets.some((t) => t.status === 'valid')).toBe(true);
    expect(tickets.some((t) => t.status === 'checked_in' && t.checkedInAt !== null)).toBe(true);
    expect(tickets.some((t) => t.status === 'cancelled')).toBe(true);

    const seedIds = new Set(bookings.map((row) => row.id));
    const pendingRefunds = await repository.findPendingRefundPayments(db);
    expect(pendingRefunds.filter((row) => seedIds.has(row.bookingId))).toHaveLength(0);

    await repository.expirePendingBookings(db, new Date());
    const pendingAfterExpiryJob = await db('bookings')
      .select('status')
      .where({ code: 'SEEDAA04' })
      .first();
    expect(pendingAfterExpiryJob.status).toBe('pending_payment');

    const pendingBookingId = byCode.get('SEEDAA04').id;
    const pendingPayments = await db('booking_payments')
      .select('id')
      .where({ bookingId: pendingBookingId });
    expect(pendingPayments).toHaveLength(0);

    const lookedUp = await bookingService.lookupGuestBooking({
      code: 'SEEDAA01',
      email: 'khach.confirmed@example.com',
    });
    expect(lookedUp.code).toBe('SEEDAA01');
    expect(lookedUp.status).toBe('confirmed');
    expect(lookedUp.tickets).toHaveLength(2);
    expect(lookedUp.contactEmail).toContain('***');
  });

  it('bỏ qua SEEDAA01 khi ghế mẫu confirmed đang có hold còn hạn và giữ nguyên hold cũ', async () => {
    const futureShowtime = await db('showtimes as st')
      .select('st.id', 'st.room_id')
      .where('st.status', 'on_sale')
      .andWhere('st.starts_at', '>=', new Date(Date.now() + DAY_MS))
      .orderBy('st.starts_at', 'asc')
      .first();
    const seats = await db('seats')
      .select('id')
      .where({ roomId: futureShowtime.roomId, type: 'standard' })
      .orderBy([
        { column: 'row_label', order: 'asc' },
        { column: 'seat_number', order: 'asc' },
      ])
      .limit(1);

    const holdId = '95000000-0000-4000-8000-000000000001';
    await db('seat_holds').insert({
      holdId,
      showtimeId: futureShowtime.id,
      seatId: seats[0].id,
      userId: null,
      guestTokenHash: 'existing-active-hold-hash',
      bookingId: null,
      expiresAt: new Date(Date.now() + 600_000),
    });

    try {
      await seedBookings(db);

      const seeded = await db('bookings').where({ code: 'SEEDAA01' }).first('id');
      expect(seeded).toBeUndefined();

      const ticketOnHeldSeat = await db('tickets')
        .where({ showtimeId: futureShowtime.id, seatId: seats[0].id })
        .whereNot('status', 'cancelled')
        .first('id');
      expect(ticketOnHeldSeat).toBeUndefined();

      const existingHold = await db('seat_holds').where({ holdId }).first('id');
      expect(existingHold).toBeDefined();
    } finally {
      await db('seat_holds').where({ holdId }).del();
    }
  });

  it('bỏ qua SEEDAA04 khi ghế mẫu pending_payment đã có vé chưa hủy và giữ nguyên vé cũ', async () => {
    const futureShowtime = await db('showtimes as st')
      .select('st.id', 'st.room_id')
      .where('st.status', 'on_sale')
      .andWhere('st.starts_at', '>=', new Date(Date.now() + DAY_MS))
      .orderBy('st.starts_at', 'asc')
      .first();
    const seats = await db('seats')
      .select('id', 'row_label', 'seat_number')
      .where({ roomId: futureShowtime.roomId, type: 'standard' })
      .orderBy([
        { column: 'row_label', order: 'asc' },
        { column: 'seat_number', order: 'asc' },
      ])
      .limit(3);
    const targetSeat = seats[2];

    const [otherBooking] = await db('bookings')
      .insert({
        code: 'OTHER001',
        userId: null,
        guestTokenHash: 'other-booking-hash',
        contactName: 'Other User',
        contactEmail: 'other@example.com',
        contactPhone: '+84999999999',
        showtimeId: futureShowtime.id,
        status: 'confirmed',
        seatAmount: 80_000,
        comboAmount: 0,
        totalAmount: 80_000,
        refundAmount: 0,
        refundDueAmount: 0,
        expiresAt: new Date(Date.now() - 60_000),
        confirmedAt: new Date(),
      })
      .returning('id');

    const [otherTicket] = await db('tickets')
      .insert({
        bookingId: otherBooking.id,
        showtimeId: futureShowtime.id,
        seatId: targetSeat.id,
        ticketCode: 'OTHERTKT000000000001',
        seatLabel: `${targetSeat.rowLabel}${targetSeat.seatNumber}`,
        price: 80_000,
        status: 'valid',
      })
      .returning('id');

    try {
      await seedBookings(db);

      const seeded = await db('bookings').where({ code: 'SEEDAA04' }).first('id');
      expect(seeded).toBeUndefined();

      const holdOnSoldSeat = await db('seat_holds')
        .where({ showtimeId: futureShowtime.id, seatId: targetSeat.id })
        .first('id');
      expect(holdOnSoldSeat).toBeUndefined();

      const keptTicket = await db('tickets').where({ id: otherTicket.id }).first('id');
      expect(keptTicket).toBeDefined();
    } finally {
      await db('tickets').where({ id: otherTicket.id }).del();
      await db('bookings').where({ id: otherBooking.id }).del();
    }
  });
});
