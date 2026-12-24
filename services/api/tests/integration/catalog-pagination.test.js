import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createMovieRepository } from '../../src/modules/catalog/movie.repository.js';
import { createShowtimeRepository } from '../../src/modules/catalog/showtime.repository.js';
import { createCatalogTestDb } from '../helpers/catalog-test-db.js';

let db;
let trx;
let queries;

beforeAll(() => {
  db = createCatalogTestDb();
});

beforeEach(async () => {
  trx = await db.transaction();
  queries = [];
  trx.on('query', (query) => queries.push(query.sql));
});

afterEach(async () => {
  await trx?.rollback();
});

afterAll(async () => {
  await db?.destroy();
});

async function listOnce(list, params) {
  queries.length = 0;
  const result = await list(params);
  // One statement means count and rows come from the same snapshot.
  expect(queries).toHaveLength(1);
  expect(queries[0].trim().toLowerCase().startsWith('select')).toBe(true);
  return result;
}

describe('movie list pagination', () => {
  let repo;
  let tag;
  let genreA;
  let genreB;
  let movies;

  beforeEach(async () => {
    repo = createMovieRepository(trx);
    tag = `pg${randomUUID().replaceAll('-', '')}`;
    [genreA, genreB] = await trx('genres')
      .insert([{ name: `A ${randomUUID()}` }, { name: `B ${randomUUID()}` }])
      .returning(['id', 'name']);
    const rows = [
      ['b', '2024-05-01', 'now_showing'],
      ['a', '2023-01-01', 'now_showing'],
      ['c', null, 'coming_soon'],
      ['d', '2024-05-01', 'ended'],
    ].map(([letter, releaseDate, status]) => ({
      title: `${letter} ${tag}`,
      title_search: `${letter} ${tag}`,
      duration_minutes: 100,
      age_rating: 'P',
      release_date: releaseDate,
      status,
    }));
    movies = await trx('movies').insert(rows).returning(['id', 'title']);
    await trx('movie_genres').insert([
      { movie_id: movies[0].id, genre_id: genreA.id },
      { movie_id: movies[0].id, genre_id: genreB.id },
      { movie_id: movies[1].id, genre_id: genreB.id },
    ]);
  });

  const list = (extra = {}) =>
    listOnce(repo.list.bind(repo), { page: 1, pageSize: 20, q: tag, ...extra });

  it('returns rows and total in one statement with the exact DTO keys', async () => {
    const { rows, total } = await list();
    expect(total).toBe(4);
    expect(rows).toHaveLength(4);
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual(
        [
          'id',
          'title',
          'originalTitle',
          'synopsis',
          'durationMinutes',
          'ageRating',
          'status',
          'posterUrl',
          'trailerUrl',
          'releaseDate',
          'genres',
        ].sort(),
      );
      expect(Array.isArray(row.genres)).toBe(true);
    }
    const first = rows.find((row) => row.title.startsWith('b '));
    expect(first.genres).toHaveLength(2);
    expect(first.releaseDate).toBe('2024-05-01');
    expect(rows.find((row) => row.title.startsWith('c ')).releaseDate).toBeNull();
    expect(rows.find((row) => row.title.startsWith('c ')).genres).toEqual([]);
  });

  it('sorts newest first with undated last and ties by id, in both directions', async () => {
    const desc = await list();
    const titles = desc.rows.map((row) => row.title[0]);
    expect(titles.slice(0, 3).sort()).toEqual(['a', 'b', 'd'].sort());
    expect(titles.slice(0, 2).sort()).toEqual(['b', 'd']);
    expect(titles[2]).toBe('a');
    expect(titles[3]).toBe('c');
    const tied = desc.rows.slice(0, 2).map((row) => row.id);
    expect(tied).toEqual([...tied].sort());

    const asc = await list({ sort: 'releaseDate:asc' });
    expect(asc.rows.map((row) => row.title[0]).filter((_, i) => i !== 1 && i !== 2)).toEqual([
      'a',
      'c',
    ]);
    const byTitle = await list({ sort: 'title:desc' });
    expect(byTitle.rows.map((row) => row.title[0])).toEqual(['d', 'c', 'b', 'a']);
  });

  it('filters by genre without trimming genres and keeps total on pages', async () => {
    const result = await list({ genreId: genreB.id, pageSize: 1, sort: 'title:asc' });
    expect(result.total).toBe(2);
    expect(result.rows).toHaveLength(1);
    expect(result.rows[0].title[0]).toBe('a');
    const withBoth = await list({ genreId: genreA.id });
    expect(withBoth.rows[0].genres).toHaveLength(2);
  });

  it('keeps a positive total beyond the last page and for huge pages', async () => {
    for (const page of [3, 1_000_000]) {
      const result = await list({ page, pageSize: 2 });
      expect(result).toEqual({ rows: [], total: 4 });
    }
  });

  it('returns total 0 and no phantom row when nothing matches', async () => {
    const result = await list({ q: `${tag}-none` });
    expect(result).toEqual({ rows: [], total: 0 });
    expect((await list({ status: 'ended', genreId: genreA.id })).total).toBe(0);
  });
});

describe('showtime list pagination', () => {
  let repo;
  let cinema;
  let otherCinema;
  let room;
  let otherRoom;
  let movie;
  const base = Date.parse('2099-03-01T03:00:00.000Z');

  async function insertShow(roomId, offsetHours, status = 'on_sale') {
    const startsAt = new Date(base + offsetHours * 3_600_000);
    const [row] = await trx('showtimes')
      .insert({
        movie_id: movie.id,
        room_id: roomId,
        starts_at: startsAt,
        ends_at: new Date(startsAt.getTime() + 2 * 3_600_000),
        blocked_until: new Date(startsAt.getTime() + 2.25 * 3_600_000),
        format: '2D',
        language_mode: 'subtitled',
        status,
      })
      .returning('id');
    return row.id;
  }

  beforeEach(async () => {
    repo = createShowtimeRepository(trx);
    [cinema, otherCinema] = await trx('cinemas')
      .insert([{ name: `Rạp ${randomUUID()}` }, { name: `Rạp ${randomUUID()}` }])
      .returning('id');
    [room, otherRoom] = await trx('rooms')
      .insert([
        { cinema_id: cinema.id, name: 'P1' },
        { cinema_id: otherCinema.id, name: 'P2' },
      ])
      .returning('id');
    [movie] = await trx('movies')
      .insert({
        title: `Phim ${randomUUID()}`,
        title_search: 'phim',
        duration_minutes: 120,
        age_rating: 'P',
        status: 'now_showing',
      })
      .returning('id');
  });

  const list = (extra = {}) =>
    listOnce(repo.list.bind(repo), {
      page: 1,
      pageSize: 20,
      scope: cinema.id,
      now: new Date('2099-01-01T00:00:00Z'),
      ...extra,
    });

  it('returns scoped rows and total in one statement with the exact keys', async () => {
    await insertShow(room.id, 0);
    await insertShow(room.id, 5);
    await insertShow(otherRoom.id, 1);
    const { rows, total } = await list();
    expect(total).toBe(2);
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(Object.keys(row).sort()).toEqual(
        [
          'id',
          'movieId',
          'roomId',
          'cinemaId',
          'startsAt',
          'endsAt',
          'format',
          'languageMode',
          'status',
        ].sort(),
      );
      expect(row.startsAt).toBeInstanceOf(Date);
      expect(row.cinemaId).toBe(cinema.id);
    }
  });

  it('sorts by start time in both directions with id tie-break', async () => {
    const early = await insertShow(room.id, 0);
    const late = await insertShow(room.id, 6);
    const asc = await list();
    expect(asc.rows.map((row) => row.id)).toEqual([early, late]);
    const desc = await list({ sort: 'startsAt:desc' });
    expect(desc.rows.map((row) => row.id)).toEqual([late, early]);
  });

  it('applies effective status before counting', async () => {
    await insertShow(room.id, 0);
    await insertShow(room.id, 5, 'cancelled');
    const cancelled = await list({ status: 'cancelled' });
    expect(cancelled.total).toBe(1);
    const started = await list({
      status: 'started',
      now: new Date(base + 3_600_000),
    });
    expect(started.total).toBe(1);
  });

  it('keeps a positive total beyond the last page and for huge pages', async () => {
    await insertShow(room.id, 0);
    await insertShow(room.id, 5);
    await insertShow(room.id, 10);
    for (const page of [3, 1_000_000]) {
      const result = await list({ page, pageSize: 2 });
      expect(result).toEqual({ rows: [], total: 3 });
    }
    const second = await list({ page: 2, pageSize: 2 });
    expect(second.rows).toHaveLength(1);
    expect(second.total).toBe(3);
  });

  it('returns total 0 and no phantom row when nothing matches', async () => {
    await insertShow(otherRoom.id, 0);
    expect(await list()).toEqual({ rows: [], total: 0 });
    expect(await list({ movieId: randomUUID() })).toEqual({ rows: [], total: 0 });
  });
});
