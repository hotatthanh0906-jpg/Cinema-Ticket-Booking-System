import { randomUUID } from 'node:crypto';
import { Router } from 'express';
import { SignJWT } from 'jose';
import pino from 'pino';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { signWebhookPayload } from '@cinema/shared/webhooks';
import { createApp } from '../../src/app.js';
import { loadJwtConfig } from '../../src/config/jwt-config.js';
import { createAuthenticate } from '../../src/middlewares/authenticate.js';
import { createAuthorizationRepository } from '../../src/modules/auth/authorization.repository.js';
import { createSeatHoldService } from '../../src/modules/booking/seat-hold.service.js';
import { createSeatStatusService } from '../../src/modules/booking/seat-status.service.js';
import { getPriceMap } from '../../src/modules/catalog/pricing.service.js';
import { createShowtimeRepository } from '../../src/modules/catalog/showtime.repository.js';
import { getShowtimeForSale } from '../../src/modules/catalog/showtime.service.js';
import { signAccessToken } from '../../src/utils/access-token.js';
import { AppError } from '../../src/utils/app-error.js';
import { createCatalogTestDb } from '../helpers/catalog-test-db.js';

const API = '/api/v1';
const WEB_ORIGIN = 'https://cinema.example.test';
const SILENT_LOGGER = pino({ level: 'silent' });
const FUTURE_START = '2099-05-14T10:00:00.000Z';
const FUTURE_SECOND_START = '2099-05-14T13:00:00.000Z';
const FUTURE_THIRD_START = '2099-05-15T06:00:00.000Z';

const JWT_ENV = {
  JWT_SECRET: 'test-only-catalog-integration-jwt-secret',
  JWT_ISSUER: 'cinema-core',
  JWT_AUDIENCE: 'cinema-web',
  ACCESS_TOKEN_TTL_SECONDS: '900',
};
const JWT_CONFIG = loadJwtConfig(JWT_ENV);
const WRONG_JWT_CONFIG = loadJwtConfig({
  ...JWT_ENV,
  JWT_SECRET: 'test-only-wrong-signing-secret-32-bytes!',
});

let db;
let trx;
let fixture;

function stubJwtEnv(values = JWT_ENV) {
  for (const [key, value] of Object.entries(values)) {
    vi.stubEnv(key, value);
  }
}

function clearJwtEnv() {
  stubJwtEnv({
    JWT_SECRET: '',
    JWT_ISSUER: '',
    JWT_AUDIENCE: '',
    ACCESS_TOKEN_TTL_SECONDS: '',
  });
}

function bearer(token) {
  return `Bearer ${token}`;
}

async function fetchAllPages(client, path, { query = {}, auth } = {}) {
  const pageSize = query.pageSize ?? 100;
  const fetchPage = async (page) => {
    let req = client.get(path).query({ ...query, page, pageSize });
    if (auth) {
      req = req.set('Authorization', auth);
    }
    return req.expect(200);
  };

  const firstRes = await fetchPage(1);
  const { meta: firstMeta } = firstRes.body;
  expect(firstMeta).toMatchObject({ page: 1, pageSize });
  expect(Number.isSafeInteger(firstMeta.total) && firstMeta.total >= 0).toBe(true);

  const total = firstMeta.total;
  const totalPages = Math.ceil(total / pageSize);
  expect(firstMeta.totalPages).toBe(totalPages);

  const items = [...firstRes.body.data];
  for (let page = 2; page <= totalPages; page += 1) {
    const res = await fetchPage(page);
    expect(res.body.meta).toEqual({ page, pageSize, total, totalPages });
    items.push(...res.body.data);
  }

  expect(items).toHaveLength(total);
  return { items, total, totalPages };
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

async function signExpiredToken(user, config = JWT_CONFIG) {
  const issuedAt = Math.floor(Date.now() / 1000) - 1800;
  const payload = { role: user.role };
  if (user.cinemaId) {
    payload.cinemaId = user.cinemaId;
  }

  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(user.id)
    .setIssuer(config.issuer)
    .setAudience(config.audience)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + 60)
    .sign(config.secretKey);
}

async function insertUser(role, cinemaId = null, overrides = {}) {
  const [user] = await trx('users')
    .insert({
      email: `${role}-${randomUUID()}@example.test`,
      passwordHash: 'test-only-password-hash',
      fullName: `Người dùng ${role}`,
      role,
      cinemaId,
      status: 'active',
      emailVerifiedAt: new Date('2026-01-01T00:00:00Z'),
      ...overrides,
    })
    .returning(['id', 'role', 'cinemaId']);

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
        cinemaId,
        format,
        seatType,
        dayType,
        price,
      });
    }
  }
  return trx('price_rules')
    .insert(rows)
    .returning(['id', 'cinemaId', 'format', 'seatType', 'dayType', 'price']);
}

async function insertShowtime({
  movieId,
  roomId,
  startsAt,
  durationMinutes = 120,
  format = '2D',
  languageMode = 'subtitled',
  status = 'on_sale',
  createdBy = null,
}) {
  const startMs = Date.parse(startsAt);
  const endsAt = new Date(startMs + durationMinutes * 60_000).toISOString();
  const blockedUntil = new Date(startMs + (durationMinutes + 15) * 60_000).toISOString();
  const [row] = await trx('showtimes')
    .insert({
      movieId,
      roomId,
      startsAt,
      endsAt,
      blockedUntil,
      format,
      languageMode,
      status,
      createdBy,
    })
    .returning('id');

  return { id: row.id, movieId, roomId, startsAt, endsAt, format, languageMode, status };
}

async function seedFixture() {
  const token = randomUUID().replaceAll('-', '').slice(0, 12);

  const [homeCinema, otherCinema] = await trx('cinemas')
    .insert([
      {
        name: `Rạp Trung Tâm ${token}`,
        address: '12 Nguyễn Huệ',
        city: 'TP.HCM',
        phone: '02811112222',
      },
      {
        name: `Rạp Ngoại Ô ${token}`,
        address: '99 Lê Lợi',
        city: 'Hà Nội',
        phone: '02433334444',
      },
    ])
    .returning(['id', 'name', 'address', 'city', 'phone']);

  const [homeRoom, otherRoom] = await trx('rooms')
    .insert([
      { cinemaId: homeCinema.id, name: 'Phòng 1' },
      { cinemaId: otherCinema.id, name: 'Phòng 2' },
    ])
    .returning(['id', 'cinemaId', 'name', 'status']);

  const homeSeats = await trx('seats')
    .insert([
      { roomId: homeRoom.id, rowLabel: 'A', seatNumber: 1, type: 'standard', colSpan: 1 },
      { roomId: homeRoom.id, rowLabel: 'A', seatNumber: 2, type: 'standard', colSpan: 1 },
      { roomId: homeRoom.id, rowLabel: 'B', seatNumber: 1, type: 'vip', colSpan: 1 },
      { roomId: homeRoom.id, rowLabel: 'H', seatNumber: 1, type: 'couple', colSpan: 2 },
    ])
    .returning(['id', 'rowLabel', 'seatNumber', 'type', 'colSpan']);

  const [genre] = await trx('genres')
    .insert({ name: `Hành động ${token}` })
    .returning(['id', 'name']);

  const [movie] = await trx('movies')
    .insert({
      title: `Đêm Trắng ${token}`,
      titleSearch: `dem trang ${token}`,
      originalTitle: 'White Night',
      synopsis: 'Phim kiểm thử tích hợp danh mục.',
      durationMinutes: 120,
      releaseDate: '2028-05-01',
      ageRating: 'T13',
      status: 'now_showing',
      posterUrl: '/posters/dem-trang.jpg',
      trailerUrl: 'https://video.example.test/dem-trang',
    })
    .returning(['id', 'title', 'posterUrl']);

  await trx('movie_genres').insert({ movieId: movie.id, genreId: genre.id });

  await insertPriceRules(homeCinema.id, '2D', { standard: 75000, vip: 105000, couple: 170000 });
  await insertPriceRules(otherCinema.id, '2D', { standard: 80000, vip: 110000, couple: 180000 });

  const [homeRule, otherRule] = await trx('price_rules')
    .insert([
      {
        cinemaId: homeCinema.id,
        format: 'IMAX',
        seatType: 'standard',
        dayType: 'weekday',
        price: 11,
      },
      {
        cinemaId: otherCinema.id,
        format: 'IMAX',
        seatType: 'standard',
        dayType: 'weekday',
        price: 12,
      },
    ])
    .returning(['id', 'cinemaId', 'format', 'seatType', 'dayType', 'price']);

  const [activeCombo, inactiveCombo] = await trx('combos')
    .insert([
      {
        name: `Combo Bắp ${token}`,
        description: '1 bắp lớn, 2 nước ngọt',
        price: 10,
        imageUrl: '/images/combo.jpg',
        isActive: true,
      },
      {
        name: `Combo Ẩn ${token}`,
        description: 'Tạm ngưng bán',
        price: 11,
        imageUrl: null,
        isActive: false,
      },
    ])
    .returning(['id', 'name', 'description', 'price', 'imageUrl', 'isActive']);

  const adminUser = await insertUser('admin');
  const managerUser = await insertUser('manager', homeCinema.id);
  const staffUser = await insertUser('staff', homeCinema.id);
  const customerUser = await insertUser('customer');

  const homeOnSaleShow = await insertShowtime({
    movieId: movie.id,
    roomId: homeRoom.id,
    startsAt: FUTURE_START,
    status: 'on_sale',
    createdBy: managerUser.id,
  });
  const homeDraftShow = await insertShowtime({
    movieId: movie.id,
    roomId: homeRoom.id,
    startsAt: FUTURE_SECOND_START,
    status: 'draft',
    createdBy: managerUser.id,
  });
  const otherOnSaleShow = await insertShowtime({
    movieId: movie.id,
    roomId: otherRoom.id,
    startsAt: FUTURE_START,
    status: 'on_sale',
    createdBy: adminUser.id,
  });
  const otherDraftShow = await insertShowtime({
    movieId: movie.id,
    roomId: otherRoom.id,
    startsAt: FUTURE_SECOND_START,
    status: 'draft',
    createdBy: adminUser.id,
  });

  const [adminToken, managerToken, staffToken, customerToken] = await Promise.all([
    signAccessToken(adminUser, JWT_CONFIG),
    signAccessToken(managerUser, JWT_CONFIG),
    signAccessToken(staffUser, JWT_CONFIG),
    signAccessToken(customerUser, JWT_CONFIG),
  ]);

  return {
    token,
    homeCinema,
    otherCinema,
    homeRoom,
    otherRoom,
    homeSeats,
    genre,
    movie,
    homeRule,
    otherRule,
    activeCombo,
    inactiveCombo,
    homeOnSaleShow,
    homeDraftShow,
    otherOnSaleShow,
    otherDraftShow,
    adminUser,
    managerUser,
    staffUser,
    customerUser,
    adminToken,
    managerToken,
    staffToken,
    customerToken,
  };
}

function buildApp(overrides = {}) {
  return createApp({
    db: trx,
    webBaseUrl: WEB_ORIGIN,
    logger: SILENT_LOGGER,
    dbCheck: () => trx.raw('SELECT 1 AS ok'),
    ...overrides,
  });
}

function buildSeatServices(database) {
  const showtimeRepo = createShowtimeRepository(database);
  const txGetShowtimeForSale = (showtimeId) =>
    getShowtimeForSale(showtimeId, { repository: showtimeRepo, AppError });
  const txGetPriceMap = (params) =>
    getPriceMap(params, {
      AppError,
      findPriceRules: (query) => showtimeRepo.findPriceRules(query),
    });

  return {
    seatStatusService: createSeatStatusService({
      db: database,
      getShowtimeForSale: txGetShowtimeForSale,
      getPriceMap: txGetPriceMap,
    }),
    seatHoldService: createSeatHoldService({
      db: database,
      getShowtimeForSale: txGetShowtimeForSale,
      getPriceMap: txGetPriceMap,
    }),
  };
}

beforeAll(() => {
  db = createCatalogTestDb();
});

beforeEach(async () => {
  trx = await db.transaction();
  fixture = await seedFixture();
});

afterEach(async () => {
  vi.unstubAllEnvs();
  await trx?.rollback();
});

afterAll(async () => {
  await db?.destroy();
});

describe('Lazy default auth and optional router/authenticate overrides', () => {
  it('serves public catalog routes without JWT env and fails closed on protected requests', async () => {
    clearJwtEnv();
    const client = request(buildApp());

    const moviesRes = await client
      .get(`${API}/movies`)
      .query({ q: `dem trang ${fixture.token}` })
      .expect(200);
    expect(moviesRes.headers['x-request-id']).toBeTruthy();
    expect(moviesRes.headers['x-content-type-options']).toBe('nosniff');
    expect(moviesRes.body.data.map((item) => item.id)).toEqual([fixture.movie.id]);

    await client.get(`${API}/cinemas/${fixture.homeCinema.id}`).expect(200);
    await client.get(`${API}/showtimes`).query({ movieId: fixture.movie.id }).expect(200);
    await client.get(`${API}/combos`).query({ sort: 'price:asc' }).expect(200);

    const protectedRes = await client
      .post(`${API}/cinemas`)
      .set('Authorization', bearer(fixture.adminToken))
      .send({ name: `Rạp Mới ${fixture.token}`, address: '1 Đường A', city: 'TP.HCM' });
    expectError(protectedRes, 500, 'INTERNAL_ERROR');
    expect(JSON.stringify(protectedRes.body)).not.toContain('JWT_SECRET');
  });

  it('supports injected deps.authenticate and deps.catalogRouter overrides', async () => {
    clearJwtEnv();
    const injectedAuthApp = buildApp({
      authenticate: createAuthenticate({
        jwtConfig: JWT_CONFIG,
        repository: createAuthorizationRepository(trx),
      }),
    });

    const createdGenre = await request(injectedAuthApp)
      .post(`${API}/genres`)
      .set('Authorization', bearer(fixture.adminToken))
      .send({ name: `Khoa học ${fixture.token}` })
      .expect(201);
    expect(createdGenre.headers.location).toBe(`${API}/genres/${createdGenre.body.data.id}`);

    const customCatalog = Router();
    customCatalog.get('/movies', (_req, res) => res.json({ data: [{ id: 'custom-catalog' }] }));
    const customRes = await request(buildApp({ catalogRouter: customCatalog }))
      .get(`${API}/movies`)
      .expect(200);
    expect(customRes.body).toEqual({ data: [{ id: 'custom-catalog' }] });
  });
});

describe('Catalog integration through createApp with real PostgreSQL and JWT auth', () => {
  let client;

  beforeEach(() => {
    stubJwtEnv();
    client = request(buildApp());
  });

  it('serves public movies, suggestions, cinemas, on_sale showtimes and active combos', async () => {
    const moviesRes = await client
      .get(`${API}/movies`)
      .query({
        q: `  DEM TRANG ${fixture.token}  `,
        genreId: fixture.genre.id,
        status: 'now_showing',
      })
      .expect(200);
    expect(moviesRes.body).toEqual({
      data: [
        expect.objectContaining({
          id: fixture.movie.id,
          title: fixture.movie.title,
          genres: [fixture.genre],
        }),
      ],
      meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
    });

    const movieDetail = await client.get(`${API}/movies/${fixture.movie.id}`).expect(200);
    expect(movieDetail.body.data).toMatchObject({
      id: fixture.movie.id,
      title: fixture.movie.title,
      releaseDate: '2028-05-01',
      genres: [fixture.genre],
    });

    const suggestions = await client
      .get(`${API}/search/suggestions`)
      .query({ q: `dem trang ${fixture.token}` })
      .expect(200);
    expect(suggestions.body).toEqual({
      data: [
        {
          id: fixture.movie.id,
          title: fixture.movie.title,
          posterUrl: fixture.movie.posterUrl,
        },
      ],
    });

    const cinemasList = await client.get(`${API}/cinemas`).query({ pageSize: 5 }).expect(200);
    expect(cinemasList.body.meta).toMatchObject({ page: 1, pageSize: 5 });
    await client
      .get(`${API}/cinemas/${fixture.homeCinema.id}`)
      .expect(200, { data: fixture.homeCinema });

    const showtimesList = await client
      .get(`${API}/showtimes`)
      .query({ movieId: fixture.movie.id, cinemaId: fixture.homeCinema.id })
      .expect(200);
    expect(showtimesList.body.data.map((show) => show.id)).toEqual([fixture.homeOnSaleShow.id]);

    const showtimeDetail = await client
      .get(`${API}/showtimes/${fixture.homeOnSaleShow.id}`)
      .expect(200);
    expect(showtimeDetail.body.data).toMatchObject({
      id: fixture.homeOnSaleShow.id,
      cinemaId: fixture.homeCinema.id,
      status: 'on_sale',
      minPrice: 75000,
      movie: { id: fixture.movie.id, title: fixture.movie.title },
      cinema: { id: fixture.homeCinema.id, name: fixture.homeCinema.name },
      room: { id: fixture.homeRoom.id, name: fixture.homeRoom.name },
    });
    expectError(await client.get(`${API}/showtimes/${fixture.homeDraftShow.id}`), 404, 'NOT_FOUND');

    const { items: combos } = await fetchAllPages(client, `${API}/combos`, {
      query: { sort: 'price:asc', pageSize: 100 },
    });
    const comboIds = combos.map((combo) => combo.id);
    expect(comboIds).toContain(fixture.activeCombo.id);
    expect(comboIds).not.toContain(fixture.inactiveCombo.id);
    expect(combos.every((combo) => combo.isActive === true)).toBe(true);
  });

  it('returns 422 VALIDATION_ERROR for invalid public queries and admin payloads', async () => {
    expectError(
      await client.get(`${API}/movies`).query({ sort: 'invalid:asc' }),
      422,
      'VALIDATION_ERROR',
    );
    expectError(
      await client.get(`${API}/search/suggestions`).query({ q: 'a' }),
      422,
      'VALIDATION_ERROR',
    );
    expectError(await client.get(`${API}/cinemas/not-a-uuid`), 422, 'VALIDATION_ERROR');
    expectError(
      await client.get(`${API}/showtimes`).query({ timeFrom: '20:00', timeTo: '10:00' }),
      422,
      'VALIDATION_ERROR',
    );
    expectError(
      await client.get(`${API}/combos`).query({ pageSize: 101 }),
      422,
      'VALIDATION_ERROR',
    );

    expectError(
      await client
        .post(`${API}/price-rules`)
        .set('Authorization', bearer(fixture.adminToken))
        .send({
          cinemaId: fixture.homeCinema.id,
          format: '3D',
          seatType: 'standard',
          dayType: 'weekday',
          price: 0,
        }),
      422,
      'VALIDATION_ERROR',
    );
    expectError(
      await client
        .post(`${API}/combos`)
        .set('Authorization', bearer(fixture.adminToken))
        .send({ name: '   ', price: 50000 }),
      422,
      'VALIDATION_ERROR',
    );
  });

  it('rejects missing, invalid, expired, unknown, locked and unverified tokens', async () => {
    expectError(await client.post(`${API}/cinemas`).send({}), 401, 'UNAUTHENTICATED');
    expectError(await client.get(`${API}/price-rules`), 401, 'UNAUTHENTICATED');
    expectError(await client.post(`${API}/showtimes`).send({}), 401, 'UNAUTHENTICATED');

    expectError(
      await client.get(`${API}/price-rules`).set('Authorization', 'Basic abc'),
      401,
      'INVALID_TOKEN',
    );
    expectError(
      await client.get(`${API}/price-rules`).set('Authorization', 'Bearer not-a-jwt'),
      401,
      'INVALID_TOKEN',
    );
    expectError(
      await client.get(`${API}/showtimes`).set('Authorization', 'Bearer not-a-jwt'),
      401,
      'INVALID_TOKEN',
    );

    const wrongSigToken = await signAccessToken(fixture.adminUser, WRONG_JWT_CONFIG);
    expectError(
      await client.get(`${API}/price-rules`).set('Authorization', bearer(wrongSigToken)),
      401,
      'INVALID_TOKEN',
    );

    const unknownUserToken = await signAccessToken(
      { id: randomUUID(), role: 'admin', cinemaId: null },
      JWT_CONFIG,
    );
    expectError(
      await client.get(`${API}/price-rules`).set('Authorization', bearer(unknownUserToken)),
      401,
      'INVALID_TOKEN',
    );

    const expiredToken = await signExpiredToken(fixture.adminUser);
    expectError(
      await client.get(`${API}/price-rules`).set('Authorization', bearer(expiredToken)),
      401,
      'TOKEN_EXPIRED',
    );

    const lockedUser = await insertUser('admin', null, { status: 'locked' });
    const lockedToken = await signAccessToken(lockedUser, JWT_CONFIG);
    expectError(
      await client.get(`${API}/price-rules`).set('Authorization', bearer(lockedToken)),
      403,
      'ACCOUNT_LOCKED',
    );

    const unverifiedUser = await insertUser('admin', null, {
      status: 'pending_verification',
      emailVerifiedAt: null,
    });
    const unverifiedToken = await signAccessToken(unverifiedUser, JWT_CONFIG);
    expectError(
      await client.get(`${API}/price-rules`).set('Authorization', bearer(unverifiedToken)),
      403,
      'EMAIL_NOT_VERIFIED',
    );
  });

  it('enforces 403 FORBIDDEN for customer, staff and manager on restricted endpoints', async () => {
    for (const [method, path] of [
      ['post', `${API}/cinemas`],
      ['get', `${API}/price-rules`],
      ['post', `${API}/combos`],
      ['post', `${API}/showtimes`],
    ]) {
      expectError(
        await client[method](path).set('Authorization', bearer(fixture.customerToken)),
        403,
        'FORBIDDEN',
      );
    }

    expectError(
      await client
        .get(`${API}/showtimes`)
        .query({ status: 'draft' })
        .set('Authorization', bearer(fixture.customerToken)),
      403,
      'FORBIDDEN',
    );

    for (const [method, path] of [
      ['get', `${API}/cinemas/${fixture.homeCinema.id}/rooms`],
      ['get', `${API}/price-rules`],
      ['post', `${API}/showtimes`],
    ]) {
      expectError(
        await client[method](path).set('Authorization', bearer(fixture.staffToken)),
        403,
        'FORBIDDEN',
      );
    }

    expectError(
      await client
        .get(`${API}/showtimes`)
        .query({ status: 'on_sale' })
        .set('Authorization', bearer(fixture.staffToken)),
      403,
      'FORBIDDEN',
    );

    for (const [method, path] of [
      ['post', `${API}/cinemas`],
      ['post', `${API}/movies`],
      ['post', `${API}/price-rules`],
      ['post', `${API}/combos`],
    ]) {
      expectError(
        await client[method](path).set('Authorization', bearer(fixture.managerToken)),
        403,
        'FORBIDDEN',
      );
    }
  });

  it('allows admin full catalog management across cinemas, rooms, movies and pricing', async () => {
    const auth = bearer(fixture.adminToken);

    const cinemaRes = await client
      .post(`${API}/cinemas`)
      .set('Authorization', auth)
      .send({ name: `Rạp Admin ${fixture.token}`, address: '88 Đồng Khởi', city: 'TP.HCM' })
      .expect(201);
    const createdCinema = cinemaRes.body.data;
    expect(cinemaRes.headers.location).toBe(`${API}/cinemas/${createdCinema.id}`);

    const roomRes = await client
      .post(`${API}/cinemas/${createdCinema.id}/rooms`)
      .set('Authorization', auth)
      .send({ name: 'Phòng IMAX' })
      .expect(201);
    const createdRoom = roomRes.body.data;
    expect(roomRes.headers.location).toBe(`${API}/rooms/${createdRoom.id}`);

    const seatsRes = await client
      .put(`${API}/rooms/${createdRoom.id}/seats`)
      .set('Authorization', auth)
      .send({
        seats: [
          { row: 'A', number: 1, type: 'standard', colSpan: 1 },
          { row: 'H', number: 1, type: 'couple', colSpan: 2 },
        ],
      })
      .expect(200);
    expect(seatsRes.body.data.seats).toHaveLength(2);

    const movieRes = await client
      .post(`${API}/movies`)
      .set('Authorization', auth)
      .send({
        title: `Bình Minh ${fixture.token}`,
        durationMinutes: 110,
        ageRating: 'P',
        status: 'now_showing',
        genreIds: [fixture.genre.id],
      })
      .expect(201);
    expect(movieRes.headers.location).toBe(`${API}/movies/${movieRes.body.data.id}`);

    const ruleRes = await client
      .post(`${API}/price-rules`)
      .set('Authorization', auth)
      .send({
        cinemaId: createdCinema.id,
        format: '3D',
        seatType: 'standard',
        dayType: 'weekday',
        price: 95000,
      })
      .expect(201);
    await client
      .patch(`${API}/price-rules/${ruleRes.body.data.id}`)
      .set('Authorization', auth)
      .send({ price: 98000 })
      .expect(200);

    const { items: allRules } = await fetchAllPages(client, `${API}/price-rules`, {
      query: { sort: 'price:asc', pageSize: 100 },
      auth,
    });
    const allRuleIds = allRules.map((rule) => rule.id);
    expect(allRuleIds).toEqual(
      expect.arrayContaining([fixture.homeRule.id, fixture.otherRule.id, ruleRes.body.data.id]),
    );

    const comboRes = await client
      .post(`${API}/combos`)
      .set('Authorization', auth)
      .send({ name: `Combo Admin ${fixture.token}`, price: 120000 })
      .expect(201);
    await client
      .patch(`${API}/combos/${comboRes.body.data.id}`)
      .set('Authorization', auth)
      .send({ price: 125000, isActive: false })
      .expect(200);
    await client
      .delete(`${API}/combos/${comboRes.body.data.id}`)
      .set('Authorization', auth)
      .expect(204, '');

    const showRes = await client
      .post(`${API}/showtimes`)
      .set('Authorization', auth)
      .send({
        movieId: fixture.movie.id,
        roomId: fixture.otherRoom.id,
        startsAt: FUTURE_THIRD_START,
        format: '2D',
        languageMode: 'dubbed',
      })
      .expect(201);
    expect(showRes.body.data.status).toBe('draft');

    const opened = await client
      .patch(`${API}/showtimes/${showRes.body.data.id}/status`)
      .set('Authorization', auth)
      .send({ status: 'on_sale' })
      .expect(200);
    expect(opened.body.data.status).toBe('on_sale');
  });

  it('scopes manager and staff to own cinema and restricts wrong cinema with 404', async () => {
    const managerAuth = bearer(fixture.managerToken);
    const staffAuth = bearer(fixture.staffToken);

    const ownRooms = await client
      .get(`${API}/cinemas/${fixture.homeCinema.id}/rooms`)
      .set('Authorization', managerAuth)
      .expect(200);
    expect(ownRooms.body.data.map((room) => room.id)).toEqual([fixture.homeRoom.id]);

    const ownRoomDetail = await client
      .get(`${API}/rooms/${fixture.homeRoom.id}`)
      .set('Authorization', managerAuth)
      .expect(200);
    expect(ownRoomDetail.body.data.seats).toHaveLength(fixture.homeSeats.length);

    const ownShowCreated = await client
      .post(`${API}/showtimes`)
      .set('Authorization', managerAuth)
      .send({
        movieId: fixture.movie.id,
        roomId: fixture.homeRoom.id,
        startsAt: FUTURE_THIRD_START,
        format: '2D',
        languageMode: 'subtitled',
      })
      .expect(201);
    await client
      .patch(`${API}/showtimes/${ownShowCreated.body.data.id}/status`)
      .set('Authorization', managerAuth)
      .send({ status: 'on_sale' })
      .expect(200);

    const { items: managerRules } = await fetchAllPages(client, `${API}/price-rules`, {
      query: { sort: 'price:asc', pageSize: 100 },
      auth: managerAuth,
    });
    const managerRuleIds = managerRules.map((rule) => rule.id);
    expect(managerRuleIds).toContain(fixture.homeRule.id);
    expect(managerRuleIds).not.toContain(fixture.otherRule.id);
    expect(
      managerRules.every(
        (rule) => rule.cinemaId === null || rule.cinemaId === fixture.homeCinema.id,
      ),
    ).toBe(true);

    // Wrong cinema is restricted to 404 across rooms and showtimes
    expectError(
      await client
        .get(`${API}/cinemas/${fixture.otherCinema.id}/rooms`)
        .set('Authorization', managerAuth),
      404,
      'NOT_FOUND',
    );
    expectError(
      await client.get(`${API}/rooms/${fixture.otherRoom.id}`).set('Authorization', managerAuth),
      404,
      'NOT_FOUND',
    );
    expectError(
      await client.post(`${API}/showtimes`).set('Authorization', managerAuth).send({
        movieId: fixture.movie.id,
        roomId: fixture.otherRoom.id,
        startsAt: FUTURE_THIRD_START,
        format: '2D',
        languageMode: 'subtitled',
      }),
      404,
      'NOT_FOUND',
    );
    expectError(
      await client
        .get(`${API}/showtimes/${fixture.otherOnSaleShow.id}`)
        .set('Authorization', managerAuth),
      404,
      'NOT_FOUND',
    );
    expectError(
      await client
        .patch(`${API}/showtimes/${fixture.otherDraftShow.id}`)
        .set('Authorization', managerAuth)
        .send({ languageMode: 'dubbed' }),
      404,
      'NOT_FOUND',
    );
    expectError(
      await client
        .patch(`${API}/showtimes/${fixture.otherDraftShow.id}/status`)
        .set('Authorization', managerAuth)
        .send({ status: 'on_sale' }),
      404,
      'NOT_FOUND',
    );
    expectError(
      await client
        .delete(`${API}/showtimes/${fixture.otherDraftShow.id}`)
        .set('Authorization', managerAuth),
      404,
      'NOT_FOUND',
    );

    const otherCinemaFilter = await client
      .get(`${API}/showtimes`)
      .query({ cinemaId: fixture.otherCinema.id })
      .set('Authorization', managerAuth)
      .expect(200);
    expect(otherCinemaFilter.body.data).toEqual([]);

    // Staff scope: own on_sale showtime allowed, own draft and other cinema hidden
    await client
      .get(`${API}/showtimes/${fixture.homeOnSaleShow.id}`)
      .set('Authorization', staffAuth)
      .expect(200);
    expectError(
      await client
        .get(`${API}/showtimes/${fixture.homeDraftShow.id}`)
        .set('Authorization', staffAuth),
      404,
      'NOT_FOUND',
    );
    expectError(
      await client
        .get(`${API}/showtimes/${fixture.otherOnSaleShow.id}`)
        .set('Authorization', staffAuth),
      404,
      'NOT_FOUND',
    );
  });

  it('reads all bounded pages for combos beyond page 1 and multi-page admin/manager price rules', async () => {
    const cheaperCombos = Array.from({ length: 100 }, (_, index) => ({
      name: `Combo Rẻ ${String(index).padStart(3, '0')} ${fixture.token}`,
      description: 'Combo kiểm thử phân trang nhiều trang',
      price: 1,
      imageUrl: null,
      isActive: true,
    }));
    await trx('combos').insert(cheaperCombos);

    const firstComboPage = await client
      .get(`${API}/combos`)
      .query({ sort: 'price:asc', page: 1, pageSize: 100 })
      .expect(200);
    expect(firstComboPage.body.meta.totalPages).toBeGreaterThan(1);
    expect(firstComboPage.body.data.map((combo) => combo.id)).not.toContain(fixture.activeCombo.id);

    const allCombos = await fetchAllPages(client, `${API}/combos`, {
      query: { sort: 'price:asc', pageSize: 100 },
    });
    expect(allCombos.totalPages).toBeGreaterThan(1);
    const allComboIds = allCombos.items.map((combo) => combo.id);
    expect(allComboIds).toContain(fixture.activeCombo.id);
    expect(allComboIds).not.toContain(fixture.inactiveCombo.id);
    expect(allCombos.items.every((combo) => combo.isActive === true)).toBe(true);

    const [homeHighRule, otherHighRule] = await trx('price_rules')
      .insert([
        {
          cinemaId: fixture.homeCinema.id,
          format: 'IMAX',
          seatType: 'couple',
          dayType: 'weekend',
          price: 999999,
        },
        {
          cinemaId: fixture.otherCinema.id,
          format: 'IMAX',
          seatType: 'couple',
          dayType: 'weekend',
          price: 999998,
        },
      ])
      .returning(['id', 'cinemaId']);

    const [{ count: totalRuleCountRaw }] = await trx('price_rules').count({ count: '*' });
    const totalRuleCount = Number(totalRuleCountRaw);
    const adminPageSize = Math.min(100, Math.max(1, Math.ceil(totalRuleCount / 2)));

    const adminRules = await fetchAllPages(client, `${API}/price-rules`, {
      query: { sort: 'price:asc', pageSize: adminPageSize },
      auth: bearer(fixture.adminToken),
    });
    expect(adminRules.totalPages).toBeGreaterThan(1);
    expect(adminRules.items.map((rule) => rule.id)).toEqual(
      expect.arrayContaining([
        fixture.homeRule.id,
        fixture.otherRule.id,
        homeHighRule.id,
        otherHighRule.id,
      ]),
    );

    const managerRules = await fetchAllPages(client, `${API}/price-rules`, {
      query: { sort: 'price:asc', pageSize: 5 },
      auth: bearer(fixture.managerToken),
    });
    expect(managerRules.totalPages).toBeGreaterThan(1);
    const managerRuleIds = managerRules.items.map((rule) => rule.id);
    expect(managerRuleIds).toEqual(expect.arrayContaining([fixture.homeRule.id, homeHighRule.id]));
    expect(managerRuleIds).not.toContain(fixture.otherRule.id);
    expect(managerRuleIds).not.toContain(otherHighRule.id);
    expect(
      managerRules.items.every(
        (rule) => rule.cinemaId === null || rule.cinemaId === fixture.homeCinema.id,
      ),
    ).toBe(true);
  });

  it('preserves seat status, seat hold, SSR share and raw-body webhook routes', async () => {
    const webhookSecret = 'test-only-webhook-secret';
    const bookingService = { confirmPayment: vi.fn().mockResolvedValue(undefined) };
    const integratedClient = request(
      buildApp({
        ...buildSeatServices(trx),
        webhookSecret,
        webhookRepository: { recordEventIfNew: async () => true },
        bookingService,
      }),
    );

    const showId = fixture.homeOnSaleShow.id;
    const [seatA1, seatA2] = fixture.homeSeats;

    // Catalog showtime detail and Booking seat status coexist cleanly on /api/v1/showtimes/:id*
    await integratedClient.get(`${API}/showtimes/${showId}`).expect(200);

    const initialSeats = await integratedClient.get(`${API}/showtimes/${showId}/seats`).expect(200);
    expect(initialSeats.headers['cache-control']).toBe('no-store');
    expect(initialSeats.body.data.showtimeId).toBe(showId);
    expect(initialSeats.body.data.roomName).toBe(fixture.homeRoom.name);
    expect(initialSeats.body.data.seats.every((seat) => seat.status === 'available')).toBe(true);

    const holdRes = await integratedClient
      .post(`${API}/showtimes/${showId}/holds`)
      .send({ seatIds: [seatA1.id, seatA2.id] })
      .expect(201);
    const { holdId, guestToken } = holdRes.body.data;
    expect(holdRes.body.data).toMatchObject({
      holdId: expect.any(String),
      seatIds: [seatA1.id, seatA2.id],
      seatAmount: 150000,
      guestToken: expect.any(String),
    });

    const ownerSeats = await integratedClient
      .get(`${API}/showtimes/${showId}/seats`)
      .set('X-Guest-Token', guestToken)
      .expect(200);
    expect(ownerSeats.body.data.seats.find((s) => s.id === seatA1.id).status).toBe('heldByMe');

    const otherSeats = await integratedClient.get(`${API}/showtimes/${showId}/seats`).expect(200);
    expect(otherSeats.body.data.seats.find((s) => s.id === seatA1.id).status).toBe('held');

    await integratedClient
      .delete(`${API}/holds/${holdId}`)
      .set('X-Guest-Token', guestToken)
      .expect(204, '');

    const releasedSeats = await integratedClient
      .get(`${API}/showtimes/${showId}/seats`)
      .expect(200);
    expect(releasedSeats.body.data.seats.find((s) => s.id === seatA1.id).status).toBe('available');

    // SSR share route and raw-body webhook remain unaffected by /api/v1 catalog mounting
    const shareRes = await integratedClient.get(`/share/movies/${fixture.movie.id}`).expect(200);
    expect(shareRes.headers['content-type']).toMatch(/^text\/html\b/i);
    expect(shareRes.text).toContain(fixture.movie.title);

    const webhookPayload = {
      eventId: randomUUID(),
      type: 'payment.succeeded',
      paymentId: randomUUID(),
      bookingId: randomUUID(),
      amount: 150000,
      currency: 'VND',
      occurredAt: new Date().toISOString(),
    };
    const rawBody = JSON.stringify(webhookPayload, null, 2);
    const timestamp = Math.floor(Date.now() / 1000);
    await integratedClient
      .post('/internal/webhooks/payment')
      .type('json')
      .set('X-Webhook-Timestamp', String(timestamp))
      .set('X-Webhook-Signature', signWebhookPayload({ rawBody, timestamp, secret: webhookSecret }))
      .send(rawBody)
      .expect(200);
    expect(bookingService.confirmPayment).toHaveBeenCalledWith({
      bookingId: webhookPayload.bookingId,
      paymentId: webhookPayload.paymentId,
      amount: webhookPayload.amount,
    });

    expectError(await integratedClient.get(`${API}/does-not-exist`), 404, 'NOT_FOUND');
  });
});
