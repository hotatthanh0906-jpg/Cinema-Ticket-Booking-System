import { randomUUID } from 'node:crypto';
import knex from 'knex';
import pino from 'pino';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { createKnexConfig } from '@cinema/shared/knex-config';
import { createCatalogTestDb } from '../helpers/catalog-test-db.js';
import { JWT_CONFIG } from '../helpers/refresh-fixture.js';
import { up as cinemasUp } from '../../migrations/001_cinemas.js';
import { up as usersUp } from '../../migrations/002_users.js';
import { up as catalogUp } from '../../migrations/003_catalog.js';
import { up as bookingUp } from '../../migrations/004_booking.js';
import { createApp } from '../../src/app.js';
import { createUsersRepository } from '../../src/modules/users/users.repository.js';
import { createUsersService } from '../../src/modules/users/users.service.js';
import { createAuthenticate } from '../../src/middlewares/authenticate.js';
import { createAuthorizationRepository } from '../../src/modules/auth/authorization.repository.js';
import { createAuthRepository } from '../../src/modules/auth/auth.repository.js';
import { signAccessToken } from '../../src/utils/access-token.js';
import { hashOpaqueToken } from '../../src/utils/opaque-token.js';

const schema = `users_delete_${randomUUID().replaceAll('-', '')}`;
let bootstrap, db, app, service, admin, otherAdmin, cinema;
beforeAll(async () => {
  bootstrap = createCatalogTestDb();
  await bootstrap.schema.createSchema(schema);
  db = knex(
    createKnexConfig({
      connectionString: process.env.TEST_DATABASE_URL,
      dbSchema: schema,
      poolMax: 5,
    }),
  );
  await db.transaction(async (trx) => {
    await trx.raw('SET LOCAL search_path TO ??, public', [schema]);
    for (const up of [cinemasUp, usersUp, catalogUp, bookingUp]) await up(trx);
  });
  service = createUsersService({ repository: createUsersRepository(db) });
  app = createApp({
    db,
    logger: pino({ level: 'silent' }),
    usersService: service,
    authenticate: createAuthenticate({
      jwtConfig: JWT_CONFIG,
      repository: createAuthorizationRepository(db),
    }),
  });
});
afterAll(async () => {
  await db?.destroy();
  if (/^users_delete_[a-f0-9]{32}$/.test(schema)) await bootstrap?.schema.dropSchema(schema, true);
  await bootstrap?.destroy();
});
async function user(input = {}) {
  const [row] = await db('users')
    .insert({
      email: `${randomUUID()}@example.test`,
      fullName: 'Tài khoản test',
      passwordHash: 'test-only-hash',
      role: 'customer',
      status: 'active',
      emailVerifiedAt: new Date(),
      ...input,
    })
    .returning('*');
  return row;
}
beforeEach(async () => {
  [cinema] = await db('cinemas').insert({ name: 'Rạp test', city: 'HCM' }).returning('*');
  admin = await user({ role: 'admin' });
  otherAdmin = await user({ role: 'admin' });
});
afterEach(async () => {
  for (const table of [
    'booking_payments',
    'tickets',
    'booking_combos',
    'booking_seats',
    'seat_holds',
    'bookings',
    'showtimes',
    'price_rules',
    'seats',
    'rooms',
    'movie_genres',
    'genres',
    'movies',
    'combos',
    'refresh_tokens',
    'user_tokens',
    'users',
    'cinemas',
  ])
    await db(table).delete();
});
async function call(method, path, actor = admin, body) {
  const req = request(app)[method](`/api/v1/users${path}`);
  if (actor) req.auth(await signAccessToken(actor, JWT_CONFIG), { type: 'bearer' });
  return body === undefined ? req : req.send(body);
}
async function tokens(userId) {
  await db('user_tokens').insert({
    userId,
    purpose: 'email_verification',
    tokenHash: hashOpaqueToken(randomUUID()),
    expiresAt: new Date('2030-01-01'),
  });
  await db('refresh_tokens').insert({
    userId,
    familyId: randomUUID(),
    tokenHash: hashOpaqueToken(randomUUID()),
    expiresAt: new Date('2030-01-01'),
  });
}
async function businessReference(kind, target) {
  const [room] = await db('rooms')
    .insert({ cinemaId: cinema.id, name: 'Phòng test' })
    .returning('*');
  const [seat] = await db('seats')
    .insert({ roomId: room.id, rowLabel: 'A', seatNumber: 1, type: 'standard' })
    .returning('*');
  const [movie] = await db('movies')
    .insert({
      title: 'Phim test',
      titleSearch: 'phim test',
      durationMinutes: 90,
      ageRating: 'P',
      status: 'now_showing',
    })
    .returning('*');
  const [showtime] = await db('showtimes')
    .insert({
      movieId: movie.id,
      roomId: room.id,
      startsAt: new Date('2030-01-01T10:00Z'),
      endsAt: new Date('2030-01-01T11:30Z'),
      blockedUntil: new Date('2030-01-01T11:45Z'),
      format: '2D',
      languageMode: 'subtitled',
      status: 'on_sale',
      createdBy: kind === 'showtimes' ? target.id : admin.id,
    })
    .returning('*');
  const [booking] = await db('bookings')
    .insert({
      code: 'ABCD2345',
      userId: kind === 'bookings' ? target.id : admin.id,
      contactName: 'Khách test',
      contactEmail: 'guest@example.test',
      contactPhone: '0901234567',
      showtimeId: showtime.id,
      status: 'confirmed',
      seatAmount: 80000,
      comboAmount: 0,
      totalAmount: 80000,
      expiresAt: new Date('2030-01-01'),
    })
    .returning('*');
  if (kind === 'seat_holds')
    await db('seat_holds').insert({
      holdId: randomUUID(),
      showtimeId: showtime.id,
      seatId: seat.id,
      userId: target.id,
      expiresAt: new Date('2030-01-01'),
    });
  if (kind === 'tickets')
    await db('tickets').insert({
      bookingId: booking.id,
      showtimeId: showtime.id,
      seatId: seat.id,
      ticketCode: 'ABCDEFGHIJKLMNOPQRST',
      seatLabel: 'A1',
      price: 80000,
      status: 'checked_in',
      checkedInAt: new Date(),
      checkedInBy: target.id,
    });
}

it('DELETE 204 xóa account/token, JWT cũ bị từ chối và email dùng lại được', async () => {
  const target = await user();
  await tokens(target.id);
  const accessToken = await signAccessToken(target, JWT_CONFIG);
  const res = await call('delete', `/${target.id}`);
  expect(res.status).toBe(204);
  expect(res.text).toBe('');
  expect(res.headers['cache-control']).toBe('no-store');
  expect(await db('users').where({ id: target.id }).first()).toBeUndefined();
  expect(await db('user_tokens').where({ userId: target.id })).toHaveLength(0);
  expect(await db('refresh_tokens').where({ userId: target.id })).toHaveLength(0);
  const old = await request(app).get('/api/v1/users/me').auth(accessToken, { type: 'bearer' });
  expect(old.status).toBe(401);
  expect(old.body.error.code).toBe('INVALID_TOKEN');
  const replacement = await user({ email: target.email });
  expect(replacement.id).not.toBe(target.id);
  expect((await call('delete', `/${target.id}`)).status).toBe(404);
});
it('guest và token không hợp lệ bị 401, không xóa user', async () => {
  const target = await user();
  expect((await call('delete', `/${target.id}`, null)).status).toBe(401);
  expect(
    (await request(app).delete(`/api/v1/users/${target.id}`).auth('invalid', { type: 'bearer' }))
      .status,
  ).toBe(401);
  expect(await db('users').where({ id: target.id }).first()).toBeTruthy();
});
it.each(['customer', 'staff', 'manager'])('%s không có quyền xóa', async (role) => {
  const actor = await user({ role, cinemaId: role === 'customer' ? null : cinema.id });
  const target = await user();
  const res = await call('delete', `/${target.id}`, actor);
  expect(res.status).toBe(403);
  expect(res.body.error.code).toBe('FORBIDDEN');
  expect(await db('users').where({ id: target.id }).first()).toBeTruthy();
});
it('admin khóa bị từ chối; admin không được tự xóa kể cả còn admin khác', async () => {
  const target = await user();
  await db('users').where({ id: otherAdmin.id }).update({ status: 'locked' });
  expect((await call('delete', `/${target.id}`, otherAdmin)).status).toBe(403);
  expect((await call('delete', `/${admin.id}`)).status).toBe(409);
  expect(await db('users').where({ id: admin.id }).first()).toBeTruthy();
});
it('admin duy nhất không thể tự xóa', async () => {
  await db('users').where({ id: otherAdmin.id }).delete();
  expect((await call('delete', `/${admin.id}`)).status).toBe(409);
  expect(await db('users').where({ role: 'admin', status: 'active' })).toHaveLength(1);
});
it('UUID/query/body DELETE không hợp lệ trả 422 trước thao tác xóa', async () => {
  const target = await user();
  expect((await call('delete', '/bad-id')).status).toBe(422);
  expect((await call('delete', `/${target.id}?force=true`)).status).toBe(422);
  expect((await call('delete', `/${target.id}`, admin, {})).status).toBe(422);
  const textBody = await request(app)
    .delete(`/api/v1/users/${target.id}`)
    .auth(await signAccessToken(admin, JWT_CONFIG), { type: 'bearer' })
    .set('Content-Type', 'text/plain')
    .send('force');
  expect(textBody.status).toBe(422);
  expect((await call('delete', `/${randomUUID()}`)).status).toBe(404);
  expect(await db('users').where({ id: target.id }).first()).toBeTruthy();
});
it.each(['bookings', 'seat_holds', 'showtimes', 'tickets'])(
  'FK thực từ %s trả 409 và giữ nguyên account/token',
  async (kind) => {
    const target = await user();
    await tokens(target.id);
    await businessReference(kind, target);
    const res = await call('delete', `/${target.id}`);
    expect(res.status).toBe(409);
    expect(res.body.error.code).toBe('INVALID_STATE');
    expect(res.body.error.message).toContain('khóa tài khoản');
    expect(JSON.stringify(res.body)).not.toMatch(/23503|constraint|DELETE FROM/);
    expect(res.body.error.requestId).toBeTruthy();
    expect((await db('users').where({ id: target.id }).first()).status).toBe('active');
    expect(await db('user_tokens').where({ userId: target.id })).toHaveLength(1);
    expect(await db('refresh_tokens').where({ userId: target.id })).toHaveLength(1);
    expect(await db(kind)).toHaveLength(1);
  },
);
it('hai admin đồng thời xóa nhau chỉ một thành công, vẫn còn admin active', async () => {
  const responses = await Promise.all([
    call('delete', `/${otherAdmin.id}`, admin),
    call('delete', `/${admin.id}`, otherAdmin),
  ]);
  expect(responses.filter((res) => res.status === 204)).toHaveLength(1);
  expect(responses.every((res) => [204, 401, 403].includes(res.status))).toBe(true);
  expect(await db('users').where({ role: 'admin', status: 'active' })).toHaveLength(1);
});
it('xóa/cập nhật cùng user được serialize, không làm mất admin và không deadlock', async () => {
  const target = await user();
  const [removed, updated] = await Promise.all([
    call('delete', `/${target.id}`, admin),
    call('patch', `/${target.id}`, otherAdmin, { status: 'locked' }),
  ]);
  expect(removed.status).toBe(204);
  expect([200, 404]).toContain(updated.status);
  expect(await db('users').where({ id: target.id })).toHaveLength(0);
  expect(await db('users').where({ role: 'admin', status: 'active' })).toHaveLength(2);
});
it('xác thực email lúc đang khóa giữ trạng thái khóa rồi mới được mở active', async () => {
  const target = await user({ status: 'locked', emailVerifiedAt: null });
  const [token] = await db('user_tokens')
    .insert({
      userId: target.id,
      purpose: 'email_verification',
      tokenHash: hashOpaqueToken(randomUUID()),
      expiresAt: new Date('2030-01-01'),
    })
    .returning('*');
  await createAuthRepository(db).transaction((trx) =>
    trx.markEmailVerified({ userId: target.id, tokenId: token.id, verifiedAt: new Date() }),
  );
  const stored = await db('users').where({ id: target.id }).first();
  expect(stored.status).toBe('locked');
  expect(stored.emailVerifiedAt).toBeTruthy();
  expect(
    (await call('patch', `/${target.id}`, admin, { status: 'pending_verification' })).status,
  ).toBe(409);
  const unlocked = await call('patch', `/${target.id}`, admin, { status: 'active' });
  expect(unlocked.status).toBe(200);
  expect(unlocked.body.data.emailVerifiedAt).toBe(new Date(stored.emailVerifiedAt).toISOString());
});
