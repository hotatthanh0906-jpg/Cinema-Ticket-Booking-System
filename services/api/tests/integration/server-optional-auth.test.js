import { randomUUID } from 'node:crypto';
import pino from 'pino';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import knex from 'knex';
import config from '../../knexfile.js';
import { up as upCinemas } from '../../migrations/001_cinemas.js';
import { up as upUsers } from '../../migrations/002_users.js';
import { up as upCatalog } from '../../migrations/003_catalog.js';
import { up as upBooking } from '../../migrations/004_booking.js';
import { up as upWebhooks } from '../../migrations/005_webhooks.js';
import { up as upBookingConfirmedPayment } from '../../migrations/006_booking_confirmed_payment.js';
import { up as upBookingPaymentInitiating } from '../../migrations/007_booking_payment_initiating.js';
import { up as upBookingRefundDue } from '../../migrations/008_booking_refund_due.js';
import { loadJwtConfig } from '../../src/config/jwt-config.js';
import { createServerApp } from '../../src/create-server-app.js';
import { signAccessToken } from '../../src/utils/access-token.js';

const NOW = new Date('2026-12-25T12:00:00.000Z');
const DEFAULT_PRICES = { standard: 80000, vip: 100000, couple: 190000 };
const JWT_CONFIG = loadJwtConfig({
  JWT_SECRET: 'test-jwt-secret-key-with-at-least-32-bytes-length-123456',
  JWT_ISSUER: 'cinema-core',
  JWT_AUDIENCE: 'cinema-web',
  ACCESS_TOKEN_TTL_SECONDS: '900',
});
const CONTACT = {
  fullName: 'Nguyễn Văn An',
  email: 'an@example.com',
  phone: '0901234567',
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

async function setupServerApp({ holdRateLimit } = {}) {
  const connectionString = createConnectionString();
  schema = `srv_opt_auth_${randomUUID().replaceAll('-', '')}`;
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
  await upWebhooks(testDb);
  await upBookingConfirmedPayment(testDb);
  await upBookingPaymentInitiating(testDb);
  await upBookingRefundDue(testDb);

  const insert = async (table, values) => {
    const [row] = await testDb(table).insert(values).returning('*');
    return row;
  };

  const cinema = await insert('cinemas', { name: `Rạp ${randomUUID()}` });
  const room = await insert('rooms', { cinemaId: cinema.id, name: 'Phòng 1' });
  const seats = [];
  for (let n = 1; n <= 6; n += 1) {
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
    title: 'Phim Auth Thật',
    titleSearch: 'phim auth that',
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

  const customer1 = await insert('users', {
    email: `c1-${randomUUID()}@example.com`,
    passwordHash: 'hash-1',
    fullName: 'Khách 1',
    role: 'customer',
    status: 'active',
    emailVerifiedAt: NOW,
  });
  const customer2 = await insert('users', {
    email: `c2-${randomUUID()}@example.com`,
    passwordHash: 'hash-2',
    fullName: 'Khách 2',
    role: 'customer',
    status: 'active',
    emailVerifiedAt: NOW,
  });

  const { app } = createServerApp({
    db: testDb,
    logger: pino({ level: 'silent' }),
    jwtConfig: JWT_CONFIG,
    dbCheck: async () => true,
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
    ...(holdRateLimit ? { holdRateLimit } : {}),
  });

  const token1 = await signAccessToken({ id: customer1.id, role: 'customer' }, JWT_CONFIG);
  const token2 = await signAccessToken({ id: customer2.id, role: 'customer' }, JWT_CONFIG);

  return { app, showtime, seats, customer1, customer2, token1, token2 };
}

describe('server.js optionalAuthenticate wiring (36b)', () => {
  it('user có JWT thật giữ ghế (heldByMe), đặt chỗ và xem booking; khách vẫn chạy; token sai trả 401', async () => {
    const { app, showtime, seats, customer1, token1 } = await setupServerApp();

    // 1. User với token thật giữ ghế -> không trả guestToken.
    const holdRes = await request(app)
      .post(`/api/v1/showtimes/${showtime.id}/holds`)
      .set('Authorization', `Bearer ${token1}`)
      .send({ seatIds: [seats[0].id, seats[1].id] });
    expect(holdRes.status).toBe(201);
    expect(holdRes.body.data.guestToken).toBeUndefined();
    const holdId = holdRes.body.data.holdId;

    // 2. User xem sơ đồ ghế -> ghế của mình phải hiện heldByMe.
    const statusRes = await request(app)
      .get(`/api/v1/showtimes/${showtime.id}/seats`)
      .set('Authorization', `Bearer ${token1}`);
    expect(statusRes.status).toBe(200);
    const seat0 = statusRes.body.data.seats.find((s) => s.id === seats[0].id);
    const seat1 = statusRes.body.data.seats.find((s) => s.id === seats[1].id);
    expect(seat0.status).toBe('heldByMe');
    expect(seat1.status).toBe('heldByMe');

    // 3. User tạo đặt chỗ từ holdId -> gắn user_id đúng.
    const createRes = await request(app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${token1}`)
      .send({ holdId, contact: CONTACT });
    expect(createRes.status).toBe(201);
    const bookingId = createRes.body.data.id;
    const dbBooking = await testDb('bookings').where({ id: bookingId }).first();
    expect(dbBooking.userId).toBe(customer1.id);

    // 4. User xem lại booking của mình -> 200.
    const getRes = await request(app)
      .get(`/api/v1/bookings/${bookingId}`)
      .set('Authorization', `Bearer ${token1}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.id).toBe(bookingId);

    // 5. Token sai -> 401 trên cả 3 nhóm route (seats, holds, bookings).
    expect(
      (
        await request(app)
          .get(`/api/v1/showtimes/${showtime.id}/seats`)
          .set('Authorization', 'Bearer invalid-jwt-token')
      ).status,
    ).toBe(401);
    expect(
      (
        await request(app)
          .post(`/api/v1/showtimes/${showtime.id}/holds`)
          .set('Authorization', 'Bearer invalid-jwt-token')
          .send({ seatIds: [seats[2].id, seats[3].id] })
      ).status,
    ).toBe(401);
    expect(
      (
        await request(app)
          .get(`/api/v1/bookings/${bookingId}`)
          .set('Authorization', 'Bearer invalid-jwt-token')
      ).status,
    ).toBe(401);

    // 6. Khách (không Authorization) vẫn giữ ghế, đặt chỗ và xem booking bình thường.
    const guestHoldRes = await request(app)
      .post(`/api/v1/showtimes/${showtime.id}/holds`)
      .send({ seatIds: [seats[2].id, seats[3].id] });
    expect(guestHoldRes.status).toBe(201);
    expect(guestHoldRes.body.data.guestToken).toBeTruthy();

    const guestBookingRes = await request(app)
      .post('/api/v1/bookings')
      .set('X-Guest-Token', guestHoldRes.body.data.guestToken)
      .send({ holdId: guestHoldRes.body.data.holdId, contact: CONTACT });
    expect(guestBookingRes.status).toBe(201);

    const guestGetRes = await request(app)
      .get(`/api/v1/bookings/${guestBookingRes.body.data.id}`)
      .set('X-Guest-Token', guestHoldRes.body.data.guestToken);
    expect(guestGetRes.status).toBe(200);
  });

  it('rate limit giữ ghế phân biệt đúng theo req.user.id (hai user cùng IP không chặn nhau)', async () => {
    const { app, showtime, seats, token1, token2 } = await setupServerApp({
      holdRateLimit: { windowMs: 60_000, actorMax: 1, ipMax: 10 },
    });

    const u1First = await request(app)
      .post(`/api/v1/showtimes/${showtime.id}/holds`)
      .set('Authorization', `Bearer ${token1}`)
      .send({ seatIds: [seats[0].id, seats[1].id] });
    expect(u1First.status).toBe(201);

    // User 1 bị 429 ở lần 2.
    const u1Second = await request(app)
      .post(`/api/v1/showtimes/${showtime.id}/holds`)
      .set('Authorization', `Bearer ${token1}`)
      .send({ seatIds: [seats[2].id, seats[3].id] });
    expect(u1Second.status).toBe(429);

    // User 2 cùng IP vẫn giữ ghế thành công (chứng minh rate limit key theo req.user.id).
    const u2First = await request(app)
      .post(`/api/v1/showtimes/${showtime.id}/holds`)
      .set('Authorization', `Bearer ${token2}`)
      .send({ seatIds: [seats[2].id, seats[3].id] });
    expect(u2First.status).toBe(201);
  });
});
