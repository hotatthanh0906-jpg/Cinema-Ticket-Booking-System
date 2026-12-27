import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import knex from 'knex';
import config from '../../knexfile.js';
import { up as upCinemas } from '../../migrations/001_cinemas.js';
import { up as upUsers } from '../../migrations/002_users.js';
import { up as upCatalog } from '../../migrations/003_catalog.js';
import { up as upBooking } from '../../migrations/004_booking.js';
import { up as upConfirmedPayment } from '../../migrations/006_booking_confirmed_payment.js';
import { up as upPaymentInitiating } from '../../migrations/007_booking_payment_initiating.js';
import { up as upRefundDue } from '../../migrations/008_booking_refund_due.js';
import { createBookingRepository } from '../../src/modules/booking/booking.repository.js';

let db;
let trx;
const repository = createBookingRepository();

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
  const schema = `booking_repo_${randomUUID().replaceAll('-', '')}`;
  await trx.schema.createSchema(schema);
  await trx.raw("SELECT set_config('search_path', quote_ident(?) || ', public', true)", [schema]);
  await upCinemas(trx);
  await upUsers(trx);
  await upCatalog(trx);
  await upBooking(trx);
  await upConfirmedPayment(trx);
  await upPaymentInitiating(trx);
  await upRefundDue(trx);
});

afterEach(async () => {
  await trx?.rollback();
});

afterAll(async () => {
  await db?.destroy();
});

async function insert(table, values) {
  const [row] = await trx(table).insert(values).returning('*');
  return row;
}

async function seedFixture() {
  const cinemaA = await insert('cinemas', { name: `Rạp A ${randomUUID()}` });
  const cinemaB = await insert('cinemas', { name: `Rạp B ${randomUUID()}` });
  const roomA = await insert('rooms', { cinemaId: cinemaA.id, name: 'Phòng A1' });
  const roomB = await insert('rooms', { cinemaId: cinemaB.id, name: 'Phòng B1' });
  const seatA1 = await insert('seats', {
    roomId: roomA.id,
    rowLabel: 'A',
    seatNumber: 1,
    type: 'standard',
    colSpan: 1,
  });
  const seatA2 = await insert('seats', {
    roomId: roomA.id,
    rowLabel: 'A',
    seatNumber: 2,
    type: 'standard',
    colSpan: 1,
  });
  const movie = await insert('movies', {
    title: 'Phim Test Repo',
    titleSearch: 'phim test repo',
    durationMinutes: 100,
    ageRating: 'P',
    status: 'now_showing',
  });
  const showtimeA = await insert('showtimes', {
    movieId: movie.id,
    roomId: roomA.id,
    startsAt: new Date('2026-12-30T10:00:00Z'),
    endsAt: new Date('2026-12-30T11:40:00Z'),
    blockedUntil: new Date('2026-12-30T11:55:00Z'),
    format: '2D',
    languageMode: 'subtitled',
    status: 'on_sale',
  });
  const showtimeB = await insert('showtimes', {
    movieId: movie.id,
    roomId: roomB.id,
    startsAt: new Date('2026-12-31T15:00:00Z'),
    endsAt: new Date('2026-12-31T16:40:00Z'),
    blockedUntil: new Date('2026-12-31T16:55:00Z'),
    format: '2D',
    languageMode: 'subtitled',
    status: 'on_sale',
  });
  const user1 = await insert('users', {
    email: `u1-${randomUUID()}@example.com`,
    passwordHash: 'hash',
    fullName: 'User One',
    role: 'customer',
    status: 'active',
  });
  const user2 = await insert('users', {
    email: `u2-${randomUUID()}@example.com`,
    passwordHash: 'hash',
    fullName: 'User Two',
    role: 'customer',
    status: 'active',
  });

  return {
    cinemaA,
    cinemaB,
    roomA,
    roomB,
    seatA1,
    seatA2,
    movie,
    showtimeA,
    showtimeB,
    user1,
    user2,
  };
}

function makeBooking(fixture, overrides = {}) {
  return {
    code: `C${randomUUID().replaceAll('-', '').slice(0, 7).toUpperCase()}`,
    userId: fixture.user1.id,
    guestTokenHash: null,
    contactName: 'Nguyễn Văn An',
    contactEmail: 'Guest@Example.COM',
    contactPhone: '+84901234567',
    showtimeId: fixture.showtimeA.id,
    status: 'confirmed',
    seatAmount: 100000,
    comboAmount: 0,
    totalAmount: 100000,
    refundAmount: 0,
    refundDueAmount: 0,
    expiresAt: new Date('2026-12-30T09:00:00Z'),
    ...overrides,
  };
}

describe('booking.repository (3.6b)', () => {
  it('finds booking by code and case-insensitive email (citext)', async () => {
    const fixture = await seedFixture();
    const booking = await insert(
      'bookings',
      makeBooking(fixture, {
        code: 'CB7K9Q2M',
        userId: null,
        guestTokenHash: 'hash-1',
        contactEmail: 'Khach@Example.COM',
      }),
    );

    const found = await repository.findBookingByCodeAndEmail(trx, {
      code: 'CB7K9Q2M',
      email: 'khach@example.com',
    });
    expect(found?.id).toBe(booking.id);
    expect(found?.cinemaId).toBe(fixture.cinemaA.id);

    expect(
      await repository.findBookingByCodeAndEmail(trx, {
        code: 'CB7K9Q2M',
        email: 'wrong@example.com',
      }),
    ).toBeUndefined();
    expect(
      await repository.findBookingByCodeAndEmail(trx, {
        code: 'WRONGCOD',
        email: 'khach@example.com',
      }),
    ).toBeUndefined();
  });

  it('lists bookings for a user with pagination and whitelisted sort', async () => {
    const fixture = await seedFixture();
    const b1 = await insert(
      'bookings',
      makeBooking(fixture, { createdAt: new Date('2026-12-20T10:00:00Z'), totalAmount: 90000 }),
    );
    const b2 = await insert(
      'bookings',
      makeBooking(fixture, { createdAt: new Date('2026-12-21T10:00:00Z'), totalAmount: 120000 }),
    );
    const b3 = await insert(
      'bookings',
      makeBooking(fixture, { createdAt: new Date('2026-12-22T10:00:00Z'), totalAmount: 150000 }),
    );
    await insert('bookings', makeBooking(fixture, { userId: fixture.user2.id }));

    const page1 = await repository.listBookingsByUserId(trx, {
      userId: fixture.user1.id,
      page: 1,
      pageSize: 2,
      sort: 'createdAt:desc',
    });
    expect(page1.total).toBe(3);
    expect(page1.rows.map((r) => r.id)).toEqual([b3.id, b2.id]);

    const page2Asc = await repository.listBookingsByUserId(trx, {
      userId: fixture.user1.id,
      page: 2,
      pageSize: 2,
      sort: 'createdAt:asc',
    });
    expect(page2Asc.rows.map((r) => r.id)).toEqual([b3.id]);

    // Sort ngoài danh sách cho phép tự rơi về created_at DESC.
    const fallback = await repository.listBookingsByUserId(trx, {
      userId: fixture.user1.id,
      page: 1,
      pageSize: 1,
      sort: 'status; DROP TABLE bookings:asc',
    });
    expect(fallback.rows.map((r) => r.id)).toEqual([b3.id]);
    expect(b1.id).toBeTruthy();
  });

  it('lists admin bookings filtered by cinemaScope, status, code, showtime date range, and sort', async () => {
    const fixture = await seedFixture();
    const bA = await insert(
      'bookings',
      makeBooking(fixture, {
        code: 'AAAA1111',
        showtimeId: fixture.showtimeA.id,
        status: 'confirmed',
        totalAmount: 100000,
      }),
    );
    const bB = await insert(
      'bookings',
      makeBooking(fixture, {
        code: 'BBBB2222',
        showtimeId: fixture.showtimeB.id,
        status: 'expired',
        totalAmount: 250000,
      }),
    );

    const managerA = await repository.listAdminBookings(trx, {
      cinemaScope: fixture.cinemaA.id,
      page: 1,
      pageSize: 20,
    });
    expect(managerA.total).toBe(1);
    expect(managerA.rows[0].id).toBe(bA.id);

    const adminAll = await repository.listAdminBookings(trx, {
      cinemaScope: null,
      sort: 'totalAmount:desc',
      page: 1,
      pageSize: 20,
    });
    expect(adminAll.total).toBe(2);
    expect(adminAll.rows.map((r) => r.id)).toEqual([bB.id, bA.id]);

    const filteredByDate = await repository.listAdminBookings(trx, {
      cinemaScope: null,
      from: '2026-12-31T00:00:00.000Z',
      to: '2026-12-31T23:59:59.000Z',
      status: 'expired',
      code: 'BBBB2222',
    });
    expect(filteredByDate.total).toBe(1);
    expect(filteredByDate.rows[0].id).toBe(bB.id);
  });

  it('locks tickets in id order and cancels only valid tickets', async () => {
    const fixture = await seedFixture();
    const booking = await insert('bookings', makeBooking(fixture));

    const t1 = await insert('tickets', {
      bookingId: booking.id,
      showtimeId: fixture.showtimeA.id,
      seatId: fixture.seatA1.id,
      ticketCode: `TC_${randomUUID().replaceAll('-', '').slice(0, 17)}`,
      seatLabel: 'A1',
      price: 50000,
      status: 'valid',
    });
    const t2 = await insert('tickets', {
      bookingId: booking.id,
      showtimeId: fixture.showtimeA.id,
      seatId: fixture.seatA2.id,
      ticketCode: `TC_${randomUUID().replaceAll('-', '').slice(0, 17)}`,
      seatLabel: 'A2',
      price: 50000,
      status: 'checked_in',
    });

    const locked = await repository.lockTicketsForBookingForUpdate(trx, booking.id);
    expect(locked.map((t) => t.id)).toEqual([t1.id, t2.id].sort());

    const cancelledCount = await repository.cancelTicketsByBookingId(trx, booking.id);
    expect(cancelledCount).toBe(1);

    const after = await trx('tickets').where({ bookingId: booking.id });
    expect(after.find((t) => t.id === t1.id).status).toBe('cancelled');
    expect(after.find((t) => t.id === t2.id).status).toBe('checked_in');
  });

  it('findPendingRefundPayments returns only confirmed_payment_id when refund_due_amount > refund_amount', async () => {
    const fixture = await seedFixture();
    const confirmedPaymentId = randomUUID();
    const refundedPaymentId = randomUUID();

    // 1. Booking confirmed rồi cancelled, có refund_due_amount > refund_amount -> PHẢI trả về đúng confirmed_payment_id
    const bDue = await insert(
      'bookings',
      makeBooking(fixture, {
        status: 'cancelled',
        confirmedAt: new Date('2026-12-25T10:00:00Z'),
        confirmedPaymentId,
        totalAmount: 150000,
        refundAmount: 0,
        refundDueAmount: 150000,
      }),
    );
    await insert('booking_payments', {
      bookingId: bDue.id,
      paymentId: confirmedPaymentId,
      amount: 150000,
      status: 'succeeded',
    });

    // 2. Booking đã hoàn đủ (refund_amount === refund_due_amount) -> KHÔNG trả về
    const bSettledPaymentId = randomUUID();
    const bSettled = await insert(
      'bookings',
      makeBooking(fixture, {
        status: 'cancelled',
        confirmedAt: new Date('2026-12-25T10:00:00Z'),
        confirmedPaymentId: bSettledPaymentId,
        totalAmount: 150000,
        refundAmount: 150000,
        refundDueAmount: 150000,
      }),
    );
    await insert('booking_payments', {
      bookingId: bSettled.id,
      paymentId: bSettledPaymentId,
      amount: 150000,
      status: 'succeeded',
    });

    // 3. Booking cancelled nhưng bp.status = 'refunded' -> KHÔNG trả về
    const bAlreadyRefunded = await insert(
      'bookings',
      makeBooking(fixture, {
        status: 'cancelled',
        confirmedAt: new Date('2026-12-25T10:00:00Z'),
        confirmedPaymentId: refundedPaymentId,
        totalAmount: 150000,
        refundAmount: 0,
        refundDueAmount: 150000,
      }),
    );
    await insert('booking_payments', {
      bookingId: bAlreadyRefunded.id,
      paymentId: refundedPaymentId,
      amount: 150000,
      status: 'refunded',
    });

    // 4. Booking cancelled có refund_due_amount = 0 -> KHÔNG trả về confirmed_payment_id
    const bZeroDuePid = randomUUID();
    const bZeroDue = await insert(
      'bookings',
      makeBooking(fixture, {
        status: 'cancelled',
        confirmedAt: new Date('2026-12-25T10:00:00Z'),
        confirmedPaymentId: bZeroDuePid,
        totalAmount: 150000,
        refundAmount: 0,
        refundDueAmount: 0,
      }),
    );
    await insert('booking_payments', {
      bookingId: bZeroDue.id,
      paymentId: bZeroDuePid,
      amount: 150000,
      status: 'succeeded',
    });

    const pending = await repository.findPendingRefundPayments(trx);
    expect(pending).toEqual([
      {
        bookingId: bDue.id,
        paymentId: confirmedPaymentId,
        amount: 150000,
        bookingStatus: 'cancelled',
      },
    ]);
  });
});
