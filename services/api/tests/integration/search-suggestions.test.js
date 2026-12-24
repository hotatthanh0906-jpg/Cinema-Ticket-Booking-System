import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { normalizeSearch } from '../../src/modules/catalog/normalize-search.js';
import { catalogApp } from '../helpers/catalog-app.js';
import { createCatalogTestDb } from '../helpers/catalog-test-db.js';

const MOVIES_PATH = '/api/v1/movies';
const SUGGESTIONS_PATH = '/api/v1/search/suggestions';

let db;
let trx;
let guest;
let admin;
let genre;
let token;

beforeAll(() => {
  db = createCatalogTestDb();
});

beforeEach(async () => {
  trx = await db.transaction();
  guest = request(catalogApp(trx));
  admin = request(catalogApp(trx, 'admin'));
  token = randomUUID().replace(/-/g, '');
  [genre] = await trx('genres')
    .insert({ name: `Genre ${token}` })
    .returning(['id', 'name']);
});

afterEach(async () => {
  await trx?.rollback();
});

afterAll(async () => {
  await db?.destroy();
});

async function createMovie(overrides = {}) {
  const response = await admin
    .post(MOVIES_PATH)
    .send({
      title: `Đêm Trắng ${token}`,
      durationMinutes: 105,
      ageRating: 'T13',
      status: 'now_showing',
      posterUrl: '/posters/night.jpg',
      genreIds: [genre.id],
      ...overrides,
    })
    .expect(201);
  return response.body.data;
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

it('searches publicly without accents across all statuses and returns exact suggestion shape without meta', async () => {
  const comingSoon = await createMovie({
    title: `aa Đêm Trắng ${token}`,
    status: 'coming_soon',
    posterUrl: '/posters/coming.jpg',
  });
  const nowShowing = await createMovie({
    title: `ab Đêm Trắng ${token}`,
    status: 'now_showing',
    posterUrl: null,
  });
  const ended = await createMovie({
    title: `ac Đêm Trắng ${token}`,
    status: 'ended',
    posterUrl: 'https://example.org/ended.jpg',
  });
  await createMovie({ title: `Khác Hoàn Toàn ${token}` });

  const response = await guest
    .get(SUGGESTIONS_PATH)
    .query({ q: `  DEM    TRANG ${token}  ` })
    .expect(200);

  expect(Object.keys(response.body)).toEqual(['data']);
  expect(response.body.data).toEqual([
    { id: comingSoon.id, title: comingSoon.title, posterUrl: '/posters/coming.jpg' },
    { id: nowShowing.id, title: nowShowing.title, posterUrl: null },
    { id: ended.id, title: ended.title, posterUrl: 'https://example.org/ended.jpg' },
  ]);
  for (const item of response.body.data) {
    expect(Object.keys(item).sort()).toEqual(['id', 'posterUrl', 'title']);
  }
});

it('caps results at 8 and orders stably by title_search ascending then id ascending', async () => {
  const titles = [
    `ai ${token}`,
    `aa ${token}`,
    `ad ${token}`,
    `aa ${token}`,
    `ah ${token}`,
    `ac ${token}`,
    `ag ${token}`,
    `ab ${token}`,
    `af ${token}`,
    `ae ${token}`,
  ];
  const created = [];
  for (const title of titles) {
    created.push(await createMovie({ title }));
  }

  const expected = [...created]
    .sort((left, right) => {
      const byTitle = normalizeSearch(left.title).localeCompare(normalizeSearch(right.title));
      if (byTitle !== 0) return byTitle;
      return left.id.localeCompare(right.id);
    })
    .slice(0, 8)
    .map(({ id, title, posterUrl }) => ({ id, title, posterUrl }));

  const response = await guest.get(SUGGESTIONS_PATH).query({ q: token }).expect(200);

  expect(Object.keys(response.body)).toEqual(['data']);
  expect(response.body.data).toHaveLength(8);
  expect(response.body.data).toEqual(expected);
});

it('treats SQL LIKE wildcard and backslash characters literally', async () => {
  const literal = await createMovie({ title: `Phim ${token} 100%_\\` });
  await createMovie({ title: `Phim ${token} 100xx\\` });

  const response = await guest
    .get(SUGGESTIONS_PATH)
    .query({ q: `${token} 100%_\\` })
    .expect(200);

  expect(response.body).toEqual({
    data: [{ id: literal.id, title: literal.title, posterUrl: literal.posterUrl }],
  });
});

it('returns an empty data array with no pagination metadata when nothing matches', async () => {
  const response = await guest
    .get(SUGGESTIONS_PATH)
    .query({ q: `khongkhop${token}` })
    .expect(200);

  expect(Object.keys(response.body)).toEqual(['data']);
  expect(response.body).toEqual({ data: [] });
});

it.each([
  {},
  { q: '' },
  { q: '   ' },
  { q: 'a' },
  { q: ' đ ' },
  { q: 'a\u0301' },
  { q: 'ab\0cd' },
  { q: ['ab', 'cd'] },
  { q: 'ab', page: '1' },
  { q: 'ab', limit: '8' },
])('returns 422 VALIDATION_ERROR for invalid query %j', async (query) => {
  const response = await guest.get(SUGGESTIONS_PATH).query(query);
  expectError(response, 422, 'VALIDATION_ERROR');
});
