import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import knex from 'knex';
import pino from 'pino';
import request from 'supertest';
import config from '../../knexfile.js';
import { up as upCinemas } from '../../migrations/001_cinemas.js';
import { up as upUsers } from '../../migrations/002_users.js';
import { up as upCatalog } from '../../migrations/003_catalog.js';
import { up as upBooking } from '../../migrations/004_booking.js';
import { createApp } from '../../src/app.js';
import { createAuthenticate } from '../../src/middlewares/authenticate.js';
import { createCheckInRepository } from '../../src/modules/operations/check-in.repository.js';
import { createCheckInService } from '../../src/modules/operations/check-in.service.js';
import { signAccessToken } from '../../src/utils/access-token.js';

const STARTS_AT = new Date('2026-12-25T13:30:00.000Z');
const ENDS_AT = new Date('2026-12-25T15:30:00.000Z');
const BLOCKED_UNTIL = new Date('2026-12-25T15:45:00.000Z');

const jwtConfig = {
  secretKey: new TextEncoder().encode('test-jwt-secret-key-at-least-32-bytes-long'),
  issuer: 'cinema-core',
  audience: 'cinema-web',
  accessTokenTtlSeconds: 900,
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

async function setupIsolatedDb() {
  const connectionString = createConnectionString();
  schema = `ops_${randomUUID().replaceAll('-', '')}`;
  await adminDb.schema.createSchema(schema);

  testDb = knex({
    ...config.test,
    searchPath: [schema, 'public'],
    pool: { ...config.test.pool, min: 1, max: 5 },
    connection: { ...config.test.connection, connectionString },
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

async function seedFixture() {
  const cinema1 = await insert('cinemas', { name: `Rạp Q1 ${randomUUID()}` });
  const cinema2 = await insert('cinemas', { name: `Rạp CG ${randomUUID()}` });

  const room1 = await insert('rooms', { cinemaId: cinema1.id, name: 'Phòng 1' });
  const seatA1 = await insert('seats', {
    roomId: room1.id,
    rowLabel: 'A',
    seatNumber: 1,
    type: 'standard',
    colSpan: 1,
  });
  const seatA2 = await insert('seats', {
    roomId: room1.id,
    rowLabel: 'A',
    seatNumber: 2,
    type: 'standard',
    colSpan: 1,
  });

  const movie = await insert('movies', {
    title: 'Mùa Hè Trên Phố Cổ',
    titleSearch: 'mua he tren pho co',
    durationMinutes: 120,
    ageRating: 'T13',
    status: 'now_showing',
  });

  const showtime = await insert('showtimes', {
    movieId: movie.id,
    roomId: room1.id,
    startsAt: STARTS_AT,
    endsAt: ENDS_AT,
    blockedUntil: BLOCKED_UNTIL,
    format: '2D',
    languageMode: 'subtitled',
    status: 'on_sale',
  });

  const now = new Date();
  const staff1 = await insert('users', {
    email: `staff1-${randomUUID()}@cinema.test`,
    passwordHash: 'hash',
    fullName: 'Nhân viên Rạp 1',
    role: 'staff',
    cinemaId: cinema1.id,
    status: 'active',
    emailVerifiedAt: now,
  });
  const staff2 = await insert('users', {
    email: `staff2-${randomUUID()}@cinema.test`,
    passwordHash: 'hash',
    fullName: 'Nhân viên Rạp 2',
    role: 'staff',
    cinemaId: cinema2.id,
    status: 'active',
    emailVerifiedAt: now,
  });
  const admin = await insert('users', {
    email: `admin-${randomUUID()}@cinema.test`,
    passwordHash: 'hash',
    fullName: 'Quản trị viên',
    role: 'admin',
    cinemaId: null,
    status: 'active',
    emailVerifiedAt: now,
  });
  const customer = await insert('users', {
    email: `cust-${randomUUID()}@example.test`,
    passwordHash: 'hash',
    fullName: 'Nguyễn Văn An',
    role: 'customer',
    cinemaId: null,
    status: 'active',
    emailVerifiedAt: now,
  });

  const booking = await insert('bookings', {
    code: `C${randomUUID().replaceAll('-', '').slice(0, 7).toUpperCase()}`,
    userId: customer.id,
    contactName: 'Nguyễn Văn An',
    contactEmail: 'nguyenan@gmail.com',
    contactPhone: '0901234567',
    showtimeId: showtime.id,
    status: 'confirmed',
    seatAmount: 160000,
    comboAmount: 0,
    totalAmount: 160000,
    refundAmount: 0,
    expiresAt: STARTS_AT,
  });

  const ticket1 = await insert('tickets', {
    bookingId: booking.id,
    showtimeId: showtime.id,
    seatId: seatA1.id,
    ticketCode: `TKT${randomUUID().replaceAll('-', '').slice(0, 17).toUpperCase()}`,
    seatLabel: 'A1',
    price: 80000,
    status: 'valid',
  });
  const ticket2 = await insert('tickets', {
    bookingId: booking.id,
    showtimeId: showtime.id,
    seatId: seatA2.id,
    ticketCode: `TKT${randomUUID().replaceAll('-', '').slice(0, 17).toUpperCase()}`,
    seatLabel: 'A2',
    price: 80000,
    status: 'valid',
  });

  return {
    cinema1,
    cinema2,
    room1,
    showtime,
    staff1,
    staff2,
    admin,
    customer,
    booking,
    ticket1,
    ticket2,
  };
}

function buildApp(currentTime = new Date('2026-12-25T13:00:00.000Z')) {
  const authenticate = createAuthenticate({
    jwtConfig,
    repository: {
      findUserForAuth(id) {
        return testDb('users')
          .select('id', 'role', 'cinema_id', 'status', 'locked_until', 'email_verified_at')
          .where({ id })
          .first();
      },
    },
  });

  const checkInService = createCheckInService({
    repository: createCheckInRepository(testDb),
    now: () => currentTime,
  });

  return createApp({
    db: testDb,
    logger: pino({ level: 'silent' }),
    dbCheck: async () => {},
    authenticate,
    checkInService,
  });
}

async function tokenFor(user) {
  return signAccessToken({ id: user.id, role: user.role, cinemaId: user.cinemaId }, jwtConfig);
}

describe('Operations API: POST /check-ins & GET /showtimes/:id/attendees', () => {
  it('staff soát vé thành công (200) và quét lần 2 trả 409 TICKET_ALREADY_USED', async () => {
    await setupIsolatedDb();
    const { staff1, ticket1 } = await seedFixture();
    const app = buildApp(new Date('2026-12-25T13:00:00.000Z')); // 30 phút trước giờ chiếu
    const token = await tokenFor(staff1);

    const firstRes = await request(app)
      .post('/api/v1/check-ins')
      .set('Authorization', `Bearer ${token}`)
      .send({ ticketCode: ticket1.ticketCode });

    expect(firstRes.status).toBe(200);
    expect(firstRes.headers['cache-control']).toBe('no-store');
    expect(firstRes.body.data).toMatchObject({
      ticketCode: ticket1.ticketCode,
      seatLabel: 'A1',
      movieTitle: 'Mùa Hè Trên Phố Cổ',
      roomName: 'Phòng 1',
      startsAt: STARTS_AT.toISOString(),
      checkedInAt: '2026-12-25T13:00:00.000Z',
    });

    const secondRes = await request(app)
      .post('/api/v1/check-ins')
      .set('Authorization', `Bearer ${token}`)
      .send({ ticketCode: ticket1.ticketCode });

    expect(secondRes.status).toBe(409);
    expect(secondRes.body.error.code).toBe('TICKET_ALREADY_USED');
  });

  it('hai máy quét cùng một vé song song chỉ một máy thành công (200) và máy kia 409 TICKET_ALREADY_USED', async () => {
    await setupIsolatedDb();
    const { staff1, ticket1 } = await seedFixture();
    const app = buildApp(new Date('2026-12-25T13:00:00.000Z'));
    const token = await tokenFor(staff1);

    const [r1, r2] = await Promise.all([
      request(app)
        .post('/api/v1/check-ins')
        .set('Authorization', `Bearer ${token}`)
        .send({ ticketCode: ticket1.ticketCode }),
      request(app)
        .post('/api/v1/check-ins')
        .set('Authorization', `Bearer ${token}`)
        .send({ ticketCode: ticket1.ticketCode }),
    ]);

    const statuses = [r1.status, r2.status].sort();
    expect(statuses).toEqual([200, 409]);
    const failed = r1.status === 409 ? r1 : r2;
    expect(failed.body.error.code).toBe('TICKET_ALREADY_USED');
    expect(failed.body.error.message).toContain('2026-12-25T13:00:00.000Z');
  });

  it('từ chối 404 khi staff rạp khác soát vé (chống IDOR) và cho phép admin (200)', async () => {
    await setupIsolatedDb();
    const { staff2, admin, ticket1 } = await seedFixture();
    const app = buildApp(new Date('2026-12-25T13:00:00.000Z'));

    const staff2Res = await request(app)
      .post('/api/v1/check-ins')
      .set('Authorization', `Bearer ${await tokenFor(staff2)}`)
      .send({ ticketCode: ticket1.ticketCode });
    expect(staff2Res.status).toBe(404);
    expect(staff2Res.body.error.code).toBe('NOT_FOUND');

    const adminRes = await request(app)
      .post('/api/v1/check-ins')
      .set('Authorization', `Bearer ${await tokenFor(admin)}`)
      .send({ ticketCode: ticket1.ticketCode });
    expect(adminRes.status).toBe(200);
  });

  it('trả 409 INVALID_STATE khi ngoài khung giờ soát vé (trước 60 phút hoặc sau khi kết thúc)', async () => {
    await setupIsolatedDb();
    const { staff1, ticket1 } = await seedFixture();
    const token = await tokenFor(staff1);

    // 61 phút trước giờ chiếu
    const earlyApp = buildApp(new Date('2026-12-25T12:29:00.000Z'));
    const earlyRes = await request(earlyApp)
      .post('/api/v1/check-ins')
      .set('Authorization', `Bearer ${token}`)
      .send({ ticketCode: ticket1.ticketCode });
    expect(earlyRes.status).toBe(409);
    expect(earlyRes.body.error.code).toBe('INVALID_STATE');

    // 1 phút sau khi suất kết thúc
    const lateApp = buildApp(new Date('2026-12-25T15:31:00.000Z'));
    const lateRes = await request(lateApp)
      .post('/api/v1/check-ins')
      .set('Authorization', `Bearer ${token}`)
      .send({ ticketCode: ticket1.ticketCode });
    expect(lateRes.status).toBe(409);
    expect(lateRes.body.error.code).toBe('INVALID_STATE');
  });

  it('trả 401 khi chưa đăng nhập và 403 khi customer gọi API soát vé', async () => {
    await setupIsolatedDb();
    const { customer, ticket1 } = await seedFixture();
    const app = buildApp();

    const unauth = await request(app)
      .post('/api/v1/check-ins')
      .send({ ticketCode: ticket1.ticketCode });
    expect(unauth.status).toBe(401);

    const forbidden = await request(app)
      .post('/api/v1/check-ins')
      .set('Authorization', `Bearer ${await tokenFor(customer)}`)
      .send({ ticketCode: ticket1.ticketCode });
    expect(forbidden.status).toBe(403);
    expect(forbidden.body.error.code).toBe('FORBIDDEN');
  });

  it('GET /api/v1/showtimes/:id/attendees trả danh sách che thông tin, phân trang và chặn sai rạp (404)', async () => {
    await setupIsolatedDb();
    const { staff1, staff2, showtime, ticket1 } = await seedFixture();
    const app = buildApp(new Date('2026-12-25T13:00:00.000Z'));
    const token1 = await tokenFor(staff1);

    await request(app)
      .post('/api/v1/check-ins')
      .set('Authorization', `Bearer ${token1}`)
      .send({ ticketCode: ticket1.ticketCode });

    const listRes = await request(app)
      .get(`/api/v1/showtimes/${showtime.id}/attendees?page=1&pageSize=10`)
      .set('Authorization', `Bearer ${token1}`);

    expect(listRes.status).toBe(200);
    expect(listRes.headers['cache-control']).toBe('no-store');
    expect(listRes.body.meta).toEqual({
      page: 1,
      pageSize: 10,
      total: 2,
      totalPages: 1,
    });
    expect(listRes.body.data[0]).toMatchObject({
      seatLabel: 'A1',
      contactName: 'N*** V*** An',
      contactEmail: 'n***@gmail.com',
      contactPhone: '*******567',
      status: 'checked_in',
    });
    expect(listRes.body.data[1].status).toBe('valid');

    const checkedOnly = await request(app)
      .get(`/api/v1/showtimes/${showtime.id}/attendees?status=checked_in`)
      .set('Authorization', `Bearer ${token1}`);
    expect(checkedOnly.status).toBe(200);
    expect(checkedOnly.body.data).toHaveLength(1);

    const otherCinemaRes = await request(app)
      .get(`/api/v1/showtimes/${showtime.id}/attendees`)
      .set('Authorization', `Bearer ${await tokenFor(staff2)}`);
    expect(otherCinemaRes.status).toBe(404);
  });

  it('trả 409 INVALID_STATE nếu đặt chỗ của vé không ở trạng thái confirmed', async () => {
    await setupIsolatedDb();
    const { staff1, booking, ticket1 } = await seedFixture();
    await testDb('bookings').where({ id: booking.id }).update({ status: 'cancelled' });

    const app = buildApp(new Date('2026-12-25T13:00:00.000Z'));
    const res = await request(app)
      .post('/api/v1/check-ins')
      .set('Authorization', `Bearer ${await tokenFor(staff1)}`)
      .send({ ticketCode: ticket1.ticketCode });

    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_STATE');
  });
});
