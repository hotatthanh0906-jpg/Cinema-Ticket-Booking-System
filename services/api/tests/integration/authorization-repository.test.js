import { randomUUID } from 'node:crypto';
import express from 'express';
import request from 'supertest';
import knex from 'knex';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { createKnexConfig } from '@cinema/shared/knex-config';
import { up as upCinemas } from '../../migrations/001_cinemas.js';
import { up as upUsers } from '../../migrations/002_users.js';
import { up as upCatalog } from '../../migrations/003_catalog.js';
import { up as upBooking } from '../../migrations/004_booking.js';
import { createAuthorizationRepository } from '../../src/modules/auth/authorization.repository.js';
import {
  createAuthenticate,
  createOptionalAuthenticate,
} from '../../src/middlewares/authenticate.js';
import { authorize, allowGuestOrCustomer } from '../../src/middlewares/authorize.js';
import { scopeToCinema } from '../../src/middlewares/scope-to-cinema.js';
import {
  assertCinemaScope,
  applyCinemaScope,
  assertResourceOwner,
  assertBookingReadAccess,
} from '../../src/utils/resource-access.js';
import { signAccessToken } from '../../src/utils/access-token.js';
import { hashOpaqueToken } from '../../src/utils/opaque-token.js';
import { AppError } from '../../src/utils/app-error.js';
import { requestId } from '../../src/middlewares/request-id.js';
import { errorHandler } from '../../src/middlewares/error-handler.js';
import { JWT_CONFIG, NOW } from '../helpers/refresh-fixture.js';

const schema = `authorization_test_${randomUUID().replaceAll('-', '')}`;
const GUEST_TOKEN = 'test-only-authorization-guest';
let bootstrap;
let db;
let repository;
let app;
let schemaCreated = false;
let cinemas;
let rooms;
let bookings;
let holds;
const users = {};
const tokens = {};

function notFound() {
  return new AppError('NOT_FOUND', 404, 'Không tìm thấy tài nguyên');
}
function bookingForAccess(id) {
  return db('bookings as b')
    .join('showtimes as st', 'st.id', 'b.showtimeId')
    .join('rooms as r', 'r.id', 'st.roomId')
    .select('b.id', 'b.userId', 'b.guestTokenHash', 'r.cinemaId')
    .where('b.id', id)
    .first();
}
function createTestApp(authRepository = repository) {
  const instance = express();
  const config = { jwtConfig: JWT_CONFIG, repository: authRepository, now: () => NOW };
  const authenticate = createAuthenticate(config);
  const optionalAuthenticate = createOptionalAuthenticate(config);
  instance.use(requestId);
  instance.use(express.json({ limit: '100kb' }));
  // Synthetic routes exercise integration contracts, not new production endpoints.
  instance.get('/test/user', authenticate, (req, res) =>
    res.set('Cache-Control', 'no-store').json({ data: req.user }),
  );
  instance.get('/test/optional', optionalAuthenticate, (req, res) =>
    res.json({ data: req.user ?? null }),
  );
  instance.get('/test/admin', authenticate, authorize('admin'), (_req, res) =>
    res.status(204).end(),
  );
  instance.get('/test/customer', optionalAuthenticate, allowGuestOrCustomer, (_req, res) =>
    res.status(204).end(),
  );
  const listRooms = async (req, res) => {
    const target = req.params.cinemaId ?? req.query.cinemaId;
    if (target !== undefined) assertCinemaScope(req.cinemaScope, target);
    const query = applyCinemaScope(
      db('rooms as r').select('r.id', 'r.cinemaId'),
      req.cinemaScope,
      'r.cinemaId',
    );
    if (target !== undefined) query.where('r.cinemaId', target);
    res.json({ data: await query });
  };
  instance.get(
    '/test/rooms',
    authenticate,
    authorize('staff', 'manager', 'admin'),
    scopeToCinema,
    listRooms,
  );
  instance.get(
    '/test/cinemas/:cinemaId/rooms',
    authenticate,
    authorize('staff', 'manager', 'admin'),
    scopeToCinema,
    listRooms,
  );
  instance.get(
    '/test/rooms/:id',
    authenticate,
    authorize('staff', 'manager', 'admin'),
    scopeToCinema,
    async (req, res) => {
      const row = await applyCinemaScope(
        db('rooms').where({ id: req.params.id }),
        req.cinemaScope,
        'cinemaId',
      ).first();
      if (!row) throw notFound();
      res.json({ data: { id: row.id, cinemaId: row.cinemaId } });
    },
  );
  instance.patch(
    '/test/rooms/:id',
    authenticate,
    authorize('manager', 'admin'),
    scopeToCinema,
    async (req, res) => {
      const rows = await applyCinemaScope(
        db('rooms').where({ id: req.params.id }),
        req.cinemaScope,
        'cinemaId',
      )
        .update({ name: 'Đã cập nhật' })
        .returning('id');
      if (rows.length === 0) throw notFound();
      res.status(204).end();
    },
  );
  instance.delete(
    '/test/rooms/:id',
    authenticate,
    authorize('manager', 'admin'),
    scopeToCinema,
    async (req, res) => {
      const rows = await applyCinemaScope(
        db('rooms').where({ id: req.params.id }),
        req.cinemaScope,
        'cinemaId',
      )
        .delete()
        .returning('id');
      if (rows.length === 0) throw notFound();
      res.status(204).end();
    },
  );
  instance.get(
    '/test/bookings/:id',
    optionalAuthenticate,
    (req, res, next) => {
      if (['manager', 'admin'].includes(req.user?.role)) return scopeToCinema(req, res, next);
      return next();
    },
    async (req, res) => {
      const row = assertBookingReadAccess(req, await bookingForAccess(req.params.id));
      res.json({ data: { id: row.id } });
    },
  );
  instance.post(
    '/test/payments/:id',
    optionalAuthenticate,
    allowGuestOrCustomer,
    async (req, res) => {
      assertResourceOwner(req, await bookingForAccess(req.params.id));
      res.status(204).end();
    },
  );
  instance.delete(
    '/test/holds/:id',
    optionalAuthenticate,
    allowGuestOrCustomer,
    async (req, res) => {
      assertResourceOwner(req, await db('seat_holds').where({ holdId: req.params.id }).first());
      res.status(204).end();
    },
  );
  instance.use(errorHandler);
  return instance;
}

beforeAll(async () => {
  const connection = process.env.TEST_DATABASE_URL;
  let databaseName;
  try {
    databaseName = new URL(connection).pathname;
  } catch {
    /* Never print connection credentials. */
  }
  if (databaseName !== '/cinema_core_test')
    throw new Error('Set TEST_DATABASE_URL to the cinema_core_test database.');
  bootstrap = knex({ client: 'pg', connection });
  await bootstrap.schema.createSchema(schema);
  schemaCreated = true;
  db = knex(createKnexConfig({ connectionString: connection, dbSchema: schema, poolMax: 5 }));
  await db.transaction(async (trx) => {
    await trx.raw('SET LOCAL search_path TO ??, public', [schema]);
    for (const migration of [upCinemas, upUsers, upCatalog, upBooking]) await migration(trx);
  });
  cinemas = await db('cinemas')
    .insert([{ name: 'Rạp A' }, { name: 'Rạp B' }])
    .returning('*');
  for (const [key, role, cinemaId] of [
    ['customerA', 'customer', null],
    ['customerB', 'customer', null],
    ['admin', 'admin', null],
    ['managerA', 'manager', cinemas[0].id],
    ['managerB', 'manager', cinemas[1].id],
    ['staffA', 'staff', cinemas[0].id],
  ]) {
    const [user] = await db('users')
      .insert({
        email: `${key}@example.test`,
        fullName: key,
        passwordHash: 'test-only-private-hash',
        role,
        cinemaId,
        status: 'active',
        emailVerifiedAt: NOW,
      })
      .returning('*');
    users[key] = user;
    tokens[key] = await signAccessToken(user, JWT_CONFIG);
  }
  rooms = await db('rooms')
    .insert(cinemas.map((cinema, i) => ({ cinemaId: cinema.id, name: `Phòng ${i + 1}` })))
    .returning('*');
  const [movie] = await db('movies')
    .insert({
      title: 'Phim test',
      titleSearch: 'phim test',
      durationMinutes: 90,
      ageRating: 'P',
      status: 'now_showing',
    })
    .returning('id');
  const showtimes = await db('showtimes')
    .insert(
      rooms.map((room) => ({
        movieId: movie.id,
        roomId: room.id,
        startsAt: new Date('2030-01-02T03:00:00Z'),
        endsAt: new Date('2030-01-02T04:30:00Z'),
        blockedUntil: new Date('2030-01-02T04:45:00Z'),
        format: '2D',
        languageMode: 'subtitled',
        status: 'on_sale',
      })),
    )
    .returning('*');
  const seats = await db('seats')
    .insert(
      rooms.map((room) => ({
        roomId: room.id,
        rowLabel: 'A',
        seatNumber: 1,
        type: 'standard',
        colSpan: 1,
      })),
    )
    .returning('*');
  bookings = await db('bookings')
    .insert(
      [
        { userId: users.customerA.id, showtimeId: showtimes[0].id, code: 'ABCDEFGH' },
        { userId: users.customerB.id, showtimeId: showtimes[1].id, code: 'JKLMNPQR' },
        {
          guestTokenHash: hashOpaqueToken(GUEST_TOKEN),
          showtimeId: showtimes[0].id,
          code: 'STUVWXYZ',
        },
      ].map((booking) => ({
        ...booking,
        contactName: 'Khách test',
        contactEmail: 'guest@example.test',
        contactPhone: '0901234567',
        status: 'pending_payment',
        seatAmount: 80000,
        comboAmount: 0,
        totalAmount: 80000,
        expiresAt: new Date(NOW.getTime() + 600000),
      })),
    )
    .returning('*');
  holds = await db('seat_holds')
    .insert(
      [
        {
          holdId: randomUUID(),
          userId: users.customerA.id,
          showtimeId: showtimes[0].id,
          seatId: seats[0].id,
        },
        {
          holdId: randomUUID(),
          guestTokenHash: hashOpaqueToken(GUEST_TOKEN),
          showtimeId: showtimes[1].id,
          seatId: seats[1].id,
        },
      ].map((hold) => ({ ...hold, expiresAt: new Date(NOW.getTime() + 600000) })),
    )
    .returning('*');
  repository = createAuthorizationRepository(db);
  app = createTestApp();
});
afterEach(async () => {
  if (db && users.customerA) {
    await db('users').where({ id: users.customerA.id }).update({
      role: 'customer',
      cinemaId: null,
      status: 'active',
      lockedUntil: null,
      emailVerifiedAt: NOW,
    });
    await db('users').where({ id: users.managerA.id }).update({ cinemaId: cinemas[0].id });
    for (const room of rooms) await db('rooms').where({ id: room.id }).update({ name: room.name });
  }
});
afterAll(async () => {
  await db?.destroy();
  try {
    if (schemaCreated) {
      if (!/^authorization_test_[0-9a-f]{32}$/.test(schema))
        throw new Error('Unexpected authorization test schema.');
      await bootstrap.schema.dropSchema(schema, true);
    }
  } finally {
    await bootstrap?.destroy();
  }
});

it('repository chỉ chọn sáu cột cần xác thực, không có PII/password', async () => {
  const row = await repository.findUserForAuth(users.customerA.id);
  expect(Object.keys(row).sort()).toEqual(
    ['id', 'role', 'cinemaId', 'status', 'lockedUntil', 'emailVerifiedAt'].sort(),
  );
  expect(row).toMatchObject({ id: users.customerA.id, role: 'customer', status: 'active' });
  expect(await repository.findUserForAuth(randomUUID())).toBeUndefined();
});
it('Bearer thật qua repository PostgreSQL trả đúng danh tính, không trả trường riêng tư', async () => {
  const response = await request(app)
    .get('/test/user')
    .set('Authorization', `Bearer ${tokens.customerA}`)
    .expect(200);
  expect(response.body.data).toEqual({ id: users.customerA.id, role: 'customer', cinemaId: null });
  expect(response.headers['cache-control']).toBe('no-store');
});
it.each(['', 'Bearer', 'Bearer ', 'Basic test', 'Bearer invalid-test-token'])(
  'optional HTTP header %j vẫn 401',
  async (header) => {
    const response = await request(app)
      .get('/test/optional')
      .set('Authorization', header)
      .set('X-Guest-Token', GUEST_TOKEN)
      .expect(401);
    expect(response.body.error.code).toBe('INVALID_TOKEN');
  },
);
it('guest không có Authorization đi tiếp; có user và guest header thì giữ user', async () => {
  expect((await request(app).get('/test/optional').expect(200)).body.data).toBeNull();
  const response = await request(app)
    .get('/test/optional')
    .set('Authorization', `Bearer ${tokens.customerA}`)
    .set('X-Guest-Token', GUEST_TOKEN)
    .expect(200);
  expect(response.body.data.id).toBe(users.customerA.id);
});
it.each(['customerA', 'staffA', 'managerA', 'admin'])(
  'route admin chặn đúng vai trò %s',
  async (key) => {
    await request(app)
      .get('/test/admin')
      .set('Authorization', `Bearer ${tokens[key]}`)
      .expect(key === 'admin' ? 204 : 403);
  },
);
it.each(['customerA', 'staffA', 'managerA', 'admin'])(
  'route G,C chỉ nhận guest/customer, user %s',
  async (key) => {
    await request(app)
      .get('/test/customer')
      .set('Authorization', `Bearer ${tokens[key]}`)
      .expect(key === 'customerA' ? 204 : 403);
  },
);
it.each(['managerA', 'staffA'])(
  'danh sách scope %s chỉ có rạp mình, query/path rạp khác trả 404',
  async (key) => {
    const own = await request(app)
      .get('/test/rooms')
      .set('Authorization', `Bearer ${tokens[key]}`)
      .expect(200);
    expect(own.body.data).toEqual([{ id: rooms[0].id, cinemaId: cinemas[0].id }]);
    await request(app)
      .get(`/test/rooms?cinemaId=${cinemas[1].id}`)
      .set('Authorization', `Bearer ${tokens[key]}`)
      .expect(404);
    await request(app)
      .get(`/test/cinemas/${cinemas[1].id}/rooms`)
      .set('Authorization', `Bearer ${tokens[key]}`)
      .expect(404);
    await request(app)
      .get(`/test/cinemas/${cinemas[0].id}/rooms`)
      .set('Authorization', `Bearer ${tokens[key]}`)
      .expect(200);
  },
);
it('admin có toàn bộ rạp và vẫn tôn trọng bộ lọc cinemaId tường minh', async () => {
  expect(
    (
      await request(app)
        .get('/test/rooms')
        .set('Authorization', `Bearer ${tokens.admin}`)
        .expect(200)
    ).body.data,
  ).toHaveLength(2);
  const filtered = await request(app)
    .get(`/test/rooms?cinemaId=${cinemas[1].id}`)
    .set('Authorization', `Bearer ${tokens.admin}`)
    .expect(200);
  expect(filtered.body.data).toEqual([{ id: rooms[1].id, cinemaId: cinemas[1].id }]);
});
it('SELECT/UPDATE/DELETE ngoài rạp bị 404, không thay đổi dữ liệu', async () => {
  const before = await db('rooms').where({ id: rooms[1].id }).first();
  for (const method of ['get', 'patch', 'delete']) {
    const client = request(app);
    await client[method](`/test/rooms/${rooms[1].id}`)
      .set('Authorization', `Bearer ${tokens.managerA}`)
      .send({ cinemaId: cinemas[1].id })
      .expect(404);
  }
  expect(await db('rooms').where({ id: rooms[1].id }).first()).toEqual(before);
  await request(app)
    .patch(`/test/rooms/${rooms[0].id}`)
    .set('Authorization', `Bearer ${tokens.managerA}`)
    .expect(204);
  expect((await db('rooms').where({ id: rooms[0].id }).first()).name).toBe('Đã cập nhật');
});
it('customer A không đọc hoặc thanh toán booking B; cùng mẫu 404 như tài nguyên không tồn tại', async () => {
  const a = await request(app)
    .get(`/test/bookings/${bookings[1].id}`)
    .set('Authorization', `Bearer ${tokens.customerA}`)
    .set('X-Request-Id', 'same-hidden-response')
    .expect(404);
  const missing = await request(app)
    .get(`/test/bookings/${randomUUID()}`)
    .set('Authorization', `Bearer ${tokens.customerA}`)
    .set('X-Request-Id', 'same-hidden-response')
    .expect(404);
  expect(a.body).toEqual(missing.body);
  await request(app)
    .post(`/test/payments/${bookings[1].id}`)
    .set('Authorization', `Bearer ${tokens.customerA}`)
    .expect(404);
  await request(app)
    .post(`/test/payments/${bookings[0].id}`)
    .set('Authorization', `Bearer ${tokens.customerA}`)
    .expect(204);
});
it('guest đúng token đọc/thanh toán được đơn guest, sai/thiếu/blank luôn 404', async () => {
  await request(app)
    .get(`/test/bookings/${bookings[2].id}`)
    .set('X-Guest-Token', GUEST_TOKEN)
    .expect(200);
  await request(app)
    .post(`/test/payments/${bookings[2].id}`)
    .set('X-Guest-Token', GUEST_TOKEN)
    .expect(204);
  for (const token of ['', '   ', 'wrong-test-token']) {
    await request(app)
      .get(`/test/bookings/${bookings[2].id}`)
      .set('X-Guest-Token', token)
      .expect(404);
  }
  await request(app).get(`/test/bookings/${bookings[2].id}`).expect(404);
  await request(app)
    .get(`/test/bookings/${bookings[0].id}`)
    .set('X-Guest-Token', GUEST_TOKEN)
    .expect(404);
});
it('Bearer đúng không chuyển ownership từ guest header sang user', async () => {
  await request(app)
    .get(`/test/bookings/${bookings[2].id}`)
    .set('Authorization', `Bearer ${tokens.customerA}`)
    .set('X-Guest-Token', GUEST_TOKEN)
    .expect(404);
});
it('seat_holds kiểm tra riêng userId và guestTokenHash, không null === null', async () => {
  await request(app)
    .delete(`/test/holds/${holds[0].holdId}`)
    .set('Authorization', `Bearer ${tokens.customerA}`)
    .expect(204);
  await request(app)
    .delete(`/test/holds/${holds[0].holdId}`)
    .set('Authorization', `Bearer ${tokens.customerB}`)
    .expect(404);
  await request(app)
    .delete(`/test/holds/${holds[1].holdId}`)
    .set('X-Guest-Token', GUEST_TOKEN)
    .expect(204);
  await request(app).delete(`/test/holds/${holds[1].holdId}`).expect(404);
});
it('manager/admin chỉ có ngoại lệ đọc; staff không đọc booking chi tiết', async () => {
  await request(app)
    .get(`/test/bookings/${bookings[0].id}`)
    .set('Authorization', `Bearer ${tokens.managerA}`)
    .expect(200);
  await request(app)
    .get(`/test/bookings/${bookings[1].id}`)
    .set('Authorization', `Bearer ${tokens.managerA}`)
    .expect(404);
  await request(app)
    .get(`/test/bookings/${bookings[1].id}`)
    .set('Authorization', `Bearer ${tokens.admin}`)
    .expect(200);
  await request(app)
    .get(`/test/bookings/${bookings[0].id}`)
    .set('Authorization', `Bearer ${tokens.staffA}`)
    .expect(403);
  for (const role of ['managerA', 'admin', 'staffA']) {
    await request(app)
      .post(`/test/payments/${bookings[0].id}`)
      .set('Authorization', `Bearer ${tokens[role]}`)
      .expect(403);
    await request(app)
      .delete(`/test/holds/${holds[0].holdId}`)
      .set('Authorization', `Bearer ${tokens[role]}`)
      .expect(403);
  }
});
it.each([
  [{ status: 'locked' }, 'ACCOUNT_LOCKED'],
  [{ lockedUntil: new Date(NOW.getTime() + 60000) }, 'ACCOUNT_LOCKED'],
  [{ status: 'pending_verification' }, 'EMAIL_NOT_VERIFIED'],
  [{ emailVerifiedAt: null }, 'EMAIL_NOT_VERIFIED'],
])('Bearer cũ không bỏ qua trạng thái DB %j', async (updates, code) => {
  await db('users').where({ id: users.customerA.id }).update(updates);
  const response = await request(app)
    .get('/test/user')
    .set('Authorization', `Bearer ${tokens.customerA}`)
    .expect(403);
  expect(response.body.error.code).toBe(code);
});
it('đổi role hoặc rạp trong DB khiến token cũ cần refresh', async () => {
  await db('users').where({ id: users.customerA.id }).update({ role: 'admin' });
  const oldRole = await request(app)
    .get('/test/user')
    .set('Authorization', `Bearer ${tokens.customerA}`)
    .expect(401);
  expect(oldRole.body.error.code).toBe('INVALID_TOKEN');
  const latestToken = await signAccessToken({ ...users.customerA, role: 'admin' }, JWT_CONFIG);
  expect(
    (await request(app).get('/test/user').set('Authorization', `Bearer ${latestToken}`).expect(200))
      .body.data.role,
  ).toBe('admin');
  await db('users').where({ id: users.managerA.id }).update({ cinemaId: cinemas[1].id });
  await request(app)
    .get('/test/user')
    .set('Authorization', `Bearer ${tokens.managerA}`)
    .expect(401);
});
it('JWT có sub hợp lệ nhưng không có user trả INVALID_TOKEN', async () => {
  const token = await signAccessToken({ id: randomUUID(), role: 'customer' }, JWT_CONFIG);
  const response = await request(app)
    .get('/test/user')
    .set('Authorization', `Bearer ${token}`)
    .expect(401);
  expect(response.body.error.code).toBe('INVALID_TOKEN');
});
it('lỗi DB qua middleware trả 500 an toàn, không chuyển thành 401', async () => {
  const unavailable = createTestApp({
    findUserForAuth: async () => {
      throw new Error('test-only-sensitive-database-timeout');
    },
  });
  const response = await request(unavailable)
    .get('/test/user')
    .set('Authorization', `Bearer ${tokens.customerA}`)
    .expect(500);
  expect(response.body.error.code).toBe('INTERNAL_ERROR');
  expect(response.body.error.requestId).toBe(response.headers['x-request-id']);
  expect(response.text).not.toContain('sensitive');
});
