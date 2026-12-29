import { randomUUID } from 'node:crypto';
import pino from 'pino';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import knex from 'knex';
import { signWebhookPayload } from '@cinema/shared/webhooks';
import config from '../../knexfile.js';
import { up as upCinemas } from '../../migrations/001_cinemas.js';
import { up as upUsers } from '../../migrations/002_users.js';
import { up as upCatalog } from '../../migrations/003_catalog.js';
import { up as upBooking } from '../../migrations/004_booking.js';
import { up as upWebhooks } from '../../migrations/005_webhooks.js';
import { up as upBookingConfirmedPayment } from '../../migrations/006_booking_confirmed_payment.js';
import { up as upBookingPaymentInitiating } from '../../migrations/007_booking_payment_initiating.js';
import { up as upBookingRefundDue } from '../../migrations/008_booking_refund_due.js';
import { createApp } from '../../src/app.js';
import { createBookingService } from '../../src/modules/booking/booking.service.js';
import { createSeatHoldService } from '../../src/modules/booking/seat-hold.service.js';
import { createWebhookRepository } from '../../src/modules/webhooks/payment.repository.js';

const NOW = new Date('2026-12-25T12:00:00.000Z');
const DEFAULT_PRICES = { standard: 80000, vip: 100000, couple: 190000 };
const WEBHOOK_SECRET = 'test-webhook-secret-32-chars-minimum-012345';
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

async function setupIsolatedApp({ bookingRateLimit } = {}) {
  const connectionString = createConnectionString();
  schema = `booking_routes_${randomUUID().replaceAll('-', '')}`;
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
  const otherCinema = await insert('cinemas', { name: `Rạp khác ${randomUUID()}` });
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
    title: 'Phim HTTP Test',
    titleSearch: 'phim http test',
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

  const customer = await insert('users', {
    email: `cust-${randomUUID()}@example.com`,
    passwordHash: 'hash',
    fullName: 'Khách',
    role: 'customer',
    status: 'active',
  });
  const staff = await insert('users', {
    email: `staff-${randomUUID()}@example.com`,
    passwordHash: 'hash',
    fullName: 'Nhân viên',
    role: 'staff',
    cinemaId: cinema.id,
    status: 'active',
  });
  const manager = await insert('users', {
    email: `mgr-${randomUUID()}@example.com`,
    passwordHash: 'hash',
    fullName: 'Quản lý',
    role: 'manager',
    cinemaId: cinema.id,
    status: 'active',
  });
  const otherManager = await insert('users', {
    email: `mgr2-${randomUUID()}@example.com`,
    passwordHash: 'hash',
    fullName: 'Quản lý khác',
    role: 'manager',
    cinemaId: otherCinema.id,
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
    createPayment: vi.fn().mockImplementation(async ({ bookingId, amount, currency }) => ({
      data: { paymentId: randomUUID(), bookingId, amount, currency, status: 'pending' },
    })),
    simulatePayment: vi.fn().mockResolvedValue({ data: { status: 'pending' } }),
    refundPayment: vi.fn().mockResolvedValue({ data: { status: 'refunded' } }),
  };

  const notificationClient = {
    sendBookingConfirmation: vi.fn().mockResolvedValue({ data: { queued: true } }),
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
    now: () => NOW,
  });

  // Giả lập optionalAuthenticate đọc header x-test-user (JSON) để kiểm thử đầy đủ phân quyền role.
  const optionalAuthenticate = (req, _res, next) => {
    const raw = req.get('x-test-user');
    if (raw) {
      req.user = JSON.parse(raw);
      if (!req.get('Authorization')) {
        req.headers.authorization = 'Bearer test-token';
      }
    }
    next();
  };

  const app = createApp({
    db: testDb,
    logger: pino({ level: 'silent' }),
    dbCheck: async () => true,
    seatHoldService: holdService,
    bookingService,
    webhookRepository: createWebhookRepository(testDb),
    webhookSecret: WEBHOOK_SECRET,
    optionalAuthenticate,
    bookingRateLimit,
  });

  return {
    app,
    holdService,
    showtime,
    seats: [seat1, seat2],
    customer,
    staff,
    manager,
    otherManager,
    admin,
    paymentClient,
    notificationClient,
  };
}

describe('Booking & payment HTTP routes + webhook (3.5g)', () => {
  it('luồng đầy đủ guest: 201 createBooking -> 200 idempotent -> 200 GET -> 201 payment -> 200 reuse -> 202 simulate -> webhook xác nhận vé', async () => {
    const { app, holdService, showtime, seats, notificationClient } = await setupIsolatedApp();
    const hold = await holdService.createHold({
      showtimeId: showtime.id,
      seatIds: [seats[0].id, seats[1].id],
      actor: null,
    });

    const createRes = await request(app)
      .post('/api/v1/bookings')
      .set('X-Guest-Token', hold.guestToken)
      .send({ holdId: hold.holdId, contact: CONTACT });
    expect(createRes.status).toBe(201);
    expect(createRes.headers['cache-control']).toBe('no-store');
    expect(createRes.headers.location).toBe(`/api/v1/bookings/${createRes.body.data.id}`);
    expect(createRes.body.data.status).toBe('pending_payment');
    expect(createRes.body.data.tickets).toEqual([]);

    const bookingId = createRes.body.data.id;
    const totalAmount = createRes.body.data.totalAmount;

    const replayRes = await request(app)
      .post('/api/v1/bookings')
      .set('X-Guest-Token', hold.guestToken)
      .send({ holdId: hold.holdId, contact: CONTACT });
    expect(replayRes.status).toBe(200);
    expect(replayRes.body.data.id).toBe(bookingId);

    const getRes = await request(app)
      .get(`/api/v1/bookings/${bookingId}`)
      .set('X-Guest-Token', hold.guestToken);
    expect(getRes.status).toBe(200);
    expect(getRes.headers['cache-control']).toBe('no-store');

    const payRes = await request(app)
      .post(`/api/v1/bookings/${bookingId}/payments`)
      .set('X-Guest-Token', hold.guestToken);
    expect(payRes.status).toBe(201);
    expect(payRes.headers['cache-control']).toBe('no-store');
    const paymentId = payRes.body.data.paymentId;

    const payReuseRes = await request(app)
      .post(`/api/v1/bookings/${bookingId}/payments`)
      .set('X-Guest-Token', hold.guestToken);
    expect(payReuseRes.status).toBe(200);
    expect(payReuseRes.body.data.paymentId).toBe(paymentId);

    const simRes = await request(app)
      .post(`/api/v1/bookings/${bookingId}/payments/${paymentId}/simulate`)
      .set('X-Guest-Token', hold.guestToken)
      .send({ outcome: 'success' });
    expect(simRes.status).toBe(202);
    expect(simRes.body.data).toEqual({ paymentId, status: 'pending' });

    // Gửi webhook đúng chữ ký HMAC -> xác nhận đặt chỗ và tạo vé.
    const eventPayload = {
      eventId: randomUUID(),
      type: 'payment.succeeded',
      paymentId,
      bookingId,
      amount: totalAmount,
      currency: 'VND',
      occurredAt: NOW.toISOString(),
    };
    const rawBody = JSON.stringify(eventPayload);
    const timestamp = String(Math.floor(Date.now() / 1000));
    const signature = signWebhookPayload({
      rawBody,
      timestamp,
      secret: WEBHOOK_SECRET,
    });

    const webhookRes = await request(app)
      .post('/internal/webhooks/payment')
      .set('Content-Type', 'application/json')
      .set('X-Webhook-Id', eventPayload.eventId)
      .set('X-Webhook-Timestamp', timestamp)
      .set('X-Webhook-Signature', signature)
      .send(rawBody);
    expect(webhookRes.status).toBe(200);
    expect(webhookRes.body.data).toEqual({ received: true, duplicate: false });
    expect(notificationClient.sendBookingConfirmation).toHaveBeenCalledTimes(1);

    const afterConfirm = await request(app)
      .get(`/api/v1/bookings/${bookingId}`)
      .set('X-Guest-Token', hold.guestToken);
    expect(afterConfirm.status).toBe(200);
    expect(afterConfirm.body.data.status).toBe('confirmed');
    expect(afterConfirm.body.data.tickets).toHaveLength(2);
  });

  it('kiểm tra 401, 403 (staff bị chặn), 404 (sai chủ / manager rạp khác), 409 (hết hạn), 422 (sai payload)', async () => {
    const { app, holdService, showtime, seats, customer, staff, manager, otherManager, admin } =
      await setupIsolatedApp();

    const hold = await holdService.createHold({
      showtimeId: showtime.id,
      seatIds: [seats[0].id, seats[1].id],
      actor: { type: 'user', userId: customer.id },
    });

    // 401 thiếu danh tính
    const unauth = await request(app)
      .post('/api/v1/bookings')
      .send({ holdId: hold.holdId, contact: CONTACT });
    expect(unauth.status).toBe(401);

    // 403 staff không được tạo đặt chỗ hay thanh toán
    const staffHeader = JSON.stringify({
      id: staff.id,
      role: 'staff',
      cinemaId: staff.cinemaId,
    });
    const staffCreate = await request(app)
      .post('/api/v1/bookings')
      .set('x-test-user', staffHeader)
      .send({ holdId: hold.holdId, contact: CONTACT });
    expect(staffCreate.status).toBe(403);

    // 422 sai payload
    const badBody = await request(app)
      .post('/api/v1/bookings')
      .set('x-test-user', JSON.stringify({ id: customer.id, role: 'customer', cinemaId: null }))
      .send({ holdId: 'not-a-uuid', contact: CONTACT });
    expect(badBody.status).toBe(422);

    // Tạo booking hợp lệ bằng customer
    const created = await request(app)
      .post('/api/v1/bookings')
      .set('x-test-user', JSON.stringify({ id: customer.id, role: 'customer', cinemaId: null }))
      .send({ holdId: hold.holdId, contact: CONTACT });
    expect(created.status).toBe(201);
    const bookingId = created.body.data.id;

    // 403 staff bị chặn GET, POST payment, simulate
    expect(
      (await request(app).get(`/api/v1/bookings/${bookingId}`).set('x-test-user', staffHeader))
        .status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/v1/bookings/${bookingId}/payments`)
          .set('x-test-user', staffHeader)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(app)
          .post(`/api/v1/bookings/${bookingId}/payments/${randomUUID()}/simulate`)
          .set('x-test-user', staffHeader)
          .send({ outcome: 'success' })
      ).status,
    ).toBe(403);

    // 404 sai chủ (guest token khác) và manager rạp khác
    expect(
      (await request(app).get(`/api/v1/bookings/${bookingId}`).set('X-Guest-Token', 'wrong-token'))
        .status,
    ).toBe(404);
    expect(
      (
        await request(app)
          .get(`/api/v1/bookings/${bookingId}`)
          .set(
            'x-test-user',
            JSON.stringify({
              id: otherManager.id,
              role: 'manager',
              cinemaId: otherManager.cinemaId,
            }),
          )
      ).status,
    ).toBe(404);

    // 200 manager cùng rạp & admin
    expect(
      (
        await request(app)
          .get(`/api/v1/bookings/${bookingId}`)
          .set(
            'x-test-user',
            JSON.stringify({ id: manager.id, role: 'manager', cinemaId: manager.cinemaId }),
          )
      ).status,
    ).toBe(200);
    expect(
      (
        await request(app)
          .get(`/api/v1/bookings/${bookingId}`)
          .set('x-test-user', JSON.stringify({ id: admin.id, role: 'admin', cinemaId: null }))
      ).status,
    ).toBe(200);

    // 409 booking hết hạn khi tạo payment
    await testDb('bookings')
      .where({ id: bookingId })
      .update({ expiresAt: new Date(NOW.getTime() - 1000) });
    const expiredPay = await request(app)
      .post(`/api/v1/bookings/${bookingId}/payments`)
      .set('x-test-user', JSON.stringify({ id: customer.id, role: 'customer', cinemaId: null }));
    expect(expiredPay.status).toBe(409);
  });

  it('trả 429 RATE_LIMITED kèm Retry-After khi vượt giới hạn tạo booking hoặc payment', async () => {
    const { app } = await setupIsolatedApp({
      bookingRateLimit: {
        createBooking: { windowMs: 60_000, actorMax: 1, ipMax: 10 },
        createPayment: { windowMs: 60_000, actorMax: 1, ipMax: 10 },
      },
    });

    const firstBooking = await request(app)
      .post('/api/v1/bookings')
      .set('X-Guest-Token', 'rl-guest-1')
      .send({ holdId: randomUUID(), contact: CONTACT });
    expect(firstBooking.status).toBe(404);

    const limitedBooking = await request(app)
      .post('/api/v1/bookings')
      .set('X-Guest-Token', 'rl-guest-1')
      .send({ holdId: randomUUID(), contact: CONTACT });
    expect(limitedBooking.status).toBe(429);
    expect(limitedBooking.body.error.code).toBe('RATE_LIMITED');
    expect(limitedBooking.headers['retry-after']).toBeTruthy();

    const firstPayment = await request(app)
      .post(`/api/v1/bookings/${randomUUID()}/payments`)
      .set('X-Guest-Token', 'rl-guest-2');
    expect(firstPayment.status).toBe(404);

    const limitedPayment = await request(app)
      .post(`/api/v1/bookings/${randomUUID()}/payments`)
      .set('X-Guest-Token', 'rl-guest-2');
    expect(limitedPayment.status).toBe(429);
    expect(limitedPayment.body.error.code).toBe('RATE_LIMITED');
    expect(limitedPayment.headers['retry-after']).toBeTruthy();
  });
});
