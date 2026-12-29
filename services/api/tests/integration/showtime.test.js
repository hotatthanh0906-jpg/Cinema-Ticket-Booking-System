import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { syncShowtimeStatuses } from '../../src/modules/catalog/showtime-job.js';
import { createShowtimeRepository } from '../../src/modules/catalog/showtime.repository.js';
import {
  createShowtimeService,
  getShowtimeForSale,
} from '../../src/modules/catalog/showtime.service.js';
import { catalogApp } from '../helpers/catalog-app.js';
import { createCatalogTestDb } from '../helpers/catalog-test-db.js';
import { TestAppError } from '../helpers/test-app-error.js';

const PATH = '/api/v1/showtimes';
const showPath = (id) => `${PATH}/${id}`;
const statusPath = (id) => `${PATH}/${id}/status`;
const FUTURE_START = '2099-01-05T03:00:00.000Z';
const FUTURE_END = '2099-01-05T05:00:00.000Z';
const FUTURE_BLOCKED = '2099-01-05T05:15:00.000Z';

let db;
let trx;
let home;
let other;
let homeRoom;
let secondHomeRoom;
let otherRoom;
let movie;
let shortMovie;
let adminUser;
let managerUser;
let staffUser;
let customerUser;
let guest;
let admin;
let manager;
let staff;
let customer;

function signedClient(role, cinemaId, userId) {
  const client = request(catalogApp(trx, role, cinemaId, userId));
  return ['get', 'post', 'patch', 'delete'].reduce((acc, method) => {
    acc[method] = (url) => client[method](url).set('Authorization', 'Bearer test-token');
    return acc;
  }, {});
}

function expectError(response, status, code) {
  expect(response.status).toBe(status);
  expect(response.body.error).toMatchObject({
    code,
    message: expect.any(String),
    details: expect.any(Array),
    requestId: expect.any(String),
  });
  expect(response.body.error.requestId).toBe(response.headers['x-request-id']);
}

async function insertUser(role, cinemaId = null) {
  const [user] = await trx('users')
    .insert({
      email: `${role}-${randomUUID()}@example.test`,
      password_hash: 'fixture-password-hash',
      full_name: `Người dùng ${role}`,
      role,
      cinema_id: cinemaId,
    })
    .returning('id');
  return user;
}

async function insertPriceRules(
  cinemaId,
  format = '2D',
  prices = { standard: 75000, vip: 105000, couple: 170000 },
) {
  const rows = [];
  for (const dayType of ['weekday', 'weekend']) {
    for (const [seatType, price] of Object.entries(prices)) {
      rows.push({
        cinema_id: cinemaId,
        format,
        seat_type: seatType,
        day_type: dayType,
        price,
      });
    }
  }
  await trx('price_rules').insert(rows);
}

async function isolatePriceRules() {
  await trx.raw(
    'CREATE TEMP TABLE price_rules (LIKE price_rules INCLUDING DEFAULTS INCLUDING CONSTRAINTS) ON COMMIT DROP',
  );
}

async function insertShowtime({
  movieId = movie.id,
  roomId = homeRoom.id,
  startsAt = FUTURE_START,
  durationMinutes = 120,
  format = '2D',
  languageMode = 'subtitled',
  status = 'draft',
  createdBy = managerUser.id,
} = {}) {
  const startMs = Date.parse(startsAt);
  const endsAt = new Date(startMs + durationMinutes * 60_000).toISOString();
  const blockedUntil = new Date(startMs + (durationMinutes + 15) * 60_000).toISOString();
  const [row] = await trx('showtimes')
    .insert({
      movie_id: movieId,
      room_id: roomId,
      starts_at: startsAt,
      ends_at: endsAt,
      blocked_until: blockedUntil,
      format,
      language_mode: languageMode,
      status,
      created_by: createdBy,
    })
    .returning('id');
  return {
    id: row.id,
    movieId,
    roomId,
    startsAt,
    endsAt,
    blockedUntil,
    format,
    languageMode,
    status,
  };
}

async function isolateTickets() {
  await trx.raw(`
    CREATE TEMP TABLE tickets (
      id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
      showtime_id uuid NOT NULL,
      status text NOT NULL
    ) ON COMMIT DROP
  `);
}

beforeAll(() => {
  db = createCatalogTestDb();
});

beforeEach(async () => {
  trx = await db.transaction();
  [home, other] = await trx('cinemas')
    .insert([{ name: `Rạp Nhà ${randomUUID()}` }, { name: `Rạp Khác ${randomUUID()}` }])
    .returning(['id', 'name']);
  [homeRoom, secondHomeRoom, otherRoom] = await trx('rooms')
    .insert([
      { cinema_id: home.id, name: 'Phòng 1' },
      { cinema_id: home.id, name: 'Phòng 2' },
      { cinema_id: other.id, name: 'Phòng Khác' },
    ])
    .returning(['id', 'cinema_id', 'name']);
  [movie, shortMovie] = await trx('movies')
    .insert([
      {
        title: `Phim Chính ${randomUUID()}`,
        title_search: 'phim chinh',
        duration_minutes: 120,
        age_rating: 'P',
        status: 'now_showing',
      },
      {
        title: `Phim Ngắn ${randomUUID()}`,
        title_search: 'phim ngan',
        duration_minutes: 90,
        age_rating: 'P',
        status: 'now_showing',
      },
    ])
    .returning(['id', 'title', 'duration_minutes']);

  adminUser = await insertUser('admin', null);
  managerUser = await insertUser('manager', home.id);
  staffUser = await insertUser('staff', home.id);
  customerUser = await insertUser('customer', null);

  await insertPriceRules(home.id, '2D');
  await insertPriceRules(other.id, '2D');

  guest = request(catalogApp(trx));
  admin = signedClient('admin', null, adminUser.id);
  manager = signedClient('manager', home.id, managerUser.id);
  staff = signedClient('staff', home.id, staffUser.id);
  customer = signedClient('customer', null, customerUser.id);
});

afterEach(async () => {
  await trx?.rollback();
});

afterAll(async () => {
  await db?.destroy();
});

describe('POST /showtimes', () => {
  it('creates a draft showtime with calculated endsAt, real created_by and clean DTO', async () => {
    const res = await manager
      .post(PATH)
      .send({
        movieId: movie.id,
        roomId: homeRoom.id,
        startsAt: FUTURE_START,
        format: '2D',
        languageMode: 'subtitled',
      })
      .expect(201);

    expect(res.headers.location).toBe(showPath(res.body.data.id));
    expect(res.body.data).toEqual({
      id: expect.any(String),
      movieId: movie.id,
      roomId: homeRoom.id,
      cinemaId: home.id,
      startsAt: FUTURE_START,
      endsAt: FUTURE_END,
      format: '2D',
      languageMode: 'subtitled',
      status: 'draft',
      movie: { id: movie.id, title: movie.title },
      cinema: { id: home.id, name: home.name },
      room: { id: homeRoom.id, name: homeRoom.name },
      minPrice: 75000,
    });
    expect(res.body.data).not.toHaveProperty('blockedUntil');
    expect(res.body.data).not.toHaveProperty('createdBy');

    const stored = await trx('showtimes').where({ id: res.body.data.id }).first();
    expect(stored.createdBy).toBe(managerUser.id);
    expect(new Date(stored.blockedUntil).toISOString()).toBe(FUTURE_BLOCKED);
  });

  it('rejects overlap including 15-minute cleanup, allows exact boundary, cancelled and other room', async () => {
    await insertShowtime({ status: 'draft', startsAt: FUTURE_START });

    // Inside 15-minute cleanup window (14 min after endsAt)
    const insideCleanup = await manager.post(PATH).send({
      movieId: movie.id,
      roomId: homeRoom.id,
      startsAt: '2099-01-05T05:14:00.000Z',
      format: '2D',
      languageMode: 'subtitled',
    });
    expectError(insideCleanup, 409, 'SHOWTIME_OVERLAP');

    // Exact cleanup boundary (startsAt === prev.blockedUntil)
    await manager
      .post(PATH)
      .send({
        movieId: movie.id,
        roomId: homeRoom.id,
        startsAt: FUTURE_BLOCKED,
        format: '2D',
        languageMode: 'dubbed',
      })
      .expect(201);

    // Different room at the same time
    await manager
      .post(PATH)
      .send({
        movieId: movie.id,
        roomId: secondHomeRoom.id,
        startsAt: FUTURE_START,
        format: '2D',
        languageMode: 'subtitled',
      })
      .expect(201);

    // Overlapping a cancelled showtime is allowed
    const cancelledStart = '2099-01-06T03:00:00.000Z';
    await insertShowtime({ status: 'cancelled', startsAt: cancelledStart });
    await manager
      .post(PATH)
      .send({
        movieId: movie.id,
        roomId: homeRoom.id,
        startsAt: cancelledStart,
        format: '2D',
        languageMode: 'subtitled',
      })
      .expect(201);
  });

  it('enforces auth, cinema scope, existence and payload validation', async () => {
    const valid = {
      movieId: movie.id,
      roomId: homeRoom.id,
      startsAt: FUTURE_START,
      format: '2D',
      languageMode: 'subtitled',
    };
    expectError(await guest.post(PATH).send(valid), 401, 'UNAUTHENTICATED');
    expectError(await staff.post(PATH).send(valid), 403, 'FORBIDDEN');
    expectError(await customer.post(PATH).send(valid), 403, 'FORBIDDEN');

    expectError(
      await manager.post(PATH).send({ ...valid, roomId: otherRoom.id }),
      404,
      'NOT_FOUND',
    );
    await admin
      .post(PATH)
      .send({ ...valid, roomId: otherRoom.id })
      .expect(201);

    const missingMovie = await admin.post(PATH).send({ ...valid, movieId: randomUUID() });
    expectError(missingMovie, 422, 'VALIDATION_ERROR');
    expect(missingMovie.body.error.details).toMatchObject([{ field: 'movieId' }]);
    expectError(await admin.post(PATH).send({ ...valid, roomId: randomUUID() }), 404, 'NOT_FOUND');
    expectError(await admin.post(PATH).send({ ...valid, format: '4DX' }), 422, 'VALIDATION_ERROR');
    expectError(
      await admin.post(PATH).send({ ...valid, startsAt: 'not-a-date' }),
      422,
      'VALIDATION_ERROR',
    );
  });

  it('rejects startsAt late in 9999 pushing endsAt to UTC year 10000 and allows valid boundary', async () => {
    const overflow = await manager.post(PATH).send({
      movieId: movie.id,
      roomId: homeRoom.id,
      startsAt: '9999-12-31T22:30:00.000Z',
      format: '2D',
      languageMode: 'subtitled',
    });
    expectError(overflow, 422, 'VALIDATION_ERROR');
    expect(overflow.body.error.details).toMatchObject([{ field: 'startsAt' }]);
    expect(await trx('showtimes').where({ room_id: homeRoom.id })).toHaveLength(0);

    const nearBoundary = await manager
      .post(PATH)
      .send({
        movieId: movie.id,
        roomId: homeRoom.id,
        startsAt: '9999-12-31T21:44:00.000Z',
        format: '2D',
        languageMode: 'subtitled',
      })
      .expect(201);
    expect(nearBoundary.body.data.endsAt).toBe('9999-12-31T23:44:00.000Z');
  });
});

describe('GET /showtimes/:id', () => {
  it('returns detail DTO with movie, cinema, room, minPrice and hides internal columns', async () => {
    const show = await insertShowtime({ status: 'on_sale' });
    const res = await guest.get(showPath(show.id)).expect(200);
    expect(res.body.data).toEqual({
      id: show.id,
      movieId: movie.id,
      roomId: homeRoom.id,
      cinemaId: home.id,
      startsAt: FUTURE_START,
      endsAt: FUTURE_END,
      format: '2D',
      languageMode: 'subtitled',
      status: 'on_sale',
      movie: { id: movie.id, title: movie.title },
      cinema: { id: home.id, name: home.name },
      room: { id: homeRoom.id, name: homeRoom.name },
      minPrice: 75000,
    });
    expect(res.body.data).not.toHaveProperty('blockedUntil');
    expect(res.body.data).not.toHaveProperty('createdBy');
  });

  it('returns nullable minPrice on draft when price rules are absent', async () => {
    await isolatePriceRules();
    const draft = await insertShowtime({ status: 'draft' });
    const res = await manager.get(showPath(draft.id)).expect(200);
    expect(res.body.data.minPrice).toBeNull();
  });

  it('computes minPrice from seat types actually present in the room on create, open and detail', async () => {
    await trx('seats').insert([
      { room_id: homeRoom.id, row_label: 'A', seat_number: 1, type: 'vip', col_span: 1 },
      { room_id: homeRoom.id, row_label: 'A', seat_number: 2, type: 'vip', col_span: 1 },
    ]);

    const created = await manager
      .post(PATH)
      .send({
        movieId: movie.id,
        roomId: homeRoom.id,
        startsAt: FUTURE_START,
        format: '2D',
        languageMode: 'subtitled',
      })
      .expect(201);
    expect(created.body.data.minPrice).toBe(105000);

    const opened = await manager
      .patch(statusPath(created.body.data.id))
      .send({ status: 'on_sale' })
      .expect(200);
    expect(opened.body.data.minPrice).toBe(105000);

    const detail = await guest.get(showPath(created.body.data.id)).expect(200);
    expect(detail.body.data.minPrice).toBe(105000);
  });

  it('enforces role visibility, effective status as of now and cinema scope', async () => {
    const draft = await insertShowtime({ status: 'draft', startsAt: '2099-01-05T03:00:00.000Z' });
    const otherOnSale = await insertShowtime({
      roomId: otherRoom.id,
      status: 'on_sale',
      startsAt: '2099-01-05T03:00:00.000Z',
    });
    const ongoing = await insertShowtime({
      roomId: secondHomeRoom.id,
      status: 'on_sale',
      startsAt: new Date(Date.now() - 30 * 60_000).toISOString(),
      durationMinutes: 120,
    });
    const finished = await insertShowtime({
      roomId: homeRoom.id,
      status: 'on_sale',
      startsAt: new Date(Date.now() - 180 * 60_000).toISOString(),
      durationMinutes: 120,
    });

    // Draft hidden from guest, customer and staff; visible to manager and admin
    expectError(await guest.get(showPath(draft.id)), 404, 'NOT_FOUND');
    expectError(await customer.get(showPath(draft.id)), 404, 'NOT_FOUND');
    expectError(await staff.get(showPath(draft.id)), 404, 'NOT_FOUND');
    await manager.get(showPath(draft.id)).expect(200);
    await admin.get(showPath(draft.id)).expect(200);

    // Effective started/completed hidden from public & staff, computed for manager & admin
    expectError(await guest.get(showPath(ongoing.id)), 404, 'NOT_FOUND');
    expectError(await staff.get(showPath(ongoing.id)), 404, 'NOT_FOUND');
    expectError(await customer.get(showPath(finished.id)), 404, 'NOT_FOUND');
    expect((await manager.get(showPath(ongoing.id)).expect(200)).body.data.status).toBe('started');
    expect((await admin.get(showPath(finished.id)).expect(200)).body.data.status).toBe('completed');

    // Cross-cinema 404 for manager and staff even when on_sale
    expectError(await manager.get(showPath(otherOnSale.id)), 404, 'NOT_FOUND');
    expectError(await staff.get(showPath(otherOnSale.id)), 404, 'NOT_FOUND');
    await guest.get(showPath(otherOnSale.id)).expect(200);
    await admin.get(showPath(otherOnSale.id)).expect(200);
    expectError(await guest.get(showPath('bad-id')), 422, 'VALIDATION_ERROR');
  });
});

describe('GET /showtimes', () => {
  it('filters effective status before pagination, sorts by startsAt and enforces scopes', async () => {
    const draft = await insertShowtime({
      roomId: homeRoom.id,
      status: 'draft',
      startsAt: '2099-01-05T03:00:00.000Z',
    });
    const ongoing = await insertShowtime({
      roomId: homeRoom.id,
      status: 'on_sale',
      startsAt: new Date(Date.now() - 30 * 60_000).toISOString(),
    });
    const saleEarly = await insertShowtime({
      roomId: homeRoom.id,
      status: 'on_sale',
      startsAt: '2099-02-01T03:00:00.000Z',
    });
    const saleLate = await insertShowtime({
      roomId: secondHomeRoom.id,
      status: 'on_sale',
      startsAt: '2099-02-01T06:00:00.000Z',
    });
    const otherSale = await insertShowtime({
      roomId: otherRoom.id,
      status: 'on_sale',
      startsAt: '2099-02-01T09:00:00.000Z',
    });

    // Manager scoped to home: 4 showtimes total, only 2 effective on_sale
    const page1 = await manager
      .get(PATH)
      .query({ status: 'on_sale', pageSize: 1, page: 1 })
      .expect(200);
    expect(page1.body.meta).toEqual({ page: 1, pageSize: 1, total: 2, totalPages: 2 });
    expect(page1.body.data.map((s) => s.id)).toEqual([saleEarly.id]);

    const page2 = await manager
      .get(PATH)
      .query({ status: 'on_sale', pageSize: 1, page: 2 })
      .expect(200);
    expect(page2.body.data.map((s) => s.id)).toEqual([saleLate.id]);

    const desc = await manager
      .get(PATH)
      .query({ status: 'on_sale', sort: 'startsAt:desc' })
      .expect(200);
    expect(desc.body.data.map((s) => s.id)).toEqual([saleLate.id, saleEarly.id]);

    const startedList = await manager.get(PATH).query({ status: 'started' }).expect(200);
    expect(startedList.body.meta.total).toBe(1);
    expect(startedList.body.data[0]).toMatchObject({ id: ongoing.id, status: 'started' });

    // Staff sees only effective on_sale in own cinema
    const staffList = await staff.get(PATH).expect(200);
    expect(staffList.body.data.map((s) => s.id)).toEqual([saleEarly.id, saleLate.id]);

    // Guest and customer see effective on_sale across cinemas, never draft/started
    for (const client of [guest, customer]) {
      const list = await client
        .get(PATH)
        .query({ sort: 'startsAt:desc', pageSize: 100 })
        .expect(200);
      const ids = list.body.data.map((s) => s.id);
      expect(ids).toEqual(expect.arrayContaining([saleEarly.id, saleLate.id, otherSale.id]));
      expect(ids).not.toContain(draft.id);
      expect(ids).not.toContain(ongoing.id);
      expect(list.body.data.every((s) => s.status === 'on_sale')).toBe(true);
    }

    // Status query param forbidden for guest, customer and staff
    expectError(await guest.get(PATH).query({ status: 'draft' }), 403, 'FORBIDDEN');
    expectError(await customer.get(PATH).query({ status: 'on_sale' }), 403, 'FORBIDDEN');
    expectError(await staff.get(PATH).query({ status: 'on_sale' }), 403, 'FORBIDDEN');

    // Admin can list across cinemas with status filter
    const adminDrafts = await admin
      .get(PATH)
      .query({ status: 'draft', sort: 'startsAt:desc', pageSize: 100 })
      .expect(200);
    expect(adminDrafts.body.data.map((s) => s.id)).toContain(draft.id);
    expect(adminDrafts.body.data.every((s) => s.status === 'draft')).toBe(true);

    expectError(await manager.get(PATH).query({ sort: 'status:asc' }), 422, 'VALIDATION_ERROR');
  });

  it('filters by movieId, cinemaId, Vietnam calendar date, format, and timeFrom/timeTo', async () => {
    const prevDayEnd = await insertShowtime({
      movieId: movie.id,
      roomId: homeRoom.id,
      durationMinutes: 60,
      format: '2D',
      status: 'on_sale',
      startsAt: '2099-06-14T16:59:59.000Z', // 2099-06-14 23:59:59+07:00
    });
    const vnMidnight = await insertShowtime({
      movieId: movie.id,
      roomId: secondHomeRoom.id,
      durationMinutes: 60,
      format: '2D',
      status: 'on_sale',
      startsAt: '2099-06-14T17:00:00.000Z', // 2099-06-15 00:00:00+07:00 (UTC date 06-14)
    });
    const middayWithSeconds = await insertShowtime({
      movieId: movie.id,
      roomId: homeRoom.id,
      durationMinutes: 60,
      format: 'IMAX',
      status: 'on_sale',
      startsAt: '2099-06-15T07:30:45.000Z', // 2099-06-15 14:30:45+07:00
    });
    const otherCinemaShow = await insertShowtime({
      movieId: movie.id,
      roomId: otherRoom.id,
      durationMinutes: 60,
      format: 'IMAX',
      status: 'on_sale',
      startsAt: '2099-06-15T07:30:45.000Z', // 2099-06-15 14:30:45+07:00
    });
    const otherMovieShow = await insertShowtime({
      movieId: shortMovie.id,
      roomId: secondHomeRoom.id,
      durationMinutes: 60,
      format: '3D',
      status: 'on_sale',
      startsAt: '2099-06-15T10:00:00.000Z', // 2099-06-15 17:00:00+07:00
    });
    const vnLastMinute = await insertShowtime({
      movieId: movie.id,
      roomId: homeRoom.id,
      durationMinutes: 60,
      format: '2D',
      status: 'on_sale',
      startsAt: '2099-06-15T16:59:45.000Z', // 2099-06-15 23:59:45+07:00
    });
    const nextVnMidnight = await insertShowtime({
      movieId: movie.id,
      roomId: secondHomeRoom.id,
      durationMinutes: 60,
      format: '2D',
      status: 'on_sale',
      startsAt: '2099-06-15T17:00:00.000Z', // 2099-06-16 00:00:00+07:00 (UTC date 06-15)
    });

    // Unrelated on_sale IMAX show on 2099-06-15 in the 23:59 window (different movie & cinema)
    const [unrelatedCinema] = await trx('cinemas')
      .insert([{ name: `Rạp Nhiễu ${randomUUID()}` }])
      .returning(['id']);
    const [unrelatedRoom] = await trx('rooms')
      .insert([{ cinema_id: unrelatedCinema.id, name: 'Phòng Nhiễu' }])
      .returning(['id']);
    const [unrelatedMovie] = await trx('movies')
      .insert([
        {
          title: `Phim Nhiễu ${randomUUID()}`,
          title_search: 'phim nhieu',
          duration_minutes: 90,
          age_rating: 'P',
          status: 'now_showing',
        },
      ])
      .returning(['id']);
    const unrelatedNoise = await insertShowtime({
      movieId: unrelatedMovie.id,
      roomId: unrelatedRoom.id,
      durationMinutes: 60,
      format: 'IMAX',
      status: 'on_sale',
      startsAt: '2099-06-15T16:59:30.000Z', // 2099-06-15 23:59:30+07:00
    });

    const tiedIds = [middayWithSeconds.id, otherCinemaShow.id].sort();

    // Vietnam calendar day boundaries vs UTC day (scoped to isolate from unrelated shows)
    const onVnDayForMovie = await guest
      .get(PATH)
      .query({ movieId: movie.id, date: '2099-06-15' })
      .expect(200);
    expect(onVnDayForMovie.body.meta.total).toBe(4);
    expect(onVnDayForMovie.body.data.map((s) => s.id)).toEqual([
      vnMidnight.id,
      ...tiedIds,
      vnLastMinute.id,
    ]);

    const onVnDayForHome = await guest
      .get(PATH)
      .query({ cinemaId: home.id, date: '2099-06-15' })
      .expect(200);
    expect(onVnDayForHome.body.meta.total).toBe(4);
    expect(onVnDayForHome.body.data.map((s) => s.id)).toEqual([
      vnMidnight.id,
      middayWithSeconds.id,
      otherMovieShow.id,
      vnLastMinute.id,
    ]);

    const onPrevVnDay = await guest
      .get(PATH)
      .query({ movieId: movie.id, date: '2099-06-14' })
      .expect(200);
    expect(onPrevVnDay.body.data.map((s) => s.id)).toEqual([prevDayEnd.id]);

    const onNextVnDay = await guest
      .get(PATH)
      .query({ movieId: movie.id, date: '2099-06-16' })
      .expect(200);
    expect(onNextVnDay.body.data.map((s) => s.id)).toEqual([nextVnMidnight.id]);

    // movieId, cinemaId, format filters
    const byMovie = await guest.get(PATH).query({ movieId: shortMovie.id }).expect(200);
    expect(byMovie.body.meta.total).toBe(1);
    expect(byMovie.body.data.map((s) => s.id)).toEqual([otherMovieShow.id]);

    const byCinema = await guest.get(PATH).query({ cinemaId: other.id }).expect(200);
    expect(byCinema.body.meta.total).toBe(1);
    expect(byCinema.body.data.map((s) => s.id)).toEqual([otherCinemaShow.id]);

    const byFormat = await guest
      .get(PATH)
      .query({ movieId: movie.id, date: '2099-06-15', format: 'IMAX' })
      .expect(200);
    expect(byFormat.body.meta.total).toBe(2);
    expect(byFormat.body.data.map((s) => s.id)).toEqual(tiedIds);

    const byFormat3D = await guest.get(PATH).query({ cinemaId: home.id, format: '3D' }).expect(200);
    expect(byFormat3D.body.meta.total).toBe(1);
    expect(byFormat3D.body.data.map((s) => s.id)).toEqual([otherMovieShow.id]);

    // One-sided timeFrom / timeTo and inclusive final minute with seconds
    const fromMidday = await guest
      .get(PATH)
      .query({ date: '2099-06-15', cinemaId: home.id, timeFrom: '14:30' })
      .expect(200);
    expect(fromMidday.body.data.map((s) => s.id)).toEqual([
      middayWithSeconds.id,
      otherMovieShow.id,
      vnLastMinute.id,
    ]);

    const afterMiddayMinute = await guest
      .get(PATH)
      .query({ date: '2099-06-15', cinemaId: home.id, timeFrom: '14:31' })
      .expect(200);
    expect(afterMiddayMinute.body.data.map((s) => s.id)).toEqual([
      otherMovieShow.id,
      vnLastMinute.id,
    ]);

    const toMidday = await guest
      .get(PATH)
      .query({ date: '2099-06-15', cinemaId: home.id, timeTo: '14:30' })
      .expect(200);
    expect(toMidday.body.data.map((s) => s.id)).toEqual([vnMidnight.id, middayWithSeconds.id]);

    const exactFinalMinute = await guest
      .get(PATH)
      .query({ movieId: movie.id, date: '2099-06-15', timeFrom: '23:59', timeTo: '23:59' })
      .expect(200);
    expect(exactFinalMinute.body.meta.total).toBe(1);
    expect(exactFinalMinute.body.data.map((s) => s.id)).toEqual([vnLastMinute.id]);

    // Regression: unrelated noise show matches date/format/23:59 under its own scope, excluded above
    const unrelatedMatch = await guest
      .get(PATH)
      .query({
        movieId: unrelatedMovie.id,
        cinemaId: unrelatedCinema.id,
        date: '2099-06-15',
        format: 'IMAX',
        timeFrom: '23:59',
        timeTo: '23:59',
      })
      .expect(200);
    expect(unrelatedMatch.body.data.map((s) => s.id)).toEqual([unrelatedNoise.id]);

    // One-sided time filters without date apply across multiple Vietnam dates
    const midnightAcrossDays = await guest
      .get(PATH)
      .query({ movieId: movie.id, cinemaId: home.id, timeTo: '00:00' })
      .expect(200);
    expect(midnightAcrossDays.body.data.map((s) => s.id)).toEqual([
      vnMidnight.id,
      nextVnMidnight.id,
    ]);

    const lateAcrossDays = await guest
      .get(PATH)
      .query({ movieId: movie.id, cinemaId: home.id, timeFrom: '23:59' })
      .expect(200);
    expect(lateAcrossDays.body.data.map((s) => s.id)).toEqual([prevDayEnd.id, vnLastMinute.id]);

    // Combined six filters
    const combined = await guest
      .get(PATH)
      .query({
        movieId: movie.id,
        cinemaId: home.id,
        date: '2099-06-15',
        format: 'IMAX',
        timeFrom: '14:30',
        timeTo: '14:30',
      })
      .expect(200);
    expect(combined.body.meta).toEqual({ page: 1, pageSize: 20, total: 1, totalPages: 1 });
    expect(combined.body.data.map((s) => s.id)).toEqual([middayWithSeconds.id]);
  });

  it('enforces guest effective status, scope intersection with cinemaId, pagination and ordering under filters', async () => {
    const homeSale1 = await insertShowtime({
      movieId: movie.id,
      roomId: homeRoom.id,
      format: '2D',
      status: 'on_sale',
      startsAt: '2099-07-10T02:00:00.000Z',
    });
    const homeSale2 = await insertShowtime({
      movieId: movie.id,
      roomId: homeRoom.id,
      format: '2D',
      status: 'on_sale',
      startsAt: '2099-07-10T06:00:00.000Z',
    });
    const homeSale3 = await insertShowtime({
      movieId: movie.id,
      roomId: homeRoom.id,
      format: '2D',
      status: 'on_sale',
      startsAt: '2099-07-10T10:00:00.000Z',
    });
    const homeDraft = await insertShowtime({
      movieId: movie.id,
      roomId: secondHomeRoom.id,
      format: '2D',
      status: 'draft',
      startsAt: '2099-07-10T04:00:00.000Z',
    });
    await insertShowtime({
      movieId: movie.id,
      roomId: secondHomeRoom.id,
      format: '2D',
      status: 'cancelled',
      startsAt: '2099-07-10T08:00:00.000Z',
    });
    await insertShowtime({
      movieId: movie.id,
      roomId: secondHomeRoom.id,
      format: '2D',
      status: 'on_sale',
      startsAt: new Date(Date.now() - 30 * 60_000).toISOString(), // effective started
    });
    const otherSale = await insertShowtime({
      movieId: movie.id,
      roomId: otherRoom.id,
      format: '2D',
      status: 'on_sale',
      startsAt: '2099-07-10T06:00:00.000Z',
    });

    // Guest sees only effective on_sale even when filters match draft/cancelled/started
    const guestFiltered = await guest
      .get(PATH)
      .query({ movieId: movie.id, cinemaId: home.id, format: '2D' })
      .expect(200);
    expect(guestFiltered.body.meta).toEqual({ page: 1, pageSize: 20, total: 3, totalPages: 1 });
    expect(guestFiltered.body.data.map((s) => s.id)).toEqual([
      homeSale1.id,
      homeSale2.id,
      homeSale3.id,
    ]);

    // Count, pagination, and descending order under filters
    const page1 = await guest
      .get(PATH)
      .query({
        movieId: movie.id,
        cinemaId: home.id,
        date: '2099-07-10',
        format: '2D',
        page: 1,
        pageSize: 2,
      })
      .expect(200);
    expect(page1.body.meta).toEqual({ page: 1, pageSize: 2, total: 3, totalPages: 2 });
    expect(page1.body.data.map((s) => s.id)).toEqual([homeSale1.id, homeSale2.id]);

    const page2 = await guest
      .get(PATH)
      .query({
        movieId: movie.id,
        cinemaId: home.id,
        date: '2099-07-10',
        format: '2D',
        page: 2,
        pageSize: 2,
      })
      .expect(200);
    expect(page2.body.meta).toEqual({ page: 2, pageSize: 2, total: 3, totalPages: 2 });
    expect(page2.body.data.map((s) => s.id)).toEqual([homeSale3.id]);

    const desc = await guest
      .get(PATH)
      .query({
        movieId: movie.id,
        cinemaId: home.id,
        date: '2099-07-10',
        format: '2D',
        sort: 'startsAt:desc',
      })
      .expect(200);
    expect(desc.body.data.map((s) => s.id)).toEqual([homeSale3.id, homeSale2.id, homeSale1.id]);

    // Manager & staff own cinema intersects explicit cinemaId
    const mgrOwn = await manager
      .get(PATH)
      .query({ cinemaId: home.id, date: '2099-07-10', status: 'draft' })
      .expect(200);
    expect(mgrOwn.body.meta.total).toBe(1);
    expect(mgrOwn.body.data.map((s) => s.id)).toEqual([homeDraft.id]);

    const mgrOther = await manager
      .get(PATH)
      .query({ cinemaId: other.id, date: '2099-07-10' })
      .expect(200);
    expect(mgrOther.body.data).toEqual([]);
    expect(mgrOther.body.meta).toEqual({ page: 1, pageSize: 20, total: 0, totalPages: 0 });

    const staffOwn = await staff
      .get(PATH)
      .query({ cinemaId: home.id, date: '2099-07-10' })
      .expect(200);
    expect(staffOwn.body.meta.total).toBe(3);
    expect(staffOwn.body.data.map((s) => s.id)).toEqual([homeSale1.id, homeSale2.id, homeSale3.id]);

    const staffOther = await staff
      .get(PATH)
      .query({ cinemaId: other.id, date: '2099-07-10' })
      .expect(200);
    expect(staffOther.body.data).toEqual([]);
    expect(staffOther.body.meta).toEqual({ page: 1, pageSize: 20, total: 0, totalPages: 0 });

    const adminOther = await admin
      .get(PATH)
      .query({ cinemaId: other.id, date: '2099-07-10' })
      .expect(200);
    expect(adminOther.body.meta.total).toBe(1);
    expect(adminOther.body.data.map((s) => s.id)).toEqual([otherSale.id]);
  });

  it('rejects invalid showtime filter query params with 422 VALIDATION_ERROR', async () => {
    for (const invalidQuery of [
      { movieId: 'not-a-uuid' },
      { cinemaId: 'not-a-uuid' },
      { date: '2026-02-29' },
      { date: '0000-01-01' },
      { date: '2026-13-01' },
      { date: '2026-1-5' },
      { format: '4DX' },
      { timeFrom: '24:00' },
      { timeFrom: '9:00' },
      { timeTo: '12:60' },
      { timeTo: '12:00:00' },
      { timeFrom: '18:00', timeTo: '17:59' },
    ]) {
      expectError(await guest.get(PATH).query(invalidQuery), 422, 'VALIDATION_ERROR');
    }
  });
});

describe('PATCH /showtimes/:id and DELETE /showtimes/:id', () => {
  it('updates a draft showtime, recalculates endsAt and rejects cross-cinema reassignment', async () => {
    await insertPriceRules(home.id, '3D', { standard: 95000, vip: 125000, couple: 195000 });
    const draft = await insertShowtime({ status: 'draft', startsAt: FUTURE_START });
    const newStart = '2099-01-05T08:00:00.000Z';
    const updated = await manager
      .patch(showPath(draft.id))
      .send({
        movieId: shortMovie.id,
        roomId: secondHomeRoom.id,
        startsAt: newStart,
        format: '3D',
        languageMode: 'dubbed',
      })
      .expect(200);

    expect(updated.body.data).toEqual({
      id: draft.id,
      movieId: shortMovie.id,
      roomId: secondHomeRoom.id,
      cinemaId: home.id,
      startsAt: newStart,
      endsAt: '2099-01-05T09:30:00.000Z',
      format: '3D',
      languageMode: 'dubbed',
      status: 'draft',
      movie: { id: shortMovie.id, title: shortMovie.title },
      cinema: { id: home.id, name: home.name },
      room: { id: secondHomeRoom.id, name: secondHomeRoom.name },
      minPrice: 95000,
    });
    expect(updated.body.data).not.toHaveProperty('blockedUntil');
    expect(updated.body.data).not.toHaveProperty('createdBy');

    // Manager cannot reassign own draft to another cinema's room; missing room returns 404
    expectError(
      await manager.patch(showPath(draft.id)).send({ roomId: otherRoom.id }),
      404,
      'NOT_FOUND',
    );
    expectError(
      await admin.patch(showPath(draft.id)).send({ roomId: randomUUID() }),
      404,
      'NOT_FOUND',
    );
  });

  it('rejects PATCH startsAt pushing endsAt to UTC year 10000 and allows valid near boundary', async () => {
    const draft = await insertShowtime({
      roomId: secondHomeRoom.id,
      status: 'draft',
      startsAt: FUTURE_START,
    });
    const overflow = await manager
      .patch(showPath(draft.id))
      .send({ startsAt: '9999-12-31T22:30:00.000Z' });
    expectError(overflow, 422, 'VALIDATION_ERROR');
    expect(overflow.body.error.details).toMatchObject([{ field: 'startsAt' }]);
    const unchanged = await trx('showtimes').where({ id: draft.id }).first();
    expect(new Date(unchanged.startsAt).toISOString()).toBe(FUTURE_START);

    const updated = await manager
      .patch(showPath(draft.id))
      .send({ startsAt: '9999-12-31T21:44:00.000Z' })
      .expect(200);
    expect(updated.body.data.endsAt).toBe('9999-12-31T23:44:00.000Z');
  });

  it('blocks update on overlap and blocks edit/remove on non-draft showtimes', async () => {
    const blocker = await insertShowtime({ status: 'draft', startsAt: '2099-01-05T03:00:00.000Z' });
    const draft = await insertShowtime({ status: 'draft', startsAt: '2099-01-05T07:00:00.000Z' });
    expectError(
      await manager.patch(showPath(draft.id)).send({ startsAt: '2099-01-05T05:10:00.000Z' }),
      409,
      'SHOWTIME_OVERLAP',
    );

    const onSale = await insertShowtime({
      roomId: secondHomeRoom.id,
      status: 'on_sale',
      startsAt: '2099-01-05T03:00:00.000Z',
    });
    const cancelled = await insertShowtime({
      roomId: secondHomeRoom.id,
      status: 'cancelled',
      startsAt: '2099-01-05T07:00:00.000Z',
    });

    for (const locked of [onSale, cancelled]) {
      expectError(
        await manager.patch(showPath(locked.id)).send({ languageMode: 'dubbed' }),
        409,
        'INVALID_STATE',
      );
      expectError(await manager.delete(showPath(locked.id)), 409, 'INVALID_STATE');
    }

    // Draft can be deleted cleanly
    await manager.delete(showPath(blocker.id)).expect(204, '');
    expect(await trx('showtimes').where({ id: blocker.id })).toHaveLength(0);
  });

  it('enforces auth and cinema scope on PATCH and DELETE', async () => {
    const otherDraft = await insertShowtime({ roomId: otherRoom.id, status: 'draft' });
    expectError(
      await guest.patch(showPath(otherDraft.id)).send({ format: '3D' }),
      401,
      'UNAUTHENTICATED',
    );
    expectError(await guest.delete(showPath(otherDraft.id)), 401, 'UNAUTHENTICATED');
    expectError(
      await staff.patch(showPath(otherDraft.id)).send({ format: '3D' }),
      403,
      'FORBIDDEN',
    );
    expectError(await customer.delete(showPath(otherDraft.id)), 403, 'FORBIDDEN');
    expectError(
      await manager.patch(showPath(otherDraft.id)).send({ format: '3D' }),
      404,
      'NOT_FOUND',
    );
    expectError(await manager.delete(showPath(otherDraft.id)), 404, 'NOT_FOUND');
    await admin.delete(showPath(otherDraft.id)).expect(204, '');
  });
});

describe('PATCH /showtimes/:id/status', () => {
  it('opens draft for sale only when prices exist and startsAt is in the future', async () => {
    const pastDraft = await insertShowtime({
      status: 'draft',
      startsAt: new Date(Date.now() - 60 * 60_000).toISOString(),
    });
    expectError(
      await manager.patch(statusPath(pastDraft.id)).send({ status: 'on_sale' }),
      409,
      'INVALID_STATE',
    );

    const futureDraft = await insertShowtime({ status: 'draft', startsAt: FUTURE_START });
    await isolatePriceRules();
    expectError(
      await manager.patch(statusPath(futureDraft.id)).send({ status: 'on_sale' }),
      409,
      'INVALID_STATE',
    );

    await insertPriceRules(home.id, '2D');
    const opened = await manager
      .patch(statusPath(futureDraft.id))
      .send({ status: 'on_sale' })
      .expect(200);
    expect(opened.body.data.status).toBe('on_sale');
  });

  it.each(['valid', 'checked_in'])(
    'blocks cancelling a showtime with a %s ticket without mutating ticket or show',
    async (ticketStatus) => {
      await isolateTickets();
      const show = await insertShowtime({ status: 'on_sale', startsAt: FUTURE_START });
      const [ticket] = await trx('tickets')
        .insert({ showtime_id: show.id, status: ticketStatus })
        .returning('*');

      expectError(
        await manager.patch(statusPath(show.id)).send({ status: 'cancelled' }),
        409,
        'INVALID_STATE',
      );
      expectError(
        await admin.patch(statusPath(show.id)).send({ status: 'cancelled' }),
        409,
        'INVALID_STATE',
      );
      expect((await trx('showtimes').where({ id: show.id }).first()).status).toBe('on_sale');
      expect(await trx('tickets').where({ id: ticket.id }).first()).toEqual(ticket);
    },
  );

  it('allows cancelling draft or on_sale without active tickets and rejects invalid transitions', async () => {
    const draft = await insertShowtime({ status: 'draft', startsAt: '2099-01-05T03:00:00.000Z' });
    const cancelledDraft = await manager
      .patch(statusPath(draft.id))
      .send({ status: 'cancelled' })
      .expect(200);
    expect(cancelledDraft.body.data.status).toBe('cancelled');

    // Cannot reopen cancelled
    expectError(
      await manager.patch(statusPath(draft.id)).send({ status: 'on_sale' }),
      409,
      'INVALID_STATE',
    );

    // on_sale with only cancelled ticket can be cancelled
    await isolateTickets();
    const onSale = await insertShowtime({
      roomId: secondHomeRoom.id,
      status: 'on_sale',
      startsAt: '2099-01-05T03:00:00.000Z',
    });
    await trx('tickets').insert({ showtime_id: onSale.id, status: 'cancelled' });
    const cancelledSale = await manager
      .patch(statusPath(onSale.id))
      .send({ status: 'cancelled' })
      .expect(200);
    expect(cancelledSale.body.data.status).toBe('cancelled');

    // Effective started cannot be cancelled
    const started = await insertShowtime({
      roomId: secondHomeRoom.id,
      status: 'on_sale',
      startsAt: new Date(Date.now() - 30 * 60_000).toISOString(),
    });
    expectError(
      await manager.patch(statusPath(started.id)).send({ status: 'cancelled' }),
      409,
      'INVALID_STATE',
    );

    // Invalid target status, scope and auth
    expectError(
      await manager.patch(statusPath(onSale.id)).send({ status: 'started' }),
      422,
      'VALIDATION_ERROR',
    );
    const otherShow = await insertShowtime({ roomId: otherRoom.id, status: 'draft' });
    expectError(
      await manager.patch(statusPath(otherShow.id)).send({ status: 'cancelled' }),
      404,
      'NOT_FOUND',
    );
    expectError(
      await staff.patch(statusPath(onSale.id)).send({ status: 'cancelled' }),
      403,
      'FORBIDDEN',
    );
  });
});

describe('syncShowtimeStatuses and getShowtimeForSale', () => {
  it('syncShowtimeStatuses transitions due on_sale and started rows in isolated temp fixture', async () => {
    await trx.raw(
      'CREATE TEMP TABLE showtimes (LIKE showtimes INCLUDING DEFAULTS INCLUDING CONSTRAINTS) ON COMMIT DROP',
    );
    const pastDraft = await insertShowtime({
      status: 'draft',
      startsAt: new Date(Date.now() - 200 * 60_000).toISOString(),
    });
    const pastCancelled = await insertShowtime({
      status: 'cancelled',
      startsAt: new Date(Date.now() - 200 * 60_000).toISOString(),
    });
    const futureSale = await insertShowtime({
      status: 'on_sale',
      startsAt: FUTURE_START,
    });
    const runningSale = await insertShowtime({
      roomId: secondHomeRoom.id,
      status: 'on_sale',
      startsAt: new Date(Date.now() - 30 * 60_000).toISOString(),
    });
    const endedSale = await insertShowtime({
      roomId: otherRoom.id,
      status: 'on_sale',
      startsAt: new Date(Date.now() - 180 * 60_000).toISOString(),
    });
    const endedStarted = await insertShowtime({
      roomId: homeRoom.id,
      status: 'started',
      startsAt: new Date(Date.now() - 180 * 60_000).toISOString(),
    });

    await syncShowtimeStatuses(trx);

    const rows = await trx('showtimes').select('id', 'status');
    const byId = new Map(rows.map((r) => [r.id, r.status]));
    expect(byId.get(pastDraft.id)).toBe('draft');
    expect(byId.get(pastCancelled.id)).toBe('cancelled');
    expect(byId.get(futureSale.id)).toBe('on_sale');
    expect(byId.get(runningSale.id)).toBe('started');
    expect(byId.get(endedSale.id)).toBe('completed');
    expect(byId.get(endedStarted.id)).toBe('completed');
  });

  it('getShowtimeForSale handles missing, draft, expired and on_sale with room', async () => {
    const deps = { repository: createShowtimeRepository(trx), AppError: TestAppError };
    const draft = await insertShowtime({ status: 'draft', startsAt: FUTURE_START });
    const expired = await insertShowtime({
      roomId: secondHomeRoom.id,
      status: 'on_sale',
      startsAt: new Date(Date.now() - 15 * 60_000).toISOString(),
    });
    const sale = await insertShowtime({
      roomId: otherRoom.id,
      status: 'on_sale',
      startsAt: FUTURE_START,
    });

    await expect(getShowtimeForSale(randomUUID(), deps)).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });
    await expect(getShowtimeForSale(draft.id, deps)).rejects.toMatchObject({
      status: 409,
      code: 'INVALID_STATE',
    });
    await expect(getShowtimeForSale(expired.id, deps)).rejects.toMatchObject({
      status: 409,
      code: 'INVALID_STATE',
    });

    const result = await getShowtimeForSale(sale.id, deps);
    expect(result).toMatchObject({
      id: sale.id,
      cinemaId: other.id,
      format: '2D',
      status: 'on_sale',
      room: { id: otherRoom.id, name: otherRoom.name },
    });
  });
});

describe('inactive room rules and PostgreSQL concurrency', () => {
  function interceptLockRoom(repo, onBeforeLockRoom) {
    return {
      ...repo,
      transaction(operation) {
        return repo.transaction((tx) => operation(interceptLockRoom(tx, onBeforeLockRoom)));
      },
      async lockRoom(id, scope) {
        await onBeforeLockRoom(id);
        return repo.lockRoom(id, scope);
      },
    };
  }

  async function createCommittedFixture() {
    const [cinema] = await db('cinemas')
      .insert({ name: `Rạp Đồng Thời ${randomUUID()}` })
      .returning(['id', 'name']);
    const [roomA, roomB] = await db('rooms')
      .insert([
        { cinema_id: cinema.id, name: 'Phòng A', status: 'active' },
        { cinema_id: cinema.id, name: 'Phòng B', status: 'active' },
      ])
      .returning(['id', 'cinema_id', 'name', 'status']);
    const [fixtureMovie] = await db('movies')
      .insert({
        title: `Phim Đồng Thời ${randomUUID()}`,
        title_search: 'phim dong thoi',
        duration_minutes: 120,
        age_rating: 'P',
        status: 'now_showing',
      })
      .returning(['id', 'title', 'duration_minutes']);
    const [fixtureManager] = await db('users')
      .insert({
        email: `manager-concurrency-${randomUUID()}@example.test`,
        password_hash: 'fixture-password-hash',
        full_name: 'Quản lý Đồng thời',
        role: 'manager',
        cinema_id: cinema.id,
      })
      .returning('id');
    const priceRows = [];
    for (const dayType of ['weekday', 'weekend']) {
      for (const [seatType, price] of Object.entries({
        standard: 75000,
        vip: 105000,
        couple: 170000,
      })) {
        priceRows.push({
          cinema_id: cinema.id,
          format: '2D',
          seat_type: seatType,
          day_type: dayType,
          price,
        });
      }
    }
    await db('price_rules').insert(priceRows);
    const [draft] = await db('showtimes')
      .insert({
        movie_id: fixtureMovie.id,
        room_id: roomA.id,
        starts_at: FUTURE_START,
        ends_at: FUTURE_END,
        blocked_until: FUTURE_BLOCKED,
        format: '2D',
        language_mode: 'subtitled',
        status: 'draft',
        created_by: fixtureManager.id,
      })
      .returning(['id', 'room_id', 'status']);

    const actor = {
      id: fixtureManager.id,
      role: 'manager',
      cinemaId: cinema.id,
      cinemaScope: cinema.id,
    };

    async function cleanup() {
      await db('showtimes').whereIn('room_id', [roomA.id, roomB.id]).del();
      await db('price_rules').where({ cinema_id: cinema.id }).del();
      await db('rooms').where({ cinema_id: cinema.id }).del();
      await db('movies').where({ id: fixtureMovie.id }).del();
      await db('users').where({ id: fixtureManager.id }).del();
      await db('cinemas').where({ id: cinema.id }).del();
    }

    return { cinema, roomA, roomB, movie: fixtureMovie, actor, draft, cleanup };
  }

  it('rejects POST /showtimes on an inactive room with 409 INVALID_STATE while keeping scoped 404 first', async () => {
    await trx('rooms').whereIn('id', [homeRoom.id, otherRoom.id]).update({ status: 'inactive' });

    const homePayload = {
      movieId: movie.id,
      roomId: homeRoom.id,
      startsAt: FUTURE_START,
      format: '2D',
      languageMode: 'subtitled',
    };
    const otherPayload = { ...homePayload, roomId: otherRoom.id };

    expectError(await manager.post(PATH).send(homePayload), 409, 'INVALID_STATE');
    expectError(await admin.post(PATH).send(homePayload), 409, 'INVALID_STATE');
    expectError(await admin.post(PATH).send(otherPayload), 409, 'INVALID_STATE');
    // Manager must still get scoped 404 for another cinema's inactive room.
    expectError(await manager.post(PATH).send(otherPayload), 404, 'NOT_FOUND');

    expect(await trx('showtimes').whereIn('room_id', [homeRoom.id, otherRoom.id])).toHaveLength(0);
  });

  it('rejects PATCH /showtimes/:id on inactive target room, keeps scoped 404 first and allows moving to active room', async () => {
    const [secondInactiveHomeRoom] = await trx('rooms')
      .insert({ cinema_id: home.id, name: 'Phòng Bảo Trì', status: 'inactive' })
      .returning(['id']);
    const draftInInactive = await insertShowtime({
      roomId: homeRoom.id,
      status: 'draft',
      startsAt: FUTURE_START,
    });
    const draftInActive = await insertShowtime({
      roomId: secondHomeRoom.id,
      status: 'draft',
      startsAt: '2099-01-06T03:00:00.000Z',
    });
    const otherDraftInInactive = await insertShowtime({
      roomId: otherRoom.id,
      status: 'draft',
      startsAt: FUTURE_START,
    });

    await trx('rooms').whereIn('id', [homeRoom.id, otherRoom.id]).update({ status: 'inactive' });

    // Updating draft on inactive room (implicit same room, explicit same room, or another inactive room) -> 409
    expectError(
      await manager.patch(showPath(draftInInactive.id)).send({ format: '3D' }),
      409,
      'INVALID_STATE',
    );
    expectError(
      await manager
        .patch(showPath(draftInInactive.id))
        .send({ roomId: homeRoom.id, languageMode: 'dubbed' }),
      409,
      'INVALID_STATE',
    );
    expectError(
      await manager.patch(showPath(draftInInactive.id)).send({ roomId: secondInactiveHomeRoom.id }),
      409,
      'INVALID_STATE',
    );
    expectError(
      await admin.patch(showPath(draftInInactive.id)).send({ format: '3D' }),
      409,
      'INVALID_STATE',
    );

    // Moving draft from active room into an inactive room -> 409
    expectError(
      await manager.patch(showPath(draftInActive.id)).send({ roomId: homeRoom.id }),
      409,
      'INVALID_STATE',
    );

    // Scoped 404 stays ahead of inactive 409 for managers
    expectError(
      await manager.patch(showPath(otherDraftInInactive.id)).send({ format: '3D' }),
      404,
      'NOT_FOUND',
    );
    expectError(
      await manager.patch(showPath(draftInActive.id)).send({ roomId: otherRoom.id }),
      404,
      'NOT_FOUND',
    );

    // Moving draft from inactive room to active room in scope succeeds
    const moved = await manager
      .patch(showPath(draftInInactive.id))
      .send({ roomId: secondHomeRoom.id, languageMode: 'dubbed' })
      .expect(200);
    expect(moved.body.data).toMatchObject({
      id: draftInInactive.id,
      roomId: secondHomeRoom.id,
      languageMode: 'dubbed',
      status: 'draft',
    });
  });

  it('rejects opening draft on inactive room while allowing cancel, delete and preserving existing on_sale', async () => {
    const draftToBlock = await insertShowtime({
      roomId: homeRoom.id,
      status: 'draft',
      startsAt: FUTURE_START,
    });
    const draftToCancel = await insertShowtime({
      roomId: homeRoom.id,
      status: 'draft',
      startsAt: '2099-01-06T03:00:00.000Z',
    });
    const draftToDelete = await insertShowtime({
      roomId: homeRoom.id,
      status: 'draft',
      startsAt: '2099-01-07T03:00:00.000Z',
    });
    const existingOnSale = await insertShowtime({
      roomId: homeRoom.id,
      status: 'on_sale',
      startsAt: '2099-01-08T03:00:00.000Z',
    });
    const onSaleToCancel = await insertShowtime({
      roomId: homeRoom.id,
      status: 'on_sale',
      startsAt: '2099-01-09T03:00:00.000Z',
    });
    const otherDraft = await insertShowtime({
      roomId: otherRoom.id,
      status: 'draft',
      startsAt: FUTURE_START,
    });

    await trx('rooms').whereIn('id', [homeRoom.id, otherRoom.id]).update({ status: 'inactive' });

    // Opening draft on inactive room -> 409 INVALID_STATE; out-of-scope -> 404 NOT_FOUND
    expectError(
      await manager.patch(statusPath(draftToBlock.id)).send({ status: 'on_sale' }),
      409,
      'INVALID_STATE',
    );
    expectError(
      await admin.patch(statusPath(draftToBlock.id)).send({ status: 'on_sale' }),
      409,
      'INVALID_STATE',
    );
    expectError(
      await manager.patch(statusPath(otherDraft.id)).send({ status: 'on_sale' }),
      404,
      'NOT_FOUND',
    );
    expect((await trx('showtimes').where({ id: draftToBlock.id }).first()).status).toBe('draft');

    // Moving the draft to an active room lets it open normally
    await manager.patch(showPath(draftToBlock.id)).send({ roomId: secondHomeRoom.id }).expect(200);
    const opened = await manager
      .patch(statusPath(draftToBlock.id))
      .send({ status: 'on_sale' })
      .expect(200);
    expect(opened.body.data.status).toBe('on_sale');

    // Cancelling draft and on_sale (without tickets) and deleting draft on inactive room stay allowed
    await manager.patch(statusPath(draftToCancel.id)).send({ status: 'cancelled' }).expect(200);
    await manager.patch(statusPath(onSaleToCancel.id)).send({ status: 'cancelled' }).expect(200);
    await manager.delete(showPath(draftToDelete.id)).expect(204, '');
    expect(await trx('showtimes').where({ id: draftToDelete.id })).toHaveLength(0);

    // Existing on_sale showtime on a now-inactive room stays visible and bookable via getShowtimeForSale
    const publicList = await guest
      .get(PATH)
      .query({ cinemaId: home.id, date: '2099-01-08' })
      .expect(200);
    expect(publicList.body.data.map((s) => s.id)).toEqual([existingOnSale.id]);

    const publicDetail = await guest.get(showPath(existingOnSale.id)).expect(200);
    expect(publicDetail.body.data).toMatchObject({ id: existingOnSale.id, status: 'on_sale' });

    const forSale = await getShowtimeForSale(existingOnSale.id, {
      repository: createShowtimeRepository(trx),
      AppError: TestAppError,
    });
    expect(forSale).toMatchObject({
      id: existingOnSale.id,
      status: 'on_sale',
      room: { id: homeRoom.id, name: homeRoom.name },
    });
  });

  it('serializes opening a draft against concurrent room deactivation via room row lock', async () => {
    await trx.rollback();
    trx = null;
    const fixture = await createCommittedFixture();
    let releaseRoomTx;
    let notifyRoomUpdated;
    let notifyEnteringLockRoom;
    const roomUpdated = new Promise((resolve) => {
      notifyRoomUpdated = resolve;
    });
    const roomTxGate = new Promise((resolve) => {
      releaseRoomTx = resolve;
    });
    const enteringLockRoom = new Promise((resolve) => {
      notifyEnteringLockRoom = resolve;
    });

    let deactivationPid;
    let openerPid;
    const roomDeactivation = db.transaction(async (roomTrx) => {
      const { rows } = await roomTrx.raw('SELECT pg_backend_pid() AS pid');
      deactivationPid = rows[0].pid;
      await roomTrx('rooms').where({ id: fixture.roomA.id }).update({ status: 'inactive' });
      notifyRoomUpdated();
      await roomTxGate;
    });
    roomDeactivation.catch(() => {});

    let openerSettled = false;
    let openerPromise;
    try {
      await Promise.race([roomUpdated, roomDeactivation]);
      expect(deactivationPid).toEqual(expect.any(Number));

      const baseRepo = createShowtimeRepository(db);
      const openerRepo = {
        ...baseRepo,
        transaction(operation) {
          return db.transaction(async (openerTrx) => {
            const { rows } = await openerTrx.raw('SELECT pg_backend_pid() AS pid');
            openerPid = rows[0].pid;
            return operation(createShowtimeRepository(openerTrx));
          });
        },
      };
      const openerService = createShowtimeService(
        interceptLockRoom(openerRepo, () => {
          notifyEnteringLockRoom();
        }),
        TestAppError,
      );
      openerPromise = openerService
        .changeStatus(fixture.draft.id, 'on_sale', fixture.actor)
        .finally(() => {
          openerSettled = true;
        });
      openerPromise.catch(() => {});

      await Promise.race([enteringLockRoom, openerPromise]);
      expect(openerSettled).toBe(false);
      expect(openerPid).toEqual(expect.any(Number));
      expect(openerPid).not.toBe(deactivationPid);

      await vi.waitFor(
        async () => {
          const { rows } = await db.raw('SELECT pg_blocking_pids(?::int) AS blocking_pids', [
            openerPid,
          ]);
          expect(rows[0].blockingPids).toContain(deactivationPid);
        },
        { timeout: 2000, interval: 25 },
      );
      expect(openerSettled).toBe(false);

      releaseRoomTx();
      await roomDeactivation;

      await expect(openerPromise).rejects.toMatchObject({
        status: 409,
        code: 'INVALID_STATE',
      });

      const stored = await db('showtimes').where({ id: fixture.draft.id }).first('status');
      expect(stored.status).toBe('draft');
    } finally {
      releaseRoomTx();
      await Promise.allSettled([roomDeactivation, openerPromise]);
      await fixture.cleanup();
    }
  });

  it('rejects opening a draft when a concurrent update moves it to another room that becomes inactive', async () => {
    await trx.rollback();
    trx = null;
    const fixture = await createCommittedFixture();
    let notifySnapshotTaken;
    let allowLockRoom;
    const snapshotTaken = new Promise((resolve) => {
      notifySnapshotTaken = resolve;
    });
    const lockRoomGate = new Promise((resolve) => {
      allowLockRoom = resolve;
    });

    const openerService = createShowtimeService(
      interceptLockRoom(createShowtimeRepository(db), async () => {
        notifySnapshotTaken();
        await lockRoomGate;
      }),
      TestAppError,
    );
    const concurrentService = createShowtimeService(createShowtimeRepository(db), TestAppError);

    let openerPromise;
    try {
      openerPromise = openerService.changeStatus(fixture.draft.id, 'on_sale', fixture.actor);
      openerPromise.catch(() => {});

      await Promise.race([snapshotTaken, openerPromise]);

      await concurrentService.update(fixture.draft.id, { roomId: fixture.roomB.id }, fixture.actor);
      await db('rooms').where({ id: fixture.roomB.id }).update({ status: 'inactive' });

      allowLockRoom();

      await expect(openerPromise).rejects.toMatchObject({
        status: 409,
        code: 'INVALID_STATE',
      });

      const stored = await db('showtimes')
        .where({ id: fixture.draft.id })
        .first('room_id', 'status');
      expect(stored).toEqual({ roomId: fixture.roomB.id, status: 'draft' });
    } finally {
      allowLockRoom();
      await Promise.allSettled([openerPromise]);
      await fixture.cleanup();
    }
  });
});
