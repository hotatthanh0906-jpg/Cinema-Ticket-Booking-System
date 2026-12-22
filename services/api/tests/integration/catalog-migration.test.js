import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createCatalogTestDb } from '../helpers/catalog-test-db.js';
import { down, up } from '../../migrations/003_catalog.js';

let db;
let trx;

beforeAll(() => {
  db = createCatalogTestDb();
});

beforeEach(async () => {
  trx = await db.transaction();
});

afterEach(async () => {
  await trx?.rollback();
});

afterAll(async () => {
  await db?.destroy();
});

async function createIsolatedCatalog() {
  // Keep the migrated cinemas and users visible for the two external foreign keys.
  const schema = `catalog_test_${randomUUID().replaceAll('-', '')}`;
  await trx.schema.createSchema(schema);
  await trx.raw(
    "SELECT set_config('search_path', quote_ident(?) || ', ' || current_setting('search_path'), true)",
    [schema],
  );
  await up(trx);
  return schema;
}

it('creates all catalog tables and search indexes in the selected schema', async () => {
  const schema = await createIsolatedCatalog();

  const tables = await trx('pg_tables').where({ schemaname: schema }).pluck('tablename');
  expect(tables.sort()).toEqual([
    'combos',
    'genres',
    'movie_genres',
    'movies',
    'price_rules',
    'rooms',
    'seats',
    'showtimes',
  ]);
  const indexes = await trx('pg_indexes').where({ schemaname: schema }).pluck('indexname');
  expect(indexes).toEqual(
    expect.arrayContaining([
      'movies_title_search_idx',
      'movies_status_release_idx',
      'showtimes_no_room_overlap',
      'price_rules_unique_scope',
    ]),
  );
});

it('requires both timestamps with defaults on every catalog table', async () => {
  const schema = await createIsolatedCatalog();
  const timestamps = await trx('information_schema.columns')
    .where({ tableSchema: schema })
    .whereIn('column_name', ['created_at', 'updated_at'])
    .select('table_name', 'column_name', 'is_nullable', 'column_default');
  expect(timestamps).toHaveLength(16);
  for (const column of timestamps) {
    expect(column.isNullable).toBe('NO');
    expect(column.columnDefault).toBeTruthy();
  }
});

it('rolls back the eight tables in dependency order and tolerates a repeat rollback', async () => {
  const schema = await createIsolatedCatalog();
  // Never fall through to the migrated schema on the second rollback.
  await trx.raw('SET LOCAL search_path TO ??', [schema]);
  await down(trx);
  expect(await trx('pg_tables').where({ schemaname: schema })).toHaveLength(0);
  await down(trx);
});

async function insert(table, values) {
  const [row] = await trx(table).insert(values).returning('*');
  return row;
}

function cinema() {
  return insert('cinemas', { name: `Rạp ${randomUUID()}` });
}

async function room() {
  const { id } = await cinema();
  return insert('rooms', { cinemaId: id, name: 'Phòng 1' });
}

function movie(fields = {}) {
  return insert('movies', {
    title: 'Phim thử',
    titleSearch: 'phim thu',
    durationMinutes: 90,
    ageRating: 'P',
    status: 'now_showing',
    ...fields,
  });
}

describe('rooms and seats', () => {
  it('allows a room name in different cinemas but only once in each', async () => {
    const first = await room();
    const second = await room();
    expect(first.status).toBe('active');
    expect(second.cinemaId).not.toBe(first.cinemaId);
    await expect(
      insert('rooms', { cinemaId: first.cinemaId, name: first.name }),
    ).rejects.toMatchObject({ code: '23505' });
  });

  it('rejects a room for an unknown cinema', async () => {
    await expect(
      insert('rooms', { cinemaId: randomUUID(), name: 'Phòng 1' }),
    ).rejects.toMatchObject({ code: '23503' });
  });

  it('enforces unique seat positions in each room', async () => {
    const { id } = await room();
    const seat = { roomId: id, rowLabel: 'A', seatNumber: 1, type: 'standard' };
    expect((await insert('seats', seat)).colSpan).toBe(1);
    await insert('seats', { ...seat, rowLabel: 'B' });
    await expect(insert('seats', { ...seat, type: 'vip' })).rejects.toMatchObject({
      code: '23505',
    });
  });

  it.each([{ type: 'invalid' }, { colSpan: 3 }])(
    'rejects invalid seat fields %o',
    async (fields) => {
      const { id } = await room();
      await expect(
        insert('seats', {
          roomId: id,
          rowLabel: 'A',
          seatNumber: 1,
          type: 'standard',
          ...fields,
        }),
      ).rejects.toMatchObject({ code: '23514' });
    },
  );

  it('removes seats when an unused room is deleted', async () => {
    const { id } = await room();
    await insert('seats', { roomId: id, rowLabel: 'H', seatNumber: 1, type: 'couple', colSpan: 2 });
    await trx('rooms').where({ id }).del();
    expect(await trx('seats').where({ roomId: id })).toHaveLength(0);
  });

  it.each([
    ['cinema_id', { cinemaId: null }],
    ['status', { status: null }],
  ])('rejects null room %s', async (column, fields) => {
    await expect(
      insert('rooms', { cinemaId: (await cinema()).id, name: 'Phòng 1', ...fields }),
    ).rejects.toMatchObject({ code: '23502', column });
  });

  it.each([
    ['room_id', { roomId: null }],
    ['type', { type: null }],
    ['col_span', { colSpan: null }],
  ])('rejects null seat %s', async (column, fields) => {
    await expect(
      insert('seats', {
        roomId: (await room()).id,
        rowLabel: 'A',
        seatNumber: 1,
        type: 'standard',
        ...fields,
      }),
    ).rejects.toMatchObject({ code: '23502', column });
  });
});

describe('movies and genres', () => {
  it.each([
    { durationMinutes: 0 },
    { durationMinutes: -1 },
    { ageRating: 'R' },
    { status: 'draft' },
  ])('rejects invalid movie fields %o', async (fields) => {
    await expect(movie(fields)).rejects.toMatchObject({ code: '23514' });
  });

  it('rejects duplicate genre names', async () => {
    const name = `Thể loại ${randomUUID()}`;
    await insert('genres', { name });
    await expect(insert('genres', { name })).rejects.toMatchObject({ code: '23505' });
  });

  it.each([
    ['duration_minutes', { durationMinutes: null }],
    ['age_rating', { ageRating: null }],
    ['status', { status: null }],
  ])('rejects null movie %s', async (column, fields) => {
    await expect(movie(fields)).rejects.toMatchObject({ code: '23502', column });
  });

  it('rejects null genre name', async () => {
    await expect(insert('genres', { name: null })).rejects.toMatchObject({
      code: '23502',
      column: 'name',
    });
  });

  it('prevents duplicate links and only removes the link when a movie is deleted', async () => {
    const film = await movie();
    const genre = await insert('genres', { name: `Thể loại ${randomUUID()}` });
    const link = { movieId: film.id, genreId: genre.id };
    await insert('movie_genres', link);
    // A savepoint keeps the outer transaction usable after the expected constraint violation.
    await expect(trx.transaction((tx) => tx('movie_genres').insert(link))).rejects.toMatchObject({
      code: '23505',
    });
    await trx('movies').where({ id: film.id }).del();
    expect(await trx('movie_genres').where(link)).toHaveLength(0);
    expect(await trx('genres').where({ id: genre.id })).toHaveLength(1);
  });
});

describe('showtimes', () => {
  let show;

  beforeEach(async () => {
    show = {
      movieId: (await movie()).id,
      roomId: (await room()).id,
      startsAt: '2026-12-20T10:00:00+07:00',
      endsAt: '2026-12-20T11:30:00+07:00',
      blockedUntil: '2026-12-20T11:45:00+07:00',
      format: '2D',
      languageMode: 'subtitled',
    };
  });

  it.each(['11:00:00', '11:30:00', '11:44:59'])('blocks the same room at %s', async (time) => {
    await insert('showtimes', show);
    await expect(
      insert('showtimes', {
        ...show,
        startsAt: `2026-12-20T${time}+07:00`,
        endsAt: '2026-12-20T13:15:00+07:00',
        blockedUntil: '2026-12-20T13:30:00+07:00',
      }),
    ).rejects.toMatchObject({ code: '23P01' });
  });

  it('accepts the next show exactly at the end of cleanup', async () => {
    const first = await insert('showtimes', show);
    expect(first).toMatchObject({ status: 'draft', createdBy: null });
    const next = await insert('showtimes', {
      ...show,
      startsAt: show.blockedUntil,
      endsAt: '2026-12-20T13:15:00+07:00',
      blockedUntil: '2026-12-20T13:30:00+07:00',
    });
    expect(next.startsAt).toEqual(first.blockedUntil);
  });

  it('allows simultaneous shows in different rooms', async () => {
    await insert('showtimes', show);
    const other = await insert('showtimes', { ...show, roomId: (await room()).id });
    expect(other.roomId).not.toBe(show.roomId);
  });

  it('releases the time slot when a show is cancelled', async () => {
    const first = await insert('showtimes', show);
    await trx('showtimes').where({ id: first.id }).update({ status: 'cancelled' });
    expect((await insert('showtimes', show)).id).not.toBe(first.id);
  });

  it('rejects an unknown creator', async () => {
    await expect(insert('showtimes', { ...show, createdBy: randomUUID() })).rejects.toMatchObject({
      code: '23503',
    });
  });

  it.each([{ status: 'published' }, { format: '4D' }, { languageMode: 'invalid' }])(
    'rejects invalid showtime fields %o',
    async (fields) => {
      await expect(insert('showtimes', { ...show, ...fields })).rejects.toMatchObject({
        code: '23514',
      });
    },
  );

  it.each([
    ['movie_id', { movieId: null }],
    ['room_id', { roomId: null }],
    ['format', { format: null }],
    ['language_mode', { languageMode: null }],
    ['status', { status: null }],
  ])('rejects null showtime %s', async (column, fields) => {
    await expect(insert('showtimes', { ...show, ...fields })).rejects.toMatchObject({
      code: '23502',
      column,
    });
  });
});

describe('price rules and combos', () => {
  const rule = {
    cinemaId: null,
    format: '2D',
    seatType: 'standard',
    dayType: 'weekday',
    price: 80000,
  };

  it('permits a cinema override but rejects a second default price', async () => {
    // A migrated test database may already contain the default from the catalog seed.
    const existing = await trx('price_rules')
      .where({
        cinemaId: null,
        format: rule.format,
        seatType: rule.seatType,
        dayType: rule.dayType,
      })
      .first('id');
    if (!existing) await insert('price_rules', rule);
    await insert('price_rules', { ...rule, cinemaId: (await cinema()).id, price: 75000 });
    await expect(insert('price_rules', { ...rule, price: 90000 })).rejects.toMatchObject({
      code: '23505',
    });
  });

  it('rejects a second price for the same cinema, format, seat type and day type', async () => {
    const local = { ...rule, cinemaId: (await cinema()).id };
    await insert('price_rules', local);
    await insert('price_rules', { ...local, dayType: 'weekend' });
    await expect(insert('price_rules', local)).rejects.toMatchObject({ code: '23505' });
  });

  it.each([{ price: 0 }, { price: -1 }, { dayType: 'holiday' }])(
    'rejects invalid price fields %o',
    async (fields) => {
      await expect(
        insert('price_rules', { ...rule, cinemaId: (await cinema()).id, ...fields }),
      ).rejects.toMatchObject({ code: '23514' });
    },
  );

  it('allows a free active combo but rejects negative prices', async () => {
    const combo = await insert('combos', { name: 'Nước tặng', price: 0 });
    expect(combo.isActive).toBe(true);
    await expect(insert('combos', { name: 'Bắp', price: -1 })).rejects.toMatchObject({
      code: '23514',
    });
  });

  it.each([
    ['format', { format: null }],
    ['seat_type', { seatType: null }],
    ['day_type', { dayType: null }],
    ['price', { price: null }],
  ])('rejects null price rule %s', async (column, fields) => {
    await expect(
      insert('price_rules', { ...rule, cinemaId: (await cinema()).id, ...fields }),
    ).rejects.toMatchObject({ code: '23502', column });
  });

  it.each([
    ['price', { price: null }],
    ['is_active', { isActive: null }],
  ])('rejects null combo %s', async (column, fields) => {
    await expect(insert('combos', { name: 'Bắp', price: 50000, ...fields })).rejects.toMatchObject({
      code: '23502',
      column,
    });
  });
});
