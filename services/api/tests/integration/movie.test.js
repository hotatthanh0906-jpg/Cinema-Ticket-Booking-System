import { randomUUID } from 'node:crypto';
import { createCatalogTestDb } from '../helpers/catalog-test-db.js';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { createMovieRepository } from '../../src/modules/catalog/movie.repository.js';
import { movieSchema } from '../../src/modules/catalog/schema.js';
import { catalogApp } from '../helpers/catalog-app.js';

const PATH = '/api/v1/movies';
let db;
let trx;
let guest;
let admin;
let first;
let second;
let third;
let input;

beforeAll(() => {
  db = createCatalogTestDb();
});

beforeEach(async () => {
  trx = await db.transaction();
  guest = request(catalogApp(trx));
  admin = request(catalogApp(trx, 'admin'));
  const genres = ['A', 'B', 'C'].map((prefix) => ({ name: `${prefix} ${randomUUID()}` }));
  [first, second, third] = await trx('genres').insert(genres).returning(['id', 'name']);
  input = {
    title: `Đêm Trắng ${randomUUID()}`,
    originalTitle: 'White Night',
    synopsis: 'Một đêm mùa đông.',
    durationMinutes: 105,
    releaseDate: '2028-02-29',
    ageRating: 'T13',
    status: 'now_showing',
    posterUrl: '/posters/night.jpg',
    trailerUrl: 'https://example.org/night',
    genreIds: [second.id, first.id],
  };
});

afterEach(async () => {
  await trx?.rollback();
});

afterAll(async () => {
  await db?.destroy();
});

async function createMovie(overrides = {}) {
  const result = await admin
    .post(PATH)
    .send({ ...input, ...overrides })
    .expect(201);
  expect(result.headers.location).toBe(`${PATH}/${result.body.data.id}`);
  return result.body.data;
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

it('returns the same public DTO and calendar date on create and detail', async () => {
  const movie = await createMovie({ genreIds: [second.id.toUpperCase(), first.id] });
  const expected = { ...input, id: movie.id, genres: [first, second] };
  delete expected.genreIds;
  expect(movie).toEqual(expected);
  expect(movieSchema.parse(movie)).toEqual(movie);
  await guest.get(`${PATH}/${movie.id}`).expect(200, { data: movie });
});

it('combines accent-insensitive search, status and genre without trimming the returned genres', async () => {
  const movie = await createMovie();
  await createMovie({ status: 'ended' });
  await createMovie({ genreIds: [second.id] });
  await createMovie({ title: 'Khác' });
  const q = input.title.replace('Đêm Trắng', '  DEM    TRẮNG');
  const result = await guest
    .get(PATH)
    .query({ q, genreId: first.id, status: 'now_showing' })
    .expect(200);
  expect(result.body).toEqual({
    data: [movie],
    meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
  });
});

it('treats LIKE wildcard and escape characters in a title literally', async () => {
  const title = `${input.title} 100%_\\`;
  const movie = await createMovie({ title });
  await createMovie({ title: `${input.title} 100xx\\` });
  const result = await guest.get(PATH).query({ q: title }).expect(200);
  expect(result.body.data).toEqual([movie]);
});

it('includes all statuses, orders newest first and puts undated movies last', async () => {
  const older = await createMovie({ status: 'ended', releaseDate: '2022-01-01' });
  const undated = await createMovie({ status: 'coming_soon', releaseDate: null });
  const newer = await createMovie();
  const query = { q: input.title };
  const list = await guest.get(PATH).query(query).expect(200);
  expect(list.body.data).toEqual([newer, older, undated]);
  const asc = await guest
    .get(PATH)
    .query({ ...query, sort: 'releaseDate:asc' })
    .expect(200);
  expect(asc.body.data).toEqual([older, newer, undated]);
});

it('breaks duplicate title ties by ID and retains the total beyond the last page', async () => {
  const a = await createMovie();
  const b = await createMovie();
  const c = await createMovie({ title: `A ${input.title}` });
  const query = { q: input.title, sort: 'title:asc', pageSize: 1 };
  const ids = [c.id, ...[a.id, b.id].sort()];
  for (const page of [1, 2, 3, 4]) {
    const result = await guest
      .get(PATH)
      .query({ ...query, page })
      .expect(200);
    expect(result.body.meta).toEqual({ page, pageSize: 1, total: 3, totalPages: 3 });
    expect(result.body.data.map((movie) => movie.id)).toEqual(ids.slice(page - 1, page));
  }
});

it('rejects unknown sort fields', async () => {
  expectError(await guest.get(PATH).query({ sort: 'title_search:asc' }), 422, 'VALIDATION_ERROR');
});

it('rejects empty-after-normalization or NUL q while allowing single-character search', async () => {
  const movie = await createMovie({ title: 'Đất', genreIds: [third.id] });
  await createMovie({ title: 'Khác', genreIds: [third.id] });
  for (const invalidQ of ['\u0301', ' \u0301 \u0300 ', '\0', 'a\0']) {
    const response = await guest.get(PATH).query({ q: invalidQ });
    expectError(response, 422, 'VALIDATION_ERROR');
    expect(response.body.error.details).toMatchObject([{ field: 'q' }]);
  }
  const single = await guest.get(PATH).query({ q: ' Đ ', genreId: third.id }).expect(200);
  expect(single.body.data).toEqual([movie]);
});

it('renames, reindexes and clears explicit nulls while retaining omitted data and links', async () => {
  const movie = await createMovie();
  const patch = {
    title: `Đổi Tên ${randomUUID()}`,
    posterUrl: null,
    releaseDate: null,
    trailerUrl: null,
  };
  await admin
    .patch(`${PATH}/${movie.id}`)
    .send(patch)
    .expect(200, { data: { ...movie, ...patch } });
  const old = await guest.get(PATH).query({ q: movie.title }).expect(200);
  expect(old.body.data).toEqual([]);
  const renamed = await guest
    .get(PATH)
    .query({ q: patch.title.replace('Đổi Tên', 'doi ten') })
    .expect(200);
  expect(renamed.body.data).toEqual([{ ...movie, ...patch }]);
});

it('replaces just the links, retaining overlapping genres and other movies', async () => {
  const movie = await createMovie();
  const other = await createMovie();
  const path = `${PATH}/${movie.id}`;
  for (const genreIds of [
    [third.id, second.id],
    [second.id, third.id],
  ]) {
    await admin
      .patch(path)
      .send({ genreIds })
      .expect(200, { data: { ...movie, genres: [second, third] } });
  }
  await guest.get(`${PATH}/${other.id}`).expect(200, { data: other });
});

it('rejects missing genres before creating or changing any movie data', async () => {
  const genreIds = [first.id, randomUUID()];
  const result = await admin.post(PATH).send({ ...input, genreIds });
  expectError(result, 422, 'VALIDATION_ERROR');
  expect(result.body.error.details).toMatchObject([{ field: 'genreIds.1' }]);
  expect(await trx('movies').where({ title: input.title })).toHaveLength(0);
  const movie = await createMovie();
  const path = `${PATH}/${movie.id}`;
  expectError(await admin.patch(path).send({ title: 'Khác', genreIds }), 422, 'VALIDATION_ERROR');
  await guest.get(path).expect(200, { data: movie });
});

it('rolls back a new movie when adding its genre links fails', async () => {
  const repository = createMovieRepository(trx);
  await expect(
    repository.transaction(async (tx) => {
      const id = await tx.create({
        title: input.title,
        titleSearch: 'dem trang',
        durationMinutes: 105,
        ageRating: 'T13',
        status: 'now_showing',
      });
      await tx.setGenres(id, [first.id, randomUUID()]);
    }),
  ).rejects.toMatchObject({ code: '23503' });
  expect(await trx('movies').where({ title: input.title })).toHaveLength(0);
  expect(await trx('movie_genres').where({ genreId: first.id })).toHaveLength(0);
});

it('normalizes title and genre IDs on PATCH before replacing links', async () => {
  const movie = await createMovie();
  const response = await admin
    .patch(`${PATH}/${movie.id}`)
    .send({
      title: '  Đổi tên  ',
      genreIds: [third.id.toUpperCase()],
    })
    .expect(200);
  expect(response.body.data).toEqual({ ...movie, title: 'Đổi tên', genres: [third] });
  const stored = await trx('movies').where({ id: movie.id }).first('title_search');
  expect(stored.titleSearch).toBe('doi ten');
});

it('rolls back a title update and removed links when the replacement insert fails', async () => {
  const movie = await createMovie();
  const repository = createMovieRepository(trx);
  await expect(
    repository.transaction(async (tx) => {
      await tx.update(movie.id, { title: 'Khác', titleSearch: 'khac' });
      // Bypass service validation to exercise a real FK failure after the old links are removed.
      await tx.setGenres(movie.id, [randomUUID()]);
    }),
  ).rejects.toMatchObject({ code: '23503' });
  await guest.get(`${PATH}/${movie.id}`).expect(200, { data: movie });
});

it('deletes only the movie and its own links', async () => {
  const movie = await createMovie();
  const other = await createMovie();
  await admin.delete(`${PATH}/${movie.id}`).expect(204, '');
  expect(await trx('movie_genres').where('movie_id', movie.id)).toHaveLength(0);
  expectError(await guest.get(`${PATH}/${movie.id}`), 404, 'NOT_FOUND');
  await guest.get(`${PATH}/${other.id}`).expect(200, { data: other });
});

it.each(['draft', 'on_sale', 'started', 'cancelled', 'completed'])(
  'protects runtime and deletion for a %s showtime',
  async (status) => {
    const movie = await createMovie();
    const [cinema] = await trx('cinemas').insert({ name: randomUUID() }).returning('id');
    const [room] = await trx('rooms')
      .insert({ name: 'Phòng 1', cinema_id: cinema.id })
      .returning('id');
    await trx('showtimes').insert({
      movie_id: movie.id,
      room_id: room.id,
      status,
      format: '2D',
      language_mode: 'subtitled',
      starts_at: '2028-03-01T10:00:00Z',
      ends_at: '2028-03-01T11:45:00Z',
      blocked_until: '2028-03-01T12:00:00Z',
    });
    const path = `${PATH}/${movie.id}`;
    expectError(
      await admin.patch(path).send({ durationMinutes: 95, genreIds: [third.id] }),
      409,
      'INVALID_STATE',
    );
    await guest.get(path).expect(200, { data: movie });
    await admin.patch(path).send({ durationMinutes: 105, title: 'Tên mới' }).expect(200);
    expectError(await admin.delete(path), 409, 'INVALID_STATE');
  },
);

it.each(['get', 'patch', 'delete'])(
  'distinguishes invalid and missing movie IDs on %s',
  async (method) => {
    for (const [id, status, code] of [
      ['invalid', 422, 'VALIDATION_ERROR'],
      [randomUUID(), 404, 'NOT_FOUND'],
    ]) {
      const client = method === 'get' ? guest : admin;
      const call = client[method](`${PATH}/${id}`);
      if (method === 'patch') call.send({ title: 'Tên mới' });
      expectError(await call, status, code);
    }
  },
);

it.each(['post', 'patch', 'delete'])(
  'restricts %s to admins before body validation',
  async (method) => {
    const path = method === 'post' ? PATH : `${PATH}/${randomUUID()}`;
    expectError(await guest[method](path), 401, 'UNAUTHENTICATED');
    for (const role of ['manager', 'staff', 'customer']) {
      const client = request(catalogApp(trx, role));
      expectError(await client[method](path), 403, 'FORBIDDEN');
    }
  },
);
