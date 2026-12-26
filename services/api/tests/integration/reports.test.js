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
import { createReportsRepository } from '../../src/modules/operations/reports.repository.js';
import { createReportsService } from '../../src/modules/operations/reports.service.js';
import { signAccessToken } from '../../src/utils/access-token.js';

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
  schema = `reports_${randomUUID().replaceAll('-', '')}`;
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

async function seedReportFixture() {
  const cinema1 = await insert('cinemas', { name: `Cinema Q1 ${randomUUID()}` });
  const cinema2 = await insert('cinemas', { name: `Cinema CG ${randomUUID()}` });

  // Phòng 1 (rạp 1): 2 ghế; Phòng 2 (rạp 2): 4 ghế
  const room1 = await insert('rooms', { cinemaId: cinema1.id, name: 'Phòng 1' });
  const r1Seats = [
    await insert('seats', {
      roomId: room1.id,
      rowLabel: 'A',
      seatNumber: 1,
      type: 'standard',
      colSpan: 1,
    }),
    await insert('seats', {
      roomId: room1.id,
      rowLabel: 'A',
      seatNumber: 2,
      type: 'standard',
      colSpan: 1,
    }),
  ];

  const room2 = await insert('rooms', { cinemaId: cinema2.id, name: 'Phòng 2' });
  const r2Seats = [];
  for (let i = 1; i <= 4; i++) {
    r2Seats.push(
      await insert('seats', {
        roomId: room2.id,
        rowLabel: 'A',
        seatNumber: i,
        type: 'standard',
        colSpan: 1,
      }),
    );
  }

  const movie1 = await insert('movies', {
    title: 'Phim Một',
    titleSearch: 'phim mot',
    durationMinutes: 100,
    ageRating: 'P',
    status: 'now_showing',
  });
  const movie2 = await insert('movies', {
    title: 'Phim Hai',
    titleSearch: 'phim hai',
    durationMinutes: 110,
    ageRating: 'T13',
    status: 'now_showing',
  });

  // Suất 1 (rạp 1): 2026-12-20T18:00:00Z = 2026-12-21 01:00:00 giờ VN (ngày 21!)
  const st1 = await insert('showtimes', {
    movieId: movie1.id,
    roomId: room1.id,
    startsAt: new Date('2026-12-20T18:00:00.000Z'),
    endsAt: new Date('2026-12-20T19:40:00.000Z'),
    blockedUntil: new Date('2026-12-20T19:55:00.000Z'),
    format: '2D',
    languageMode: 'subtitled',
    status: 'completed',
  });

  // Suất 2 (rạp 2): 2026-12-21T13:00:00Z = 2026-12-21 20:00:00 giờ VN (cùng ngày 21 VN)
  const st2 = await insert('showtimes', {
    movieId: movie2.id,
    roomId: room2.id,
    startsAt: new Date('2026-12-21T13:00:00.000Z'),
    endsAt: new Date('2026-12-21T14:50:00.000Z'),
    blockedUntil: new Date('2026-12-21T15:05:00.000Z'),
    format: '2D',
    languageMode: 'subtitled',
    status: 'started',
  });

  const now = new Date();
  const manager1 = await insert('users', {
    email: `mgr1-${randomUUID()}@cinema.test`,
    passwordHash: 'hash',
    fullName: 'Manager 1',
    role: 'manager',
    cinemaId: cinema1.id,
    status: 'active',
    emailVerifiedAt: now,
  });
  const staff1 = await insert('users', {
    email: `stf1-${randomUUID()}@cinema.test`,
    passwordHash: 'hash',
    fullName: 'Staff 1',
    role: 'staff',
    cinemaId: cinema1.id,
    status: 'active',
    emailVerifiedAt: now,
  });
  const admin = await insert('users', {
    email: `adm-${randomUUID()}@cinema.test`,
    passwordHash: 'hash',
    fullName: 'Admin',
    role: 'admin',
    cinemaId: null,
    status: 'active',
    emailVerifiedAt: now,
  });

  // Booking 1 ở rạp 1: confirmed, total 200.000, refund 50.000 -> doanh thu 150.000, 2 vé valid
  const b1 = await insert('bookings', {
    code: 'REV00001',
    userId: admin.id,
    contactName: 'An',
    contactEmail: 'an@example.test',
    contactPhone: '0901234567',
    showtimeId: st1.id,
    status: 'confirmed',
    seatAmount: 200000,
    comboAmount: 0,
    totalAmount: 200000,
    refundAmount: 50000,
    expiresAt: st1.startsAt,
  });
  await insert('tickets', {
    bookingId: b1.id,
    showtimeId: st1.id,
    seatId: r1Seats[0].id,
    ticketCode: `TKT${randomUUID().replaceAll('-', '').slice(0, 17)}`,
    seatLabel: 'A1',
    price: 100000,
    status: 'valid',
  });
  await insert('tickets', {
    bookingId: b1.id,
    showtimeId: st1.id,
    seatId: r1Seats[1].id,
    ticketCode: `TKT${randomUUID().replaceAll('-', '').slice(0, 17)}`,
    seatLabel: 'A2',
    price: 100000,
    status: 'checked_in',
  });

  // Booking 2 ở rạp 2: confirmed, total 100.000, 1 vé valid
  const b2 = await insert('bookings', {
    code: 'REV00002',
    userId: admin.id,
    contactName: 'Bình',
    contactEmail: 'binh@example.test',
    contactPhone: '0909876543',
    showtimeId: st2.id,
    status: 'confirmed',
    seatAmount: 100000,
    comboAmount: 0,
    totalAmount: 100000,
    refundAmount: 0,
    expiresAt: st2.startsAt,
  });
  await insert('tickets', {
    bookingId: b2.id,
    showtimeId: st2.id,
    seatId: r2Seats[0].id,
    ticketCode: `TKT${randomUUID().replaceAll('-', '').slice(0, 17)}`,
    seatLabel: 'A1',
    price: 100000,
    status: 'valid',
  });

  return { cinema1, cinema2, movie1, movie2, st1, st2, manager1, staff1, admin };
}

function buildApp() {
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

  const reportsService = createReportsService({
    repository: createReportsRepository(testDb),
  });

  return createApp({
    db: testDb,
    logger: pino({ level: 'silent' }),
    dbCheck: async () => {},
    authenticate,
    reportsService,
  });
}

async function tokenFor(user) {
  return signAccessToken({ id: user.id, role: user.role, cinemaId: user.cinemaId }, jwtConfig);
}

describe('Reports API (3.8): /reports/revenue, /reports/tickets, /reports/occupancy', () => {
  it('tính đúng doanh thu theo ngày giờ Việt Nam, admin thấy tất cả, manager chỉ thấy rạp mình', async () => {
    await setupIsolatedDb();
    const { cinema1, cinema2, manager1, admin } = await seedReportFixture();
    const app = buildApp();

    // Admin: cả 2 suất đều rơi vào ngày 2026-12-21 giờ Việt Nam -> tổng 250.000, 3 vé
    const adminRev = await request(app)
      .get('/api/v1/reports/revenue?from=2026-12-21&to=2026-12-21&groupBy=day')
      .set('Authorization', `Bearer ${await tokenFor(admin)}`);

    expect(adminRev.status).toBe(200);
    expect(adminRev.headers['cache-control']).toBe('no-store');
    expect(adminRev.body.data).toEqual([{ period: '2026-12-21', revenue: 250000, tickets: 3 }]);

    // Manager rạp 1: chỉ thấy doanh thu rạp 1 (150.000, 2 vé)
    const mgrRev = await request(app)
      .get('/api/v1/reports/revenue?from=2026-12-21&to=2026-12-21&groupBy=day')
      .set('Authorization', `Bearer ${await tokenFor(manager1)}`);
    expect(mgrRev.status).toBe(200);
    expect(mgrRev.body.data).toEqual([{ period: '2026-12-21', revenue: 150000, tickets: 2 }]);

    // Manager rạp 1 lọc rạp 2 -> 404 NOT_FOUND
    const crossCinema = await request(app)
      .get(`/api/v1/reports/revenue?cinemaId=${cinema2.id}`)
      .set('Authorization', `Bearer ${await tokenFor(manager1)}`);
    expect(crossCinema.status).toBe(404);

    // Admin lọc theo cinemaId rạp 1 -> 150.000
    const adminFiltered = await request(app)
      .get(`/api/v1/reports/revenue?from=2026-12-21&to=2026-12-21&cinemaId=${cinema1.id}`)
      .set('Authorization', `Bearer ${await tokenFor(admin)}`);
    expect(adminFiltered.status).toBe(200);
    expect(adminFiltered.body.data).toEqual([
      { period: '2026-12-21', revenue: 150000, tickets: 2 },
    ]);
  });

  it('GET /reports/tickets & /reports/occupancy trả đúng số liệu và chặn staff (403)', async () => {
    await setupIsolatedDb();
    const { staff1, admin } = await seedReportFixture();
    const app = buildApp();
    const adminToken = await tokenFor(admin);

    const staffRes = await request(app)
      .get('/api/v1/reports/tickets')
      .set('Authorization', `Bearer ${await tokenFor(staff1)}`);
    expect(staffRes.status).toBe(403);
    expect(staffRes.body.error.code).toBe('FORBIDDEN');

    const ticketsRes = await request(app)
      .get('/api/v1/reports/tickets?from=2026-12-21&to=2026-12-21&groupBy=cinema')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(ticketsRes.status).toBe(200);
    expect(ticketsRes.body.data).toHaveLength(2);
    expect(ticketsRes.body.data[0].tickets).toBe(2);

    const occRes = await request(app)
      .get('/api/v1/reports/occupancy?from=2026-12-21&to=2026-12-21&groupBy=showtime')
      .set('Authorization', `Bearer ${adminToken}`);
    expect(occRes.status).toBe(200);
    expect(occRes.body.data).toHaveLength(2);
    expect(occRes.body.data[0]).toMatchObject({ soldSeats: 2, totalSeats: 2, rate: 1 });
    expect(occRes.body.data[1]).toMatchObject({ soldSeats: 1, totalSeats: 4, rate: 0.25 });
  });
});
