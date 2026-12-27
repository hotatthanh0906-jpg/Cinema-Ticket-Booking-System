import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import knex from 'knex';
import config from '../../knexfile.js';
import { up as upCinemas } from '../../migrations/001_cinemas.js';
import { up as upUsers } from '../../migrations/002_users.js';
import { up as upCatalog } from '../../migrations/003_catalog.js';
import { down, up } from '../../migrations/004_booking.js';
import { up as upConfirmedPayment } from '../../migrations/006_booking_confirmed_payment.js';
import { up as upPaymentInitiating } from '../../migrations/007_booking_payment_initiating.js';
import {
  down as downRefundDue,
  up as upRefundDue,
} from '../../migrations/008_booking_refund_due.js';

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

async function createIsolatedBooking() {
  const schema = `booking_test_${randomUUID().replaceAll('-', '')}`;
  await trx.schema.createSchema(schema);
  await trx.raw("SELECT set_config('search_path', quote_ident(?) || ', public', true)", [schema]);
  await upCinemas(trx);
  await upUsers(trx);
  await upCatalog(trx);
  await up(trx);
  return schema;
}

async function insert(table, values, client = trx) {
  const [row] = await client(table).insert(values).returning('*');
  return row;
}

async function expectPgError(action, code) {
  let caught = null;
  await trx
    .transaction(async (sp) => {
      try {
        await action(sp);
      } catch (error) {
        caught = error;
      }
      throw new Error('rollback savepoint');
    })
    .catch(() => {});
  expect(caught).toMatchObject({ code });
}

async function seedFixture() {
  const cinema = await insert('cinemas', { name: `Rạp ${randomUUID()}` });
  const room = await insert('rooms', { cinemaId: cinema.id, name: 'Phòng 1' });
  const seatA1 = await insert('seats', {
    roomId: room.id,
    rowLabel: 'A',
    seatNumber: 1,
    type: 'standard',
    colSpan: 1,
  });
  const seatA2 = await insert('seats', {
    roomId: room.id,
    rowLabel: 'A',
    seatNumber: 2,
    type: 'standard',
    colSpan: 1,
  });
  const movie = await insert('movies', {
    title: 'Phim thử',
    titleSearch: 'phim thu',
    durationMinutes: 90,
    ageRating: 'P',
    status: 'now_showing',
  });
  const startsAt = new Date('2026-12-25T12:00:00Z');
  const endsAt = new Date('2026-12-25T13:30:00Z');
  const blockedUntil = new Date('2026-12-25T13:45:00Z');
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
  const user = await insert('users', {
    email: `user-${randomUUID()}@example.com`,
    passwordHash: 'hashed-password',
    fullName: 'Nguyễn Văn An',
    role: 'customer',
    status: 'active',
  });
  const combo = await insert('combos', {
    name: 'Combo 1 người',
    price: 79000,
    isActive: true,
  });

  return { cinema, room, seatA1, seatA2, movie, showtime, user, combo };
}

function makeBooking(fixture, overrides = {}) {
  return {
    code: `C${randomUUID().replaceAll('-', '').slice(0, 7).toUpperCase()}`,
    userId: fixture.user.id,
    guestTokenHash: null,
    contactName: 'Nguyễn Văn An',
    contactEmail: 'an@example.com',
    contactPhone: '0901234567',
    showtimeId: fixture.showtime.id,
    status: 'pending_payment',
    seatAmount: 95000,
    comboAmount: 0,
    totalAmount: 95000,
    refundAmount: 0,
    expiresAt: new Date('2026-12-25T12:10:00Z'),
    ...overrides,
  };
}

describe('004_booking migration', () => {
  it('1. creates all six booking tables, timestamps, and expected indexes', async () => {
    const schema = await createIsolatedBooking();

    const tables = await trx('pg_tables').where({ schemaname: schema }).pluck('tablename');
    expect(tables).toEqual(
      expect.arrayContaining([
        'seat_holds',
        'bookings',
        'booking_seats',
        'booking_combos',
        'tickets',
        'booking_payments',
      ]),
    );

    const timestamps = await trx('information_schema.columns')
      .where({ tableSchema: schema })
      .whereIn('table_name', [
        'seat_holds',
        'bookings',
        'booking_seats',
        'booking_combos',
        'tickets',
        'booking_payments',
      ])
      .whereIn('column_name', ['created_at', 'updated_at'])
      .select('table_name', 'column_name', 'is_nullable', 'column_default');
    expect(timestamps).toHaveLength(12);
    for (const column of timestamps) {
      expect(column.isNullable).toBe('NO');
      expect(column.columnDefault).toBeTruthy();
    }

    const indexes = await trx('pg_indexes').where({ schemaname: schema }).pluck('indexname');
    expect(indexes).toEqual(
      expect.arrayContaining(['bookings_user_created_idx', 'uq_tickets_active_seat']),
    );
  });

  it('2. rejects explicit NULL for required columns on bookings', async () => {
    await createIsolatedBooking();
    const fixture = await seedFixture();

    await expectPgError(
      (sp) => insert('bookings', makeBooking(fixture, { code: null }), sp),
      '23502',
    );
    await expectPgError(
      (sp) => insert('bookings', makeBooking(fixture, { showtimeId: null }), sp),
      '23502',
    );
    await expectPgError(
      (sp) => insert('bookings', makeBooking(fixture, { status: null }), sp),
      '23502',
    );
    await expectPgError(
      (sp) => insert('bookings', makeBooking(fixture, { seatAmount: null }), sp),
      '23502',
    );
    await expectPgError(
      (sp) => insert('bookings', makeBooking(fixture, { totalAmount: null }), sp),
      '23502',
    );
    await expectPgError(
      (sp) => insert('bookings', makeBooking(fixture, { refundAmount: null }), sp),
      '23502',
    );
  });

  it('3. enforces CHECK constraint for bookings.status', async () => {
    await createIsolatedBooking();
    const fixture = await seedFixture();

    for (const status of ['pending_payment', 'confirmed', 'cancelled', 'expired']) {
      const row = await insert('bookings', makeBooking(fixture, { status }));
      expect(row.status).toBe(status);
    }

    await expectPgError(
      (sp) => insert('bookings', makeBooking(fixture, { status: 'invalid_status' }), sp),
      '23514',
    );
  });

  it('4. rejects negative amounts on bookings, booking_seats, booking_combos, tickets, booking_payments', async () => {
    await createIsolatedBooking();
    const fixture = await seedFixture();
    const booking = await insert('bookings', makeBooking(fixture));

    await expectPgError(
      (sp) => insert('bookings', makeBooking(fixture, { seatAmount: -1 }), sp),
      '23514',
    );
    await expectPgError(
      (sp) => insert('bookings', makeBooking(fixture, { totalAmount: -100 }), sp),
      '23514',
    );
    await expectPgError(
      (sp) => insert('bookings', makeBooking(fixture, { refundAmount: -1 }), sp),
      '23514',
    );

    await expectPgError(
      (sp) =>
        insert(
          'booking_seats',
          {
            bookingId: booking.id,
            seatId: fixture.seatA1.id,
            seatLabel: 'A1',
            seatType: 'standard',
            price: -1,
          },
          sp,
        ),
      '23514',
    );

    await expectPgError(
      (sp) =>
        insert(
          'booking_combos',
          {
            bookingId: booking.id,
            comboId: fixture.combo.id,
            name: 'Combo 1 người',
            quantity: 0,
            unitPrice: 79000,
          },
          sp,
        ),
      '23514',
    );
    await expectPgError(
      (sp) =>
        insert(
          'booking_combos',
          {
            bookingId: booking.id,
            comboId: fixture.combo.id,
            name: 'Combo 1 người',
            quantity: 1,
            unitPrice: -5,
          },
          sp,
        ),
      '23514',
    );

    await expectPgError(
      (sp) =>
        insert(
          'tickets',
          {
            bookingId: booking.id,
            showtimeId: fixture.showtime.id,
            seatId: fixture.seatA1.id,
            ticketCode: `T${randomUUID().replaceAll('-', '').slice(0, 19)}`,
            seatLabel: 'A1',
            price: -10,
          },
          sp,
        ),
      '23514',
    );

    await expectPgError(
      (sp) =>
        insert(
          'booking_payments',
          {
            bookingId: booking.id,
            paymentId: randomUUID(),
            amount: -1,
            status: 'pending',
          },
          sp,
        ),
      '23514',
    );
  });

  it('5. enforces UNIQUE booking code and UNIQUE ticket code', async () => {
    await createIsolatedBooking();
    const fixture = await seedFixture();
    const booking1 = await insert('bookings', makeBooking(fixture, { code: 'DUPCODE1' }));

    await expectPgError(
      (sp) => insert('bookings', makeBooking(fixture, { code: 'DUPCODE1' }), sp),
      '23505',
    );

    await insert('tickets', {
      bookingId: booking1.id,
      showtimeId: fixture.showtime.id,
      seatId: fixture.seatA1.id,
      ticketCode: 'TICKETCODE0000000001',
      seatLabel: 'A1',
      price: 95000,
    });

    await expectPgError(
      (sp) =>
        insert(
          'tickets',
          {
            bookingId: booking1.id,
            showtimeId: fixture.showtime.id,
            seatId: fixture.seatA2.id,
            ticketCode: 'TICKETCODE0000000001',
            seatLabel: 'A2',
            price: 95000,
          },
          sp,
        ),
      '23505',
    );
  });

  it('6. enforces partial UNIQUE index uq_tickets_active_seat while allowing reuse after cancel', async () => {
    await createIsolatedBooking();
    const fixture = await seedFixture();
    const booking = await insert('bookings', makeBooking(fixture));

    const first = await insert('tickets', {
      bookingId: booking.id,
      showtimeId: fixture.showtime.id,
      seatId: fixture.seatA1.id,
      ticketCode: 'ACTIVE_TICKET_000001',
      seatLabel: 'A1',
      price: 95000,
      status: 'valid',
    });

    await expectPgError(
      (sp) =>
        insert(
          'tickets',
          {
            bookingId: booking.id,
            showtimeId: fixture.showtime.id,
            seatId: fixture.seatA1.id,
            ticketCode: 'ACTIVE_TICKET_000002',
            seatLabel: 'A1',
            price: 95000,
            status: 'checked_in',
          },
          sp,
        ),
      '23505',
    );

    await trx('tickets').where({ id: first.id }).update({ status: 'cancelled' });

    const replacement = await insert('tickets', {
      bookingId: booking.id,
      showtimeId: fixture.showtime.id,
      seatId: fixture.seatA1.id,
      ticketCode: 'ACTIVE_TICKET_000003',
      seatLabel: 'A1',
      price: 95000,
      status: 'valid',
    });
    expect(replacement.status).toBe('valid');
  });

  it('7. rejects NULL ticket status and invalid ticket status values', async () => {
    await createIsolatedBooking();
    const fixture = await seedFixture();
    const booking = await insert('bookings', makeBooking(fixture));

    await expectPgError(
      (sp) =>
        insert(
          'tickets',
          {
            bookingId: booking.id,
            showtimeId: fixture.showtime.id,
            seatId: fixture.seatA1.id,
            ticketCode: 'NULL_STATUS_00000001',
            seatLabel: 'A1',
            price: 95000,
            status: null,
          },
          sp,
        ),
      '23502',
    );

    await expectPgError(
      (sp) =>
        insert(
          'tickets',
          {
            bookingId: booking.id,
            showtimeId: fixture.showtime.id,
            seatId: fixture.seatA1.id,
            ticketCode: 'BAD_STATUS_000000001',
            seatLabel: 'A1',
            price: 95000,
            status: 'refunded',
          },
          sp,
        ),
      '23514',
    );
  });

  it('8. enforces CHECK and UNIQUE payment_id on booking_payments', async () => {
    await createIsolatedBooking();
    const fixture = await seedFixture();
    const booking = await insert('bookings', makeBooking(fixture));
    const paymentId = randomUUID();

    for (const status of ['pending', 'succeeded', 'failed', 'refunded']) {
      const row = await insert('booking_payments', {
        bookingId: booking.id,
        paymentId: status === 'pending' ? paymentId : randomUUID(),
        amount: 95000,
        status,
      });
      expect(row.status).toBe(status);
    }

    await expectPgError(
      (sp) =>
        insert(
          'booking_payments',
          {
            bookingId: booking.id,
            paymentId,
            amount: 95000,
            status: 'succeeded',
          },
          sp,
        ),
      '23505',
    );

    await expectPgError(
      (sp) =>
        insert(
          'booking_payments',
          {
            bookingId: booking.id,
            paymentId: randomUUID(),
            amount: 95000,
            status: null,
          },
          sp,
        ),
      '23502',
    );

    await expectPgError(
      (sp) =>
        insert(
          'booking_payments',
          {
            bookingId: booking.id,
            paymentId: randomUUID(),
            amount: 95000,
            status: 'unknown',
          },
          sp,
        ),
      '23514',
    );
  });

  it('9. enforces seat_holds owner CHECK and UNIQUE (showtime_id, seat_id)', async () => {
    await createIsolatedBooking();
    const fixture = await seedFixture();
    const expiresAt = new Date('2026-12-25T12:10:00Z');

    await expectPgError(
      (sp) =>
        insert(
          'seat_holds',
          {
            holdId: randomUUID(),
            showtimeId: fixture.showtime.id,
            seatId: fixture.seatA1.id,
            userId: null,
            guestTokenHash: null,
            expiresAt,
          },
          sp,
        ),
      '23514',
    );

    await insert('seat_holds', {
      holdId: randomUUID(),
      showtimeId: fixture.showtime.id,
      seatId: fixture.seatA1.id,
      userId: fixture.user.id,
      guestTokenHash: null,
      expiresAt,
    });

    await expectPgError(
      (sp) =>
        insert(
          'seat_holds',
          {
            holdId: randomUUID(),
            showtimeId: fixture.showtime.id,
            seatId: fixture.seatA1.id,
            userId: null,
            guestTokenHash: 'guest-hash',
            expiresAt,
          },
          sp,
        ),
      '23505',
    );
  });

  it('10. enforces foreign keys to showtimes, seats, users, and combos', async () => {
    await createIsolatedBooking();
    const fixture = await seedFixture();
    const booking = await insert('bookings', makeBooking(fixture));

    await expectPgError(
      (sp) => insert('bookings', makeBooking(fixture, { showtimeId: randomUUID() }), sp),
      '23503',
    );
    await expectPgError(
      (sp) => insert('bookings', makeBooking(fixture, { userId: randomUUID() }), sp),
      '23503',
    );
    await expectPgError(
      (sp) =>
        insert(
          'booking_seats',
          {
            bookingId: booking.id,
            seatId: randomUUID(),
            seatLabel: 'Z9',
            seatType: 'standard',
            price: 95000,
          },
          sp,
        ),
      '23503',
    );
    await expectPgError(
      (sp) =>
        insert(
          'booking_combos',
          {
            bookingId: booking.id,
            comboId: randomUUID(),
            name: 'Unknown',
            quantity: 1,
            unitPrice: 50000,
          },
          sp,
        ),
      '23503',
    );
  });

  it('11. cascades delete from bookings to booking_seats and booking_combos', async () => {
    await createIsolatedBooking();
    const fixture = await seedFixture();
    const booking = await insert('bookings', makeBooking(fixture));

    await insert('booking_seats', {
      bookingId: booking.id,
      seatId: fixture.seatA1.id,
      seatLabel: 'A1',
      seatType: 'standard',
      price: 95000,
    });
    await insert('booking_combos', {
      bookingId: booking.id,
      comboId: fixture.combo.id,
      name: 'Combo 1 người',
      quantity: 2,
      unitPrice: 79000,
    });

    await trx('bookings').where({ id: booking.id }).del();

    expect(await trx('booking_seats').where({ bookingId: booking.id })).toHaveLength(0);
    expect(await trx('booking_combos').where({ bookingId: booking.id })).toHaveLength(0);
  });

  it('12. enforces UNIQUE (booking_id, seat_id) on booking_seats', async () => {
    await createIsolatedBooking();
    const fixture = await seedFixture();
    const booking = await insert('bookings', makeBooking(fixture));

    await insert('booking_seats', {
      bookingId: booking.id,
      seatId: fixture.seatA1.id,
      seatLabel: 'A1',
      seatType: 'standard',
      price: 95000,
    });

    await expectPgError(
      (sp) =>
        insert(
          'booking_seats',
          {
            bookingId: booking.id,
            seatId: fixture.seatA1.id,
            seatLabel: 'A1',
            seatType: 'standard',
            price: 95000,
          },
          sp,
        ),
      '23505',
    );
  });

  it('13. supports guest booking with null user_id and citext contact_email', async () => {
    await createIsolatedBooking();
    const fixture = await seedFixture();

    const booking = await insert(
      'bookings',
      makeBooking(fixture, {
        userId: null,
        guestTokenHash: 'guest-token-sha256',
        contactEmail: 'Guest@Example.COM',
      }),
    );

    const found = await trx('bookings').where({ contactEmail: 'guest@example.com' }).first();
    expect(found.id).toBe(booking.id);
    expect(found.userId).toBeNull();
  });

  it('14. rolls back all six tables cleanly and reapplies up()', async () => {
    const schema = await createIsolatedBooking();

    await down(trx);
    const remaining = await trx('pg_tables')
      .where({ schemaname: schema })
      .whereIn('tablename', [
        'seat_holds',
        'bookings',
        'booking_seats',
        'booking_combos',
        'tickets',
        'booking_payments',
      ]);
    expect(remaining).toHaveLength(0);

    // Tolerate repeat rollback.
    await down(trx);

    await up(trx);
    const recreated = await trx('pg_tables')
      .where({ schemaname: schema })
      .whereIn('tablename', [
        'seat_holds',
        'bookings',
        'booking_seats',
        'booking_combos',
        'tickets',
        'booking_payments',
      ]);
    expect(recreated).toHaveLength(6);
  });
});

describe('008_booking_refund_due migration', () => {
  async function createBookingWith008() {
    await createIsolatedBooking();
    await upConfirmedPayment(trx);
    await upPaymentInitiating(trx);
    await upRefundDue(trx);
  }

  it('adds refund_due_amount defaulting to 0 and enforces 0 <= refund_due_amount <= total_amount', async () => {
    await createBookingWith008();
    const fixture = await seedFixture();

    const defaultRow = await insert('bookings', makeBooking(fixture, { totalAmount: 95000 }));
    expect(defaultRow.refundDueAmount).toBe(0);

    const fullDue = await insert(
      'bookings',
      makeBooking(fixture, { totalAmount: 95000, refundDueAmount: 95000 }),
    );
    expect(fullDue.refundDueAmount).toBe(95000);

    await expectPgError(
      (sp) =>
        insert('bookings', makeBooking(fixture, { totalAmount: 95000, refundDueAmount: -1 }), sp),
      '23514',
    );

    await expectPgError(
      (sp) =>
        insert(
          'bookings',
          makeBooking(fixture, { totalAmount: 95000, refundDueAmount: 95001 }),
          sp,
        ),
      '23514',
    );

    await expectPgError(
      (sp) =>
        insert('bookings', makeBooking(fixture, { totalAmount: 95000, refundDueAmount: null }), sp),
      '23502',
    );
  });

  it('rolls back refund_due_amount cleanly and reapplies up()', async () => {
    await createBookingWith008();

    await downRefundDue(trx);
    const hasColumnAfterDown = await trx.schema.hasColumn('bookings', 'refund_due_amount');
    expect(hasColumnAfterDown).toBe(false);

    // Tolerate repeat rollback.
    await downRefundDue(trx);

    await upRefundDue(trx);
    const hasColumnAfterUp = await trx.schema.hasColumn('bookings', 'refund_due_amount');
    expect(hasColumnAfterUp).toBe(true);
  });
});
