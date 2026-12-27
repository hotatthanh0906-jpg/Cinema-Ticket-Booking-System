import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import knex from 'knex';
import config from '../../knexfile.js';
import { up as upCinemas } from '../../migrations/001_cinemas.js';
import { up as upUsers } from '../../migrations/002_users.js';
import { up as upCatalog } from '../../migrations/003_catalog.js';
import { up as upBooking } from '../../migrations/004_booking.js';
import { AppError } from '../../src/utils/app-error.js';
import { findPriceRules } from '../../src/modules/catalog/pricing.repository.js';
import { getPriceMap } from '../../src/modules/catalog/pricing.service.js';
import { createBookingService } from '../../src/modules/booking/booking.service.js';
import { createSeatHoldService } from '../../src/modules/booking/seat-hold.service.js';

const NOW = new Date('2026-12-25T12:00:00.000Z');
const STARTS_AT = new Date('2026-12-25T15:00:00.000Z'); // Fri in Asia/Ho_Chi_Minh => weekend
const ENDS_AT = new Date('2026-12-25T17:00:00.000Z');
const BLOCKED_UNTIL = new Date('2026-12-25T17:15:00.000Z');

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

async function setupPoolMax2() {
  const connectionString = createConnectionString();
  schema = `booking_pool_${randomUUID().replaceAll('-', '')}`;
  await adminDb.schema.createSchema(schema);

  testDb = knex({
    ...config.test,
    searchPath: [schema, 'public'],
    acquireConnectionTimeout: 3000,
    pool: {
      ...config.test.pool,
      min: 1,
      max: 2,
    },
    connection: {
      ...config.test.connection,
      connectionString,
    },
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

async function createRoomWithTenSeats(cinemaId, name) {
  const room = await insert('rooms', { cinemaId, name });
  const seats = [];
  for (let n = 1; n <= 10; n += 1) {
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
  return { room, seats };
}

describe('price lookup connection reuse under constrained pool (max: 2)', () => {
  it('hoàn tất 5 createBooking và 5 createHold song song không timeout khi pool max = 2', async () => {
    await setupPoolMax2();

    const cinema = await insert('cinemas', { name: `Rạp ${randomUUID()}` });
    const movie = await insert('movies', {
      title: 'Phim Test Pool',
      titleSearch: 'phim test pool',
      durationMinutes: 120,
      ageRating: 'T13',
      status: 'now_showing',
    });

    await testDb('price_rules').insert([
      {
        cinemaId: null,
        format: '2D',
        dayType: 'weekend',
        seatType: 'standard',
        price: 95000,
      },
      {
        cinemaId: null,
        format: '2D',
        dayType: 'weekend',
        seatType: 'vip',
        price: 115000,
      },
      {
        cinemaId: null,
        format: '2D',
        dayType: 'weekend',
        seatType: 'couple',
        price: 220000,
      },
    ]);

    const bookingRoom = await createRoomWithTenSeats(cinema.id, 'Phòng 1');
    const holdRoom = await createRoomWithTenSeats(cinema.id, 'Phòng 2');

    const bookingShowtime = await insert('showtimes', {
      movieId: movie.id,
      roomId: bookingRoom.room.id,
      startsAt: STARTS_AT,
      endsAt: ENDS_AT,
      blockedUntil: BLOCKED_UNTIL,
      format: '2D',
      languageMode: 'subtitled',
      status: 'on_sale',
    });
    const holdShowtime = await insert('showtimes', {
      movieId: movie.id,
      roomId: holdRoom.room.id,
      startsAt: STARTS_AT,
      endsAt: ENDS_AT,
      blockedUntil: BLOCKED_UNTIL,
      format: '2D',
      languageMode: 'subtitled',
      status: 'on_sale',
    });

    const showtimeMap = new Map([
      [
        bookingShowtime.id,
        {
          id: bookingShowtime.id,
          movieId: movie.id,
          roomId: bookingRoom.room.id,
          cinemaId: cinema.id,
          startsAt: STARTS_AT,
          endsAt: ENDS_AT,
          format: '2D',
          languageMode: 'subtitled',
          status: 'on_sale',
          room: { id: bookingRoom.room.id, name: bookingRoom.room.name },
        },
      ],
      [
        holdShowtime.id,
        {
          id: holdShowtime.id,
          movieId: movie.id,
          roomId: holdRoom.room.id,
          cinemaId: cinema.id,
          startsAt: STARTS_AT,
          endsAt: ENDS_AT,
          format: '2D',
          languageMode: 'subtitled',
          status: 'on_sale',
          room: { id: holdRoom.room.id, name: holdRoom.room.name },
        },
      ],
    ]);

    const bookingUsers = [];
    const holdUsers = [];
    for (let i = 0; i < 5; i += 1) {
      bookingUsers.push(
        await insert('users', {
          email: `book-${i}-${randomUUID()}@example.com`,
          passwordHash: 'hash',
          fullName: `Booker ${i}`,
          role: 'customer',
          status: 'active',
        }),
      );
      holdUsers.push(
        await insert('users', {
          email: `hold-${i}-${randomUUID()}@example.com`,
          passwordHash: 'hash',
          fullName: `Holder ${i}`,
          role: 'customer',
          status: 'active',
        }),
      );
    }

    // Dùng pricing.service.js + pricing.repository.js thật, nhưng trỏ fallback DB về pool max=2 của test.
    const realGetPriceMap = (params) =>
      getPriceMap(params, {
        AppError,
        findPriceRules: (ruleParams, conn) => findPriceRules(ruleParams, conn ?? testDb),
      });

    const holdService = createSeatHoldService({
      db: testDb,
      getShowtimeForSale: async (id) => showtimeMap.get(id),
      getPriceMap: realGetPriceMap,
      now: () => NOW,
    });

    const bookingService = createBookingService({
      db: testDb,
      getPriceMap: realGetPriceMap,
      now: () => NOW,
    });

    // Chuẩn bị 5 hold trên Phòng 1 (mỗi hold 2 ghế liền kề để không tạo ghế lẻ).
    const holdsToBook = [];
    for (let i = 0; i < 5; i += 1) {
      const seatIds = [bookingRoom.seats[i * 2].id, bookingRoom.seats[i * 2 + 1].id];
      const actor = { type: 'user', userId: bookingUsers[i].id };
      const hold = await holdService.createHold({
        showtimeId: bookingShowtime.id,
        seatIds,
        actor,
      });
      holdsToBook.push({ holdId: hold.holdId, actor });
    }

    // Chạy đồng thời 5 createBooking (Phòng 1) và 5 createHold (Phòng 2) trên pool max=2.
    const bookingPromises = holdsToBook.map(({ holdId, actor }) =>
      bookingService.createBooking({
        holdId,
        contact: CONTACT,
        combos: [],
        actor,
      }),
    );

    const holdPromises = holdUsers.map((user, i) =>
      holdService.createHold({
        showtimeId: holdShowtime.id,
        seatIds: [holdRoom.seats[i * 2].id, holdRoom.seats[i * 2 + 1].id],
        actor: { type: 'user', userId: user.id },
      }),
    );

    const results = await Promise.all([...bookingPromises, ...holdPromises]);
    const bookingResults = results.slice(0, 5);
    const holdResults = results.slice(5);

    expect(bookingResults).toHaveLength(5);
    for (const result of bookingResults) {
      expect(result.created).toBe(true);
      expect(result.booking.status).toBe('pending_payment');
      expect(result.booking.seatAmount).toBe(190000);
      expect(result.booking.totalAmount).toBe(190000);
    }

    expect(holdResults).toHaveLength(5);
    for (const result of holdResults) {
      expect(result.holdId).toBeTruthy();
      expect(result.seatAmount).toBe(190000);
    }
  }, 15000);
});
