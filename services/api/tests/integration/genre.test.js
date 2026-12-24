import { randomUUID } from 'node:crypto';
import { createCatalogTestDb } from '../helpers/catalog-test-db.js';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { catalogApp } from '../helpers/catalog-app.js';

const PATH = '/api/v1/genres';
let db;
let trx;
let guest;
let admin;

beforeAll(() => {
  db = createCatalogTestDb();
});

beforeEach(async () => {
  trx = await db.transaction();
  guest = request(catalogApp(trx));
  admin = request(catalogApp(trx, 'admin'));
});

afterEach(async () => {
  await trx?.rollback();
});

afterAll(async () => {
  await db?.destroy();
});

async function insertGenre() {
  const [genre] = await trx('genres')
    .insert({ name: `Thể loại ${randomUUID()}` })
    .returning(['id', 'name']);
  return genre;
}

async function linkMovie(genreId) {
  const [movie] = await trx('movies')
    .insert({
      title: 'Phim mẫu',
      title_search: 'phim mau',
      duration_minutes: 120,
      age_rating: 'P',
      status: 'now_showing',
    })
    .returning('id');
  await trx('movie_genres').insert({ movie_id: movie.id, genre_id: genreId });
  return movie.id;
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

it('lists only ID and name in alphabetical order with stable page totals', async () => {
  // Isolate pagination from shared test fixtures. The outer rollback removes the temporary table.
  await trx.raw('CREATE TEMP TABLE genres (LIKE genres INCLUDING ALL)');
  await guest
    .get(PATH)
    .expect(200, { data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } });
  const rows = await trx('genres')
    .insert([{ name: 'C' }, { name: 'A' }, { name: 'B' }])
    .returning(['id', 'name']);
  const first = await guest.get(PATH).query({ pageSize: 2 }).expect(200);
  expect(first.body.data).toEqual([rows[1], rows[2]]);
  const second = await guest.get(PATH).query({ page: 2, pageSize: 2 }).expect(200);
  expect(second.body).toEqual({
    data: [rows[0]],
    meta: { page: 2, pageSize: 2, total: 3, totalPages: 2 },
  });
  const beyond = await guest.get(PATH).query({ page: 3, pageSize: 2 }).expect(200);
  expect(beyond.body.data).toEqual([]);
  expect(beyond.body.meta.total).toBe(3);
});

it('rejects invalid pagination on the public endpoint', async () => {
  expectError(await guest.get(PATH).query({ pageSize: 101 }), 422, 'VALIDATION_ERROR');
});

it('creates a genre with a trimmed name and returns its resource URI', async () => {
  const name = `Khoa học viễn tưởng ${randomUUID()}`;
  const result = await admin
    .post(PATH)
    .send({ name: `  ${name}  ` })
    .expect(201);
  expect(result.body).toEqual({ data: { id: expect.any(String), name } });
  expect(result.headers.location).toBe(`${PATH}/${result.body.data.id}`);
  expect(await trx('genres').where({ name }).first('id', 'name')).toEqual(result.body.data);
});

it('renames a genre without losing its movie links', async () => {
  const genre = await insertGenre();
  const movieId = await linkMovie(genre.id);
  const name = `Tên mới ${randomUUID()}`;
  await admin
    .patch(`${PATH}/${genre.id}`)
    .send({ name })
    .expect(200, { data: { id: genre.id, name } });
  const row = await trx('movie_genres as mg')
    .join('genres as g', 'g.id', 'mg.genre_id')
    .where('mg.movie_id', movieId)
    .first('g.id', 'g.name');
  expect(row).toEqual({ id: genre.id, name });
});

it('deletes an unused genre and returns 204 without a response body', async () => {
  const { id } = await insertGenre();
  await admin.delete(`${PATH}/${id}`).expect(204, '');
  expect(await trx('genres').where({ id })).toHaveLength(0);
});

it('blocks deleting a genre linked to a movie', async () => {
  const { id } = await insertGenre();
  await linkMovie(id);
  const result = await admin.delete(`${PATH}/${id}`);
  expectError(result, 409, 'INVALID_STATE');
  expect(result.body.error.message).toBe('Không thể xóa thể loại đang được phim sử dụng.');
});

it.each(['post', 'patch'])('rejects a duplicate name after trimming on %s', async (method) => {
  const existing = await insertGenre();
  const path = method === 'post' ? PATH : `${PATH}/${(await insertGenre()).id}`;
  const result = await admin[method](path).send({ name: ` ${existing.name} ` });
  expectError(result, 409, 'INVALID_STATE');
  expect(result.body.error.message).toBe('Tên thể loại đã tồn tại.');
});

it.each(['patch', 'delete'])(
  'distinguishes invalid and missing genre IDs on %s',
  async (method) => {
    for (const [id, status, code] of [
      ['invalid', 422, 'VALIDATION_ERROR'],
      [randomUUID(), 404, 'NOT_FOUND'],
    ]) {
      const call = admin[method](`${PATH}/${id}`);
      if (method === 'patch') call.send({ name: 'Tên mới' });
      expectError(await call, status, code);
    }
  },
);

it('rejects blank names and prevents clients from overwriting IDs', async () => {
  const genre = await insertGenre();
  expectError(await admin.post(PATH).send({ name: ' ' }), 422, 'VALIDATION_ERROR');
  const invalid = await admin
    .patch(`${PATH}/${genre.id}`)
    .send({ name: 'Tên mới', id: randomUUID() });
  expectError(invalid, 422, 'VALIDATION_ERROR');
  expect(await trx('genres').where({ id: genre.id }).first('id', 'name')).toEqual(genre);
});

it.each(['post', 'patch', 'delete'])('requires an admin for %s', async (method) => {
  const path = method === 'post' ? PATH : `${PATH}/${randomUUID()}`;
  expectError(await guest[method](path), 401, 'UNAUTHENTICATED');
  for (const role of ['manager', 'staff', 'customer']) {
    const client = request(catalogApp(trx, role));
    expectError(await client[method](path), 403, 'FORBIDDEN');
  }
});
