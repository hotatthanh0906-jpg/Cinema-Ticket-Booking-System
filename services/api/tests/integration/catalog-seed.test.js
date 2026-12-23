import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createCatalogTestDb } from '../helpers/catalog-test-db.js';
import { seed } from '../../seeds/01_catalog.js';
import { normalizeSearch } from '../../src/modules/catalog/normalize-search.js';

const TABLES = [
  'cinemas',
  'rooms',
  'seats',
  'genres',
  'movies',
  'movie_genres',
  'price_rules',
  'showtimes',
  'combos',
];
let db;
let trx;

beforeAll(() => {
  db = createCatalogTestDb();
});

beforeEach(async () => {
  trx = await db.transaction();
  // Shadow existing test data with empty copies of the migrated tables and indexes.
  // All tables and rows created here disappear when the outer transaction rolls back.
  for (const table of TABLES) {
    await trx.raw('CREATE TEMP TABLE ?? (LIKE ?? INCLUDING ALL)', [table, table]);
  }
});

afterEach(async () => {
  await trx?.rollback();
});

afterAll(async () => {
  await db?.destroy();
});

it('creates the three active rooms at each demo cinema', async () => {
  await seed(trx);
  const cinemas = await trx('cinemas');
  expect(cinemas).toHaveLength(2);
  expect(Object.fromEntries(cinemas.map(({ name, city }) => [name, city]))).toEqual({
    'Cinema Quận 1': 'TP.HCM',
    'Cinema Cầu Giấy': 'Hà Nội',
  });
  const rooms = await trx('rooms');
  expect(rooms).toHaveLength(6);
  for (const cinema of cinemas) {
    const names = rooms
      .filter((room) => room.cinemaId === cinema.id && room.status === 'active')
      .map((room) => room.name);
    expect(names.sort()).toEqual(['Phòng 1', 'Phòng 2', 'Phòng 3 (IMAX)']);
  }
});

it('numbers seats by their starting column and fills every demo row without overlaps or gaps', async () => {
  await seed(trx);
  const seats = await trx('seats').orderBy(['row_label', 'seat_number']);
  expect(seats).toHaveLength(528);
  for (const room of await trx('rooms')) {
    const imax = room.name === 'Phòng 3 (IMAX)';
    const chart = seats.filter((seat) => seat.roomId === room.id);
    expect(chart).toHaveLength(imax ? 114 : 75);
    for (const row of imax ? 'ABCDEFGHIJ' : 'ABCDEFGH') {
      const couple = row === (imax ? 'J' : 'H');
      const type = couple ? 'couple' : row <= (imax ? 'F' : 'E') ? 'standard' : 'vip';
      const width = imax ? 12 : 10;
      const columns = Array.from({ length: width }, (_, i) => i + 1);
      const starts = couple ? (imax ? [1, 3, 5, 7, 9, 11] : [1, 3, 5, 7, 9]) : columns;
      const rowSeats = chart.filter((seat) => seat.rowLabel === row);
      expect(rowSeats.map((seat) => seat.seatNumber)).toEqual(starts);
      expect(
        rowSeats.every((seat) => seat.type === type && seat.colSpan === (couple ? 2 : 1)),
      ).toBe(true);
      const occupied = rowSeats.flatMap(({ seatNumber, colSpan }) =>
        Array.from({ length: colSpan }, (_, offset) => seatNumber + offset),
      );
      expect(occupied).toEqual(columns);
    }
  }
});

it('does not renumber or replace existing couple seats from the previous seed', async () => {
  const [cinema] = await trx('cinemas').insert({ name: 'Cinema Quận 1' }).returning('id');
  const [room] = await trx('rooms')
    .insert({ cinemaId: cinema.id, name: 'Phòng 1' })
    .returning('id');
  const legacy = [1, 2, 3, 4, 5].map((seatNumber) => ({
    roomId: room.id,
    rowLabel: 'H',
    seatNumber,
    type: 'couple',
    colSpan: 2,
  }));
  await trx('seats').insert(legacy);
  const chart = () => trx('seats').where({ roomId: room.id }).orderBy('seat_number');
  const before = await chart();
  await seed(trx);
  await seed(trx);
  expect(await chart()).toEqual(before);
});

it('fills an empty demo room without touching other rooms or cinemas', async () => {
  const [demo, other] = await trx('cinemas')
    .insert([{ name: 'Cinema Quận 1' }, { name: 'Rạp riêng' }])
    .returning('id');
  const [empty, extra, unrelated] = await trx('rooms')
    .insert([
      { cinemaId: demo.id, name: 'Phòng 2' },
      { cinemaId: demo.id, name: 'Phòng 4' },
      { cinemaId: other.id, name: 'Phòng 2' },
    ])
    .returning('id');
  await seed(trx);
  expect(await trx('seats').where({ roomId: empty.id })).toHaveLength(75);
  expect(await trx('seats').whereIn('room_id', [extra.id, unrelated.id])).toHaveLength(0);
  expect(await trx('showtimes').whereIn('room_id', [extra.id, unrelated.id])).toHaveLength(0);
});

it('preserves existing cinema details, inactive rooms and custom seat layouts', async () => {
  const [cinema] = await trx('cinemas')
    .insert({
      name: 'Cinema Cầu Giấy',
      address: 'Địa chỉ cũ',
    })
    .returning('id');
  const [room] = await trx('rooms')
    .insert({
      cinemaId: cinema.id,
      name: 'Phòng 1',
      status: 'inactive',
    })
    .returning('id');
  const [seat] = await trx('seats')
    .insert({
      roomId: room.id,
      rowLabel: 'A',
      seatNumber: 1,
      type: 'vip',
    })
    .returning('*');
  await seed(trx);
  expect(await trx('cinemas').where(cinema).first()).toMatchObject({
    address: 'Địa chỉ cũ',
    city: 'Hà Nội',
  });
  expect((await trx('rooms').where(room).first()).status).toBe('inactive');
  expect(await trx('showtimes').where({ roomId: room.id })).toHaveLength(0);
  expect(await trx('seats').where({ roomId: room.id })).toEqual([seat]);
  expect(await trx('seats')).toHaveLength(454);
});

it('loads 12 movies with searchable titles and the expected release states', async () => {
  await seed(trx);
  const movies = await trx('movies');
  expect(movies).toHaveLength(12);
  expect(movies.filter((movie) => movie.status === 'now_showing')).toHaveLength(6);
  expect(movies.filter((movie) => movie.status === 'coming_soon')).toHaveLength(4);
  expect(movies.filter((movie) => movie.status === 'ended')).toHaveLength(2);
  for (const movie of movies) {
    expect(movie.titleSearch).toBe(normalizeSearch(movie.title));
    expect(movie.posterUrl).toMatch(/^https:\/\//);
  }
  expect(movies).toContainEqual(
    expect.objectContaining({
      title: 'Đại Náo Phố Ăn Vặt',
      titleSearch: 'dai nao pho an vat',
      durationMinutes: 105,
      ageRating: 'T13',
    }),
  );
});

it('links each movie to one or two of the eight genres', async () => {
  await seed(trx);
  expect(await trx('genres')).toHaveLength(8);
  const counts = await trx('movie_genres as mg')
    .join('genres as g', 'g.id', 'mg.genre_id')
    .join('movies as m', 'm.id', 'mg.movie_id')
    .groupBy('m.id')
    .countDistinct({ total: 'g.id' });
  expect(counts).toHaveLength(12);
  for (const { total } of counts) expect([1, 2]).toContain(Number(total));
});

it('creates the four active combos at the specified VND prices', async () => {
  await seed(trx);
  const combos = await trx('combos')
    .where({ isActive: true })
    .orderBy('price')
    .select('name', 'price');
  expect(combos).toEqual([
    { name: 'Nước ngọt', price: 35000 },
    { name: 'Bắp lớn', price: 55000 },
    { name: 'Combo 1 người', price: 79000 },
    { name: 'Combo 2 người', price: 129000 },
  ]);
});

it('loads 18 default prices shared by all cinemas', async () => {
  await seed(trx);
  const prices = await trx('price_rules').whereNull('cinema_id');
  expect(prices).toHaveLength(18);
  const matrix = {};
  for (const row of prices) {
    matrix[`${row.format}-${row.dayType}`] ??= {};
    matrix[`${row.format}-${row.dayType}`][row.seatType] = row.price;
  }
  expect(matrix).toEqual({
    '2D-weekday': { standard: 80000, vip: 100000, couple: 190000 },
    '2D-weekend': { standard: 95000, vip: 115000, couple: 220000 },
    '3D-weekday': { standard: 100000, vip: 120000, couple: 230000 },
    '3D-weekend': { standard: 115000, vip: 135000, couple: 260000 },
    'IMAX-weekday': { standard: 120000, vip: 140000, couple: 270000 },
    'IMAX-weekend': { standard: 135000, vip: 155000, couple: 300000 },
  });
});

it('applies the Cầu Giấy override on the first run', async () => {
  await seed(trx);
  const cinema = await trx('cinemas').where({ name: 'Cinema Cầu Giấy' }).first('id');
  expect(await trx('price_rules')).toHaveLength(19);
  expect(await trx('price_rules').whereNotNull('cinema_id')).toEqual([
    expect.objectContaining({
      cinemaId: cinema.id,
      format: '2D',
      seatType: 'standard',
      dayType: 'weekday',
      price: 75000,
    }),
  ]);
});

describe('demo showtimes', () => {
  beforeEach(() => {
    // January 1 in Vietnam, still December 31 in UTC.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-31T17:00:00Z'));
  });

  afterEach(() => vi.useRealTimers());

  it('schedules four slots per room on the previous 14 and next 7 local days', async () => {
    await seed(trx);
    const shows = await trx('showtimes').orderBy('starts_at');
    expect(shows).toHaveLength(504);
    expect(shows.filter((show) => show.status === 'completed')).toHaveLength(336);
    expect(shows.filter((show) => show.status === 'on_sale')).toHaveLength(166);
    expect(
      shows.every((show) => show.createdBy === null && show.languageMode === 'subtitled'),
    ).toBe(true);
    const expected = [];
    for (let day = -14; day <= 7; day++) {
      if (day === 0) continue;
      for (const [hour, minute] of [
        [3, 0],
        [6, 30],
        [9, 45],
        [13, 0],
      ]) {
        expected.push(new Date(Date.UTC(2027, 0, 1 + day, hour, minute)));
      }
    }
    for (const room of await trx('rooms')) {
      const schedule = shows.filter((show) => show.roomId === room.id);
      expect(schedule.map((show) => show.startsAt)).toEqual(expected);
      expect(schedule.slice(0, 56).every((show) => show.status === 'completed')).toBe(true);
      expect(schedule.slice(56, -1).every((show) => show.status === 'on_sale')).toBe(true);
      expect(schedule.at(-1).status).toBe(room.name === 'Phòng 1' ? 'draft' : 'on_sale');
    }
  });

  it('rotates only current films and alternates formats or long IMAX films by room', async () => {
    await seed(trx);
    const shows = await trx('showtimes as s')
      .join('movies as m', 'm.id', 's.movie_id')
      .select('s.*', 'm.duration_minutes', 'm.status as movie_status')
      .orderBy('s.starts_at');
    expect(shows).toHaveLength(504);
    expect(shows.every((show) => show.movieStatus === 'now_showing')).toBe(true);
    for (const room of await trx('rooms')) {
      const schedule = shows.filter((show) => show.roomId === room.id);
      const formats = {
        'Phòng 1': ['2D'],
        'Phòng 2': ['2D', '3D'],
        'Phòng 3 (IMAX)': ['IMAX'],
      }[room.name];
      const lengths = schedule.map((show) => show.durationMinutes);
      expect(schedule.every((show, i) => show.format === formats[i % formats.length])).toBe(true);
      if (room.name === 'Phòng 3 (IMAX)') {
        expect(new Set(lengths)).toEqual(new Set([138, 124]));
        expect(lengths.every((length, i) => i === 0 || length !== lengths[i - 1])).toBe(true);
      } else {
        expect(new Set(lengths).size).toBe(6);
      }
    }
  });

  it('reserves the film runtime plus 15 minutes without overlapping the next show', async () => {
    await seed(trx);
    const shows = await trx('showtimes as s')
      .join('movies as m', 'm.id', 's.movie_id')
      .select('s.*', 'm.duration_minutes')
      .orderBy(['s.room_id', 's.starts_at']);
    expect(shows).toHaveLength(504);
    let previous;
    for (const show of shows) {
      expect(show.endsAt - show.startsAt).toBe(show.durationMinutes * 60_000);
      expect(show.blockedUntil - show.endsAt).toBe(15 * 60_000);
      if (previous?.roomId === show.roomId) {
        expect(show.startsAt.getTime()).toBeGreaterThanOrEqual(previous.blockedUntil.getTime());
      }
      previous = show;
    }
  });

  it('does not extend the schedule when every demo room is inactive', async () => {
    await seed(trx);
    const original = await trx('showtimes').orderBy('id');
    await trx('rooms').where({ status: 'active' }).update({ status: 'inactive' });
    vi.setSystemTime(new Date('2027-01-01T17:00:00Z'));
    await seed(trx);
    expect(await trx('showtimes').orderBy('id')).toEqual(original);
  });

  it('extends the schedule after midnight without duplicating or replacing existing shows', async () => {
    await seed(trx);
    const draftIds = await trx('showtimes').where({ status: 'draft' }).pluck('id');
    expect(draftIds).toHaveLength(2);
    vi.setSystemTime(new Date('2027-01-01T17:00:00Z'));
    await seed(trx);
    expect(
      await trx('showtimes').whereIn('id', draftIds).where({ status: 'on_sale' }),
    ).toHaveLength(2);
    expect(await trx('showtimes').where({ status: 'draft' }).pluck('starts_at')).toEqual([
      new Date('2027-01-09T13:00:00Z'),
      new Date('2027-01-09T13:00:00Z'),
    ]);
    expect(await trx('showtimes')).toHaveLength(552);
  });

  it('never reopens cancelled shows or resets a draft already put on sale', async () => {
    await seed(trx);
    const [cancelled, opened] = await trx('showtimes').where({ status: 'draft' }).pluck('id');
    await trx('showtimes').where({ id: cancelled }).update({ status: 'cancelled' });
    await trx('showtimes').where({ id: opened }).update({ status: 'on_sale' });
    await seed(trx);
    expect(await trx('showtimes')).toHaveLength(504);
    expect((await trx('showtimes').where({ id: cancelled }).first()).status).toBe('cancelled');
    expect((await trx('showtimes').where({ id: opened }).first()).status).toBe('on_sale');
  });

  it('completes past shows but leaves edited drafts and cancellations alone when the date changes', async () => {
    await seed(trx);
    const [edited, cancelled] = await trx('showtimes').where({ status: 'draft' }).pluck('id');
    await trx('showtimes').where({ id: edited }).update({ languageMode: 'dubbed' });
    await trx('showtimes').where({ id: cancelled }).update({ status: 'cancelled' });
    const tomorrow = await trx('showtimes')
      .where({ status: 'on_sale' })
      .orderBy('starts_at')
      .limit(24);
    await trx('showtimes').where({ id: tomorrow[0].id }).update({ status: 'started' });
    vi.setSystemTime(new Date('2027-01-03T00:00:00+07:00'));
    await seed(trx);
    const past = await trx('showtimes').whereIn(
      'id',
      tomorrow.map(({ id }) => id),
    );
    expect(past).toHaveLength(24);
    expect(past.every((show) => show.status === 'completed')).toBe(true);
    expect(await trx('showtimes').where({ id: edited }).first()).toMatchObject({
      status: 'draft',
      languageMode: 'dubbed',
    });
    expect((await trx('showtimes').where({ id: cancelled }).first()).status).toBe('cancelled');
  });

  it('leaves a manually scheduled screening and its cleanup interval intact', async () => {
    const [cinema] = await trx('cinemas').insert({ name: 'Cinema Quận 1' }).returning('id');
    const [room] = await trx('rooms')
      .insert({ cinemaId: cinema.id, name: 'Phòng 1' })
      .returning('id');
    const [movie] = await trx('movies')
      .insert({
        title: 'Phim khác',
        titleSearch: 'phim khac',
        durationMinutes: 90,
        ageRating: 'P',
        status: 'now_showing',
      })
      .returning('id');
    const [manual] = await trx('showtimes')
      .insert({
        roomId: room.id,
        movieId: movie.id,
        format: '2D',
        languageMode: 'dubbed',
        status: 'draft',
        startsAt: '2027-01-02T08:20:00+07:00',
        endsAt: '2027-01-02T09:50:00+07:00',
        blockedUntil: '2027-01-02T10:05:00+07:00',
      })
      .returning('*');
    await seed(trx);
    expect(await trx('showtimes').where({ id: manual.id }).first()).toEqual(manual);
    expect(
      await trx('showtimes').where({
        roomId: room.id,
        startsAt: '2027-01-02T10:00:00+07:00',
      }),
    ).toHaveLength(0);
    expect(await trx('showtimes')).toHaveLength(504);
  });
});

it('retains IDs, links and screening times on repeat runs with the shared Knex mapper', async () => {
  async function snapshot() {
    const result = {};
    for (const table of TABLES) {
      const keys = table === 'movie_genres' ? ['movie_id', 'genre_id'] : ['id'];
      const fields =
        table === 'showtimes'
          ? ['id', 'room_id', 'movie_id', 'starts_at', 'ends_at', 'blocked_until', 'status']
          : keys;
      result[table] = await trx(table).select(fields).orderBy(keys);
    }
    return result;
  }
  await seed(trx);
  const first = await snapshot();
  expect(first.showtimes[0]).toMatchObject({
    roomId: expect.any(String),
    movieId: expect.any(String),
    startsAt: expect.any(Date),
    endsAt: expect.any(Date),
    blockedUntil: expect.any(Date),
  });
  await seed(trx);
  expect(await snapshot()).toEqual(first);
});

it('updates matching movie titles while preserving preexisting combos and unrelated data', async () => {
  const [movie] = await trx('movies')
    .insert({
      title: 'Tiệm Bánh Của Mây',
      titleSearch: 'old',
      durationMinutes: 80,
      ageRating: 'T13',
      status: 'coming_soon',
      synopsis: 'Giữ nguyên mô tả',
    })
    .returning('id');
  const [combo] = await trx('combos').insert({ name: 'Bắp lớn', price: 100 }).returning('id');
  await trx('combos').insert({ name: 'Combo riêng', price: 45000 });
  await seed(trx);
  expect(await trx('movies').where(movie).first()).toMatchObject({
    titleSearch: 'tiem banh cua may',
    durationMinutes: 91,
    synopsis: 'Giữ nguyên mô tả',
  });
  expect((await trx('combos').where(combo).first()).price).toBe(100);
  expect(await trx('combos').where({ name: 'Bắp lớn' })).toHaveLength(1);
  expect((await trx('combos').where({ name: 'Combo riêng' }).first()).price).toBe(45000);
  expect(await trx('combos')).toHaveLength(5);
});

it('leaves both films untouched when a demo title is ambiguous', async () => {
  const title = 'Tiệm Bánh Của Mây';
  const titleSearch = normalizeSearch(title);
  await trx('movies').insert([
    { title, titleSearch, durationMinutes: 90, ageRating: 'P', status: 'now_showing' },
    { title, titleSearch, durationMinutes: 120, ageRating: 'T13', status: 'now_showing' },
  ]);
  const before = await trx('movies').orderBy('id');
  await expect(seed(trx)).rejects.toThrow('Ambiguous seed data in movies');
  expect(await trx('movies').orderBy('id')).toEqual(before);
  expect(await trx('cinemas')).toHaveLength(0);
});

it('preserves duplicate legacy combo names and unrelated entries without throwing', async () => {
  const preexisting = await trx('combos')
    .insert([
      { name: 'Bắp lớn', price: 100 },
      { name: 'Bắp lớn', price: 200 },
      { name: 'Combo riêng', price: 45000 },
    ])
    .returning('*');
  await seed(trx);
  expect(await trx('cinemas')).toHaveLength(2);
  expect(await trx('movies')).toHaveLength(12);
  expect(await trx('price_rules')).toHaveLength(19);
  expect(await trx('combos')).toHaveLength(6);
  expect(await trx('combos').where({ name: 'Bắp lớn' }).orderBy('price')).toEqual(
    preexisting.slice(0, 2),
  );
  expect(await trx('combos').where({ name: 'Combo riêng' }).first()).toEqual(preexisting[2]);
});

it('assigns fixed v4 UUIDs to fresh demo combos and keeps exact IDs on repeat runs', async () => {
  const uuidV4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
  await seed(trx);
  const first = await trx('combos').orderBy('name');
  expect(first).toHaveLength(4);
  expect(new Set(first.map((combo) => combo.id)).size).toBe(4);
  for (const combo of first) {
    expect(combo.id).toMatch(uuidV4);
  }
  await seed(trx);
  expect(await trx('combos').orderBy('name')).toEqual(first);
});

it('preserves admin edits to demo combos including rename, disable, price, description and imageUrl', async () => {
  await seed(trx);
  const combo1 = await trx('combos').where({ name: 'Combo 1 người' }).first('id');
  const drink = await trx('combos').where({ name: 'Nước ngọt' }).first('id');
  await trx('combos').where({ id: combo1.id }).update({
    name: 'Combo Solo Mới',
    description: '1 bắp phô mai, 1 nước suối',
    price: 89000,
    imageUrl: 'https://example.com/combo-solo.jpg',
    isActive: false,
  });
  await trx('combos').where({ id: drink.id }).update({
    description: '1 nước khoáng',
    price: 40000,
    imageUrl: 'https://example.com/water.jpg',
    isActive: false,
  });
  const edited = await trx('combos').orderBy('id');
  await seed(trx);
  await seed(trx);
  expect(await trx('combos').orderBy('id')).toEqual(edited);
  expect(await trx('combos').where({ name: 'Combo 1 người' })).toHaveLength(0);
});

it('preserves custom default and local price rules on repeat runs', async () => {
  await seed(trx);
  const cauGiay = await trx('cinemas').where({ name: 'Cinema Cầu Giấy' }).first('id');
  const quan1 = await trx('cinemas').where({ name: 'Cinema Quận 1' }).first('id');
  await trx('price_rules')
    .whereNull('cinema_id')
    .where({ format: '2D', seatType: 'standard', dayType: 'weekday' })
    .update({ price: 85000 });
  await trx('price_rules')
    .where({ cinemaId: cauGiay.id, format: '2D', seatType: 'standard', dayType: 'weekday' })
    .update({ price: 72000 });
  await trx('price_rules').insert({
    cinemaId: quan1.id,
    format: 'IMAX',
    seatType: 'vip',
    dayType: 'weekend',
    price: 170000,
  });

  await seed(trx);
  expect(await trx('price_rules')).toHaveLength(20);
  expect(
    (
      await trx('price_rules')
        .whereNull('cinema_id')
        .where({ format: '2D', seatType: 'standard', dayType: 'weekday' })
        .first('price')
    ).price,
  ).toBe(85000);
  expect(
    (
      await trx('price_rules')
        .where({ cinemaId: cauGiay.id, format: '2D', seatType: 'standard', dayType: 'weekday' })
        .first('price')
    ).price,
  ).toBe(72000);
  expect(
    (
      await trx('price_rules')
        .where({ cinemaId: quan1.id, format: 'IMAX', seatType: 'vip', dayType: 'weekend' })
        .first('price')
    ).price,
  ).toBe(170000);
});

it('restores missing default and local price rules while preserving edited ones', async () => {
  await seed(trx);
  const cauGiay = await trx('cinemas').where({ name: 'Cinema Cầu Giấy' }).first('id');
  await trx('price_rules')
    .whereNull('cinema_id')
    .where({ format: '2D', seatType: 'vip', dayType: 'weekday' })
    .update({ price: 105000 });
  await trx('price_rules')
    .whereNull('cinema_id')
    .where({ format: 'IMAX', seatType: 'couple', dayType: 'weekend' })
    .delete();
  await trx('price_rules')
    .where({ cinemaId: cauGiay.id, format: '2D', seatType: 'standard', dayType: 'weekday' })
    .delete();
  expect(await trx('price_rules')).toHaveLength(17);

  await seed(trx);
  expect(await trx('price_rules')).toHaveLength(19);
  expect(
    (
      await trx('price_rules')
        .whereNull('cinema_id')
        .where({ format: 'IMAX', seatType: 'couple', dayType: 'weekend' })
        .first('price')
    ).price,
  ).toBe(300000);
  expect(
    (
      await trx('price_rules')
        .where({ cinemaId: cauGiay.id, format: '2D', seatType: 'standard', dayType: 'weekday' })
        .first('price')
    ).price,
  ).toBe(75000);
  expect(
    (
      await trx('price_rules')
        .whereNull('cinema_id')
        .where({ format: '2D', seatType: 'vip', dayType: 'weekday' })
        .first('price')
    ).price,
  ).toBe(105000);
});
