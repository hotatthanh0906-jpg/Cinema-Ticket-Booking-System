import { randomUUID } from 'node:crypto';
import pino from 'pino';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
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
import { cancelBookingResponseSchema } from '../../src/modules/booking/booking.schema.js';
import { signAccessToken } from '../../src/utils/access-token.js';

const NOW = new Date('2026-12-25T10:00:00.000Z');
const FIVE_HOURS_LATER = new Date('2026-12-25T15:00:00.000Z');
const DEFAULT_PRICES = { standard: 100000, vip: 120000, couple: 220000 };
const JWT_CONFIG = loadJwtConfig({
  JWT_SECRET: 'test-jwt-secret-key-with-at-least-32-bytes-length-123456',
  JWT_ISSUER: 'cinema-core',
  JWT_AUDIENCE: 'cinema-web',
  ACCESS_TOKEN_TTL_SECONDS: '900',
});
const CONTACT = {
  fullName: 'Nguyễn Văn An',
  email: 'nguyen@gmail.com',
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

async function setupServerFixture() {
  const connectionString = createConnectionString();
  schema = `booking_cancel_routes_${randomUUID().replaceAll('-', '')}`;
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
    title: 'Phim Test Routes 3.6',
    titleSearch: 'phim test routes 3.6',
    durationMinutes: 100,
    ageRating: 'P',
    status: 'now_showing',
  });
  const endsAt = new Date(FIVE_HOURS_LATER.getTime() + 100 * 60 * 1000);
  const showtime = await insert('showtimes', {
    movieId: movie.id,
    roomId: roomA.id,
    startsAt: FIVE_HOURS_LATER,
    endsAt,
    blockedUntil: new Date(endsAt.getTime() + 15 * 60 * 1000),
    format: '2D',
    languageMode: 'subtitled',
    status: 'on_sale',
  });

  const customerA = await insert('users', {
    email: `cust-a-${randomUUID()}@example.com`,
    passwordHash: 'hash',
    fullName: 'Customer A',
    role: 'customer',
    status: 'active',
    emailVerifiedAt: NOW,
  });
  const customerB = await insert('users', {
    email: `cust-b-${randomUUID()}@example.com`,
    passwordHash: 'hash',
    fullName: 'Customer B',
    role: 'customer',
    status: 'active',
    emailVerifiedAt: NOW,
  });
  const managerA = await insert('users', {
    email: `mgr-a-${randomUUID()}@example.com`,
    passwordHash: 'hash',
    fullName: 'Manager A',
    role: 'manager',
    cinemaId: cinemaA.id,
    status: 'active',
    emailVerifiedAt: NOW,
  });
  const managerB = await insert('users', {
    email: `mgr-b-${randomUUID()}@example.com`,
    passwordHash: 'hash',
    fullName: 'Manager B',
    role: 'manager',
    cinemaId: cinemaB.id,
    status: 'active',
    emailVerifiedAt: NOW,
  });
  const staffA = await insert('users', {
    email: `staff-a-${randomUUID()}@example.com`,
    passwordHash: 'hash',
    fullName: 'Staff A',
    role: 'staff',
    cinemaId: cinemaA.id,
    status: 'active',
    emailVerifiedAt: NOW,
  });
  const admin = await insert('users', {
    email: `admin-${randomUUID()}@example.com`,
    passwordHash: 'hash',
    fullName: 'Admin',
    role: 'admin',
    status: 'active',
    emailVerifiedAt: NOW,
  });

  const paymentClient = {
    createPayment: vi.fn(async () => ({ data: { paymentId: randomUUID() } })),
    simulatePayment: vi.fn(async () => ({ data: { status: 'pending' } })),
    refundPayment: vi.fn(async () => ({ data: { status: 'refunded' } })),
  };
  const notificationClient = {
    sendBookingConfirmation: vi.fn(async () => ({ ok: true })),
    sendBookingCancellation: vi.fn(async () => ({ ok: true })),
  };

  const { app, bookingService } = createServerApp({
    db: testDb,
    logger: pino({ enabled: false }),
    jwtConfig: JWT_CONFIG,
    getShowtimeForSale: async () => ({
      id: showtime.id,
      roomId: roomA.id,
      cinemaId: cinemaA.id,
      startsAt: FIVE_HOURS_LATER,
      endsAt,
      format: '2D',
      status: 'on_sale',
    }),
    getPriceMap: async () => DEFAULT_PRICES,
    paymentClient,
    notificationClient,
    now: () => NOW,
  });

  const tokenOf = (user) =>
    signAccessToken({ id: user.id, role: user.role, cinemaId: user.cinemaId ?? null }, JWT_CONFIG);

  return {
    app,
    bookingService,
    paymentClient,
    cinemaA,
    cinemaB,
    seat1,
    seat2,
    showtime,
    tokenCustomerA: await tokenOf(customerA),
    tokenCustomerB: await tokenOf(customerB),
    tokenManagerA: await tokenOf(managerA),
    tokenManagerB: await tokenOf(managerB),
    tokenStaffA: await tokenOf(staffA),
    tokenAdmin: await tokenOf(admin),
  };
}

describe('Booking cancel, lookup & history HTTP routes (3.6e, via createServerApp)', () => {
  it('luồng customer + route cũ không bị che + IDOR + manager/admin/staff permissions', async () => {
    const f = await setupServerFixture();

    // 1. Route cũ vẫn hoạt động: tạo hold -> POST /bookings -> GET /bookings/:id -> createPayment
    const holdRes = await request(f.app)
      .post(`/api/v1/showtimes/${f.showtime.id}/holds`)
      .set('Authorization', `Bearer ${f.tokenCustomerA}`)
      .send({ seatIds: [f.seat1.id, f.seat2.id] });
    expect(holdRes.status).toBe(201);

    const createRes = await request(f.app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${f.tokenCustomerA}`)
      .send({ holdId: holdRes.body.data.holdId, contact: CONTACT, combos: [] });
    expect(createRes.status).toBe(201);
    const booking = createRes.body.data;

    const getOldRes = await request(f.app)
      .get(`/api/v1/bookings/${booking.id}`)
      .set('Authorization', `Bearer ${f.tokenCustomerA}`);
    expect(getOldRes.status).toBe(200);
    expect(getOldRes.headers['cache-control']).toBe('no-store');

    const payRes = await request(f.app)
      .post(`/api/v1/bookings/${booking.id}/payments`)
      .set('Authorization', `Bearer ${f.tokenCustomerA}`);
    expect(payRes.status).toBe(201);
    await f.bookingService.confirmPayment({
      bookingId: booking.id,
      paymentId: payRes.body.data.paymentId,
      amount: booking.totalAmount,
    });

    // 2. Customer A xem lịch sử và chi tiết /me/bookings
    const listRes = await request(f.app)
      .get('/api/v1/me/bookings?page=1&pageSize=20&sort=createdAt:desc')
      .set('Authorization', `Bearer ${f.tokenCustomerA}`);
    expect(listRes.status).toBe(200);
    expect(listRes.headers['cache-control']).toBe('no-store');
    expect(listRes.body.meta).toEqual({ page: 1, pageSize: 20, total: 1, totalPages: 1 });
    expect(listRes.body.data[0]).toMatchObject({
      id: booking.id,
      code: booking.code,
      status: 'confirmed',
      totalAmount: booking.totalAmount,
    });

    const detailRes = await request(f.app)
      .get(`/api/v1/me/bookings/${booking.id}`)
      .set('Authorization', `Bearer ${f.tokenCustomerA}`);
    expect(detailRes.status).toBe(200);
    expect(detailRes.headers['cache-control']).toBe('no-store');

    // 3. Phân quyền 401 / 403 / 404
    expect((await request(f.app).get('/api/v1/me/bookings')).status).toBe(401);
    expect(
      (
        await request(f.app)
          .get('/api/v1/me/bookings')
          .set('Authorization', `Bearer ${f.tokenManagerA}`)
      ).status,
    ).toBe(403);
    expect(
      (
        await request(f.app)
          .get(`/api/v1/me/bookings/${booking.id}`)
          .set('Authorization', `Bearer ${f.tokenCustomerB}`)
      ).status,
    ).toBe(404);
    expect(
      (
        await request(f.app)
          .post(`/api/v1/me/bookings/${booking.id}/cancel`)
          .set('Authorization', `Bearer ${f.tokenCustomerB}`)
      ).status,
    ).toBe(404);

    // 4. Admin / manager / staff trên /bookings và /bookings/:id/cancel
    expect(
      (
        await request(f.app)
          .get('/api/v1/bookings')
          .set('Authorization', `Bearer ${f.tokenCustomerA}`)
      ).status,
    ).toBe(403);
    expect(
      (await request(f.app).get('/api/v1/bookings').set('Authorization', `Bearer ${f.tokenStaffA}`))
        .status,
    ).toBe(403);

    const mgrBList = await request(f.app)
      .get('/api/v1/bookings')
      .set('Authorization', `Bearer ${f.tokenManagerB}`);
    expect(mgrBList.status).toBe(200);
    expect(mgrBList.body.data).toHaveLength(0);

    const mgrBOutOfScope = await request(f.app)
      .post(`/api/v1/bookings/${booking.id}/cancel`)
      .set('Authorization', `Bearer ${f.tokenManagerB}`);
    expect(mgrBOutOfScope.status).toBe(404);

    const adminList = await request(f.app)
      .get('/api/v1/bookings')
      .set('Authorization', `Bearer ${f.tokenAdmin}`);
    expect(adminList.status).toBe(200);
    expect(adminList.headers['cache-control']).toBe('no-store');
    expect(adminList.body.data).toHaveLength(1);

    // 5. Manager A hủy hộ thành công
    const cancelRes = await request(f.app)
      .post(`/api/v1/bookings/${booking.id}/cancel`)
      .set('Authorization', `Bearer ${f.tokenManagerA}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.headers['cache-control']).toBe('no-store');
    expect(cancelRes.body.data.status).toBe('cancelled');
    expect(cancelBookingResponseSchema.safeParse(cancelRes.body).success).toBe(true);
    expect(
      cancelBookingResponseSchema.safeParse({
        data: { ...cancelRes.body.data, extraUnexpectedField: true },
      }).success,
    ).toBe(false);
    expect(f.paymentClient.refundPayment).toHaveBeenCalledWith(payRes.body.data.paymentId, {
      amount: booking.totalAmount,
      requestId: expect.any(String),
    });
  });

  it('POST /me/bookings/:id/cancel trả 200 khớp chặt cancelBookingResponseSchema (có refundAmount, cancelledAt)', async () => {
    const f = await setupServerFixture();
    const holdRes = await request(f.app)
      .post(`/api/v1/showtimes/${f.showtime.id}/holds`)
      .set('Authorization', `Bearer ${f.tokenCustomerA}`)
      .send({ seatIds: [f.seat1.id, f.seat2.id] });
    const createRes = await request(f.app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${f.tokenCustomerA}`)
      .send({ holdId: holdRes.body.data.holdId, contact: CONTACT, combos: [] });
    const booking = createRes.body.data;

    const cancelRes = await request(f.app)
      .post(`/api/v1/me/bookings/${booking.id}/cancel`)
      .set('Authorization', `Bearer ${f.tokenCustomerA}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.headers['cache-control']).toBe('no-store');
    expect(cancelRes.body.data.status).toBe('expired');
    expect(cancelBookingResponseSchema.safeParse(cancelRes.body).success).toBe(true);
    expect(
      cancelBookingResponseSchema.safeParse({
        data: { ...cancelRes.body.data, extraUnexpectedField: true },
      }).success,
    ).toBe(false);
  });

  it('guest lookup/cancel: validate 422, sai code và sai email cùng trả 404 giống hệt, rate limit 5 req/phút/IP trả 429', async () => {
    const f = await setupServerFixture();

    const holdRes = await request(f.app)
      .post(`/api/v1/showtimes/${f.showtime.id}/holds`)
      .send({ seatIds: [f.seat1.id, f.seat2.id] });
    const guestToken = holdRes.body.data.guestToken;
    const createRes = await request(f.app)
      .post('/api/v1/bookings')
      .set('X-Guest-Token', guestToken)
      .send({ holdId: holdRes.body.data.holdId, contact: CONTACT, combos: [] });
    const booking = createRes.body.data;

    // 1. Validate 422
    const badRes = await request(f.app)
      .post('/api/v1/guest/bookings/lookup')
      .send({ code: '', email: 'not-an-email' });
    expect(badRes.status).toBe(422);
    expect(badRes.body.error.code).toBe('VALIDATION_ERROR');

    // 2. Sai code và sai email trả cùng status/code/message (request 2 & 3 trong hạn mức 5/phút)
    const wrongCode = await request(f.app)
      .post('/api/v1/guest/bookings/lookup')
      .send({ code: 'NOPE9999', email: CONTACT.email });
    const wrongEmail = await request(f.app)
      .post('/api/v1/guest/bookings/lookup')
      .send({ code: booking.code, email: 'wrong@gmail.com' });
    expect(wrongCode.status).toBe(404);
    expect(wrongEmail.status).toBe(404);
    expect(wrongCode.body.error.code).toBe('NOT_FOUND');
    expect(wrongEmail.body.error.code).toBe('NOT_FOUND');
    expect(wrongEmail.body.error.message).toBe(wrongCode.body.error.message);

    // 3. Lookup đúng (request 4): che email/SĐT + Cache-Control: no-store
    const okLookup = await request(f.app)
      .post('/api/v1/guest/bookings/lookup')
      .send({ code: booking.code, email: 'NGUYEN@GMAIL.COM' });
    expect(okLookup.status).toBe(200);
    expect(okLookup.headers['cache-control']).toBe('no-store');
    expect(okLookup.body.data.contactEmail).toBe('n***@gmail.com');
    expect(okLookup.body.data.contactPhone).toBe('*********567');

    // 4. Cancel pending_payment đúng (request 5) -> expired + cancelled_at
    const okCancel = await request(f.app)
      .post('/api/v1/guest/bookings/cancel')
      .send({ code: booking.code, email: CONTACT.email });
    expect(okCancel.status).toBe(200);
    expect(okCancel.headers['cache-control']).toBe('no-store');
    expect(okCancel.body.data.status).toBe('expired');

    // 5. Request thứ 6 trong 1 phút -> 429 RATE_LIMITED + Retry-After + no-store
    const limited = await request(f.app)
      .post('/api/v1/guest/bookings/lookup')
      .send({ code: booking.code, email: CONTACT.email });
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
    expect(limited.headers['retry-after']).toBeTruthy();
    expect(limited.headers['cache-control']).toBe('no-store');
  });

  it('POST /bookings/:id/cancel với expectedStatus lệch (đơn đã confirmed) trả 409 INVALID_STATE, giữ nguyên đơn/vé và không gọi hoàn tiền', async () => {
    const f = await setupServerFixture();
    const holdRes = await request(f.app)
      .post(`/api/v1/showtimes/${f.showtime.id}/holds`)
      .set('Authorization', `Bearer ${f.tokenCustomerA}`)
      .send({ seatIds: [f.seat1.id, f.seat2.id] });
    const createRes = await request(f.app)
      .post('/api/v1/bookings')
      .set('Authorization', `Bearer ${f.tokenCustomerA}`)
      .send({ holdId: holdRes.body.data.holdId, contact: CONTACT, combos: [] });
    const booking = createRes.body.data;

    // Khách thanh toán thành công và webhook chuyển đơn sang confirmed sau lần GET trước đó
    const payRes = await request(f.app)
      .post(`/api/v1/bookings/${booking.id}/payments`)
      .set('Authorization', `Bearer ${f.tokenCustomerA}`)
      .send({});
    await f.bookingService.confirmPayment({
      bookingId: booking.id,
      paymentId: payRes.body.data.paymentId,
      amount: booking.totalAmount,
    });
    f.paymentClient.refundPayment.mockClear();

    const mismatchRes = await request(f.app)
      .post(`/api/v1/bookings/${booking.id}/cancel`)
      .set('Authorization', `Bearer ${f.tokenManagerA}`)
      .send({ expectedStatus: 'pending_payment' });
    expect(mismatchRes.status).toBe(409);
    expect(mismatchRes.body.error.code).toBe('INVALID_STATE');
    expect(f.paymentClient.refundPayment).not.toHaveBeenCalled();

    const dbBooking = await testDb('bookings').where({ id: booking.id }).first('status');
    const dbTickets = await testDb('tickets').where({ bookingId: booking.id }).select('status');
    expect(dbBooking.status).toBe('confirmed');
    expect(dbTickets).toHaveLength(2);
    expect(dbTickets.every((t) => t.status === 'valid')).toBe(true);

    // Khi nhân viên xác nhận lại đúng trạng thái confirmed thì hủy thành công
    const okRes = await request(f.app)
      .post(`/api/v1/bookings/${booking.id}/cancel`)
      .set('Authorization', `Bearer ${f.tokenManagerA}`)
      .send({ expectedStatus: 'confirmed' });
    expect(okRes.status).toBe(200);
    expect(okRes.body.data.status).toBe('cancelled');
    expect(f.paymentClient.refundPayment).toHaveBeenCalledTimes(1);
  });
});
