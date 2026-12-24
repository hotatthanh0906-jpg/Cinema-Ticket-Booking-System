import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import knex from 'knex';
import config from '../../knexfile.js';
import { up as upCinemas } from '../../migrations/001_cinemas.js';
import { up as upUsers } from '../../migrations/002_users.js';
import { up as upCatalog } from '../../migrations/003_catalog.js';
import { up as upBooking } from '../../migrations/004_booking.js';
import { createApp } from '../../src/app.js';
import { createSeatHoldService } from '../../src/modules/booking/seat-hold.service.js';
import { createSeatStatusService } from '../../src/modules/booking/seat-status.service.js';
import { getPriceMap } from '../../src/modules/catalog/pricing.service.js';
import { createShowtimeRepository } from '../../src/modules/catalog/showtime.repository.js';
import { getShowtimeForSale } from '../../src/modules/catalog/showtime.service.js';
import { AppError } from '../../src/utils/app-error.js';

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

async function setupIsolatedApp() {
  const connectionString = createConnectionString();
  schema = `seat_wire_${randomUUID().replaceAll('-', '')}`;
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

  const showtimeRepo = createShowtimeRepository(testDb);
  const realGetShowtimeForSale = (showtimeId) =>
    getShowtimeForSale(showtimeId, { repository: showtimeRepo, AppError });
  const realGetPriceMap = (params) =>
    getPriceMap(params, {
      AppError,
      findPriceRules: (ruleParams) => showtimeRepo.findPriceRules(ruleParams),
    });

  const seatStatusService = createSeatStatusService({
    db: testDb,
    getShowtimeForSale: realGetShowtimeForSale,
    getPriceMap: realGetPriceMap,
  });
  const seatHoldService = createSeatHoldService({
    db: testDb,
    getShowtimeForSale: realGetShowtimeForSale,
    getPriceMap: realGetPriceMap,
  });

  const app = createApp({
    dbCheck: async () => true,
    seatStatusService,
    seatHoldService,
  });

  return { app, db: testDb };
}

async function seedShowtimeFixture(db) {
  const [cinema] = await db('cinemas')
    .insert({ name: `Rạp ${randomUUID()}` })
    .returning('*');
  const [room] = await db('rooms').insert({ cinemaId: cinema.id, name: 'Phòng 1' }).returning('*');
  const [seatA1] = await db('seats')
    .insert({ roomId: room.id, rowLabel: 'A', seatNumber: 1, type: 'standard', colSpan: 1 })
    .returning('*');
  const [seatA2] = await db('seats')
    .insert({ roomId: room.id, rowLabel: 'A', seatNumber: 2, type: 'standard', colSpan: 1 })
    .returning('*');
  await db('seats').insert({
    roomId: room.id,
    rowLabel: 'A',
    seatNumber: 3,
    type: 'standard',
    colSpan: 1,
  });
  const [movie] = await db('movies')
    .insert({
      title: 'Phim kiểm thử',
      titleSearch: 'phim kiem thu',
      durationMinutes: 90,
      ageRating: 'P',
      status: 'now_showing',
    })
    .returning('*');

  await db('price_rules').insert([
    {
      cinemaId: null,
      format: '2D',
      seatType: 'standard',
      dayType: 'weekday',
      price: 80000,
    },
    {
      cinemaId: null,
      format: '2D',
      seatType: 'standard',
      dayType: 'weekend',
      price: 95000,
    },
    {
      cinemaId: null,
      format: '2D',
      seatType: 'vip',
      dayType: 'weekday',
      price: 100000,
    },
    {
      cinemaId: null,
      format: '2D',
      seatType: 'vip',
      dayType: 'weekend',
      price: 115000,
    },
    {
      cinemaId: null,
      format: '2D',
      seatType: 'couple',
      dayType: 'weekday',
      price: 190000,
    },
    {
      cinemaId: null,
      format: '2D',
      seatType: 'couple',
      dayType: 'weekend',
      price: 220000,
    },
  ]);

  const startsAt = new Date(Date.now() + 24 * 60 * 60 * 1000);
  const endsAt = new Date(startsAt.getTime() + 90 * 60 * 1000);
  const blockedUntil = new Date(endsAt.getTime() + 15 * 60 * 1000);

  const [onSaleShowtime] = await db('showtimes')
    .insert({
      movieId: movie.id,
      roomId: room.id,
      startsAt,
      endsAt,
      blockedUntil,
      format: '2D',
      languageMode: 'subtitled',
      status: 'on_sale',
    })
    .returning('*');

  const draftStartsAt = new Date(Date.now() + 48 * 60 * 60 * 1000);
  const draftEndsAt = new Date(draftStartsAt.getTime() + 90 * 60 * 1000);
  const [draftShowtime] = await db('showtimes')
    .insert({
      movieId: movie.id,
      roomId: room.id,
      startsAt: draftStartsAt,
      endsAt: draftEndsAt,
      blockedUntil: new Date(draftEndsAt.getTime() + 15 * 60 * 1000),
      format: '2D',
      languageMode: 'subtitled',
      status: 'draft',
    })
    .returning('*');

  return { onSaleShowtime, draftShowtime, seatA1, seatA2 };
}

describe('Seat status & seat hold contract wiring (Postgres)', () => {
  it('xem ghế -> giữ -> xem lại (heldByMe / held) -> nhả', async () => {
    const { app, db } = await setupIsolatedApp();
    const { onSaleShowtime, seatA1 } = await seedShowtimeFixture(db);

    // 1. Xem sơ đồ ghế ban đầu.
    const initial = await request(app).get(`/api/v1/showtimes/${onSaleShowtime.id}/seats`);
    expect(initial.status).toBe(200);
    expect(initial.headers['cache-control']).toBe('no-store');
    expect(initial.body.data.seats[0].status).toBe('available');

    // 2. Guest 1 giữ ghế A1.
    const holdRes = await request(app)
      .post(`/api/v1/showtimes/${onSaleShowtime.id}/holds`)
      .send({ seatIds: [seatA1.id] });
    expect(holdRes.status).toBe(201);
    expect(holdRes.headers['cache-control']).toBe('no-store');
    const { holdId, guestToken } = holdRes.body.data;
    expect(typeof guestToken).toBe('string');

    // 3. Guest 1 xem lại -> heldByMe; Guest 2 xem -> held.
    const asOwner = await request(app)
      .get(`/api/v1/showtimes/${onSaleShowtime.id}/seats`)
      .set('X-Guest-Token', guestToken);
    expect(asOwner.status).toBe(200);
    expect(asOwner.body.data.seats.find((s) => s.id === seatA1.id).status).toBe('heldByMe');

    const asOther = await request(app)
      .get(`/api/v1/showtimes/${onSaleShowtime.id}/seats`)
      .set('X-Guest-Token', 'other-guest-token');
    expect(asOther.status).toBe(200);
    expect(asOther.body.data.seats.find((s) => s.id === seatA1.id).status).toBe('held');

    // 4. Guest 1 nhả ghế -> 204; xem lại -> available.
    const releaseRes = await request(app)
      .delete(`/api/v1/holds/${holdId}`)
      .set('X-Guest-Token', guestToken);
    expect(releaseRes.status).toBe(204);

    const afterRelease = await request(app).get(`/api/v1/showtimes/${onSaleShowtime.id}/seats`);
    expect(afterRelease.status).toBe(200);
    expect(afterRelease.body.data.seats.find((s) => s.id === seatA1.id).status).toBe('available');
  });

  it('suất draft trả 409 INVALID_STATE, suất không tồn tại trả 404 NOT_FOUND', async () => {
    const { app, db } = await setupIsolatedApp();
    const { draftShowtime } = await seedShowtimeFixture(db);

    const draftRes = await request(app).get(`/api/v1/showtimes/${draftShowtime.id}/seats`);
    expect(draftRes.status).toBe(409);
    expect(draftRes.body.error.code).toBe('INVALID_STATE');

    const missingRes = await request(app).get(`/api/v1/showtimes/${randomUUID()}/seats`);
    expect(missingRes.status).toBe(404);
    expect(missingRes.body.error.code).toBe('NOT_FOUND');
  });
});
