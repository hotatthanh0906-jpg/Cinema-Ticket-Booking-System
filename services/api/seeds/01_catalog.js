import { normalizeSearch } from '../src/modules/catalog/normalize-search.js';
import { getShowtimeTimes } from '../src/modules/catalog/showtime-times.js';

const CINEMAS = [
  { name: 'Cinema Quận 1', city: 'TP.HCM' },
  { name: 'Cinema Cầu Giấy', city: 'Hà Nội' },
];
const REGULAR_LAYOUT = { standard: 'ABCDE', vip: 'FG', couple: 'H', width: 10 };
const ROOM_LAYOUTS = {
  'Phòng 1': { ...REGULAR_LAYOUT, formats: ['2D'] },
  'Phòng 2': { ...REGULAR_LAYOUT, formats: ['2D', '3D'] },
  'Phòng 3 (IMAX)': { standard: 'ABCDEF', vip: 'GHI', couple: 'J', width: 12, formats: ['IMAX'] },
};

function buildSeats(room) {
  const layout = ROOM_LAYOUTS[room.name];
  const seats = [];
  for (const type of ['standard', 'vip', 'couple']) {
    const colSpan = type === 'couple' ? 2 : 1;
    for (const row of layout[type]) {
      for (let seatNumber = 1; seatNumber + colSpan - 1 <= layout.width; seatNumber += colSpan) {
        seats.push({
          roomId: room.id,
          rowLabel: row,
          seatNumber,
          type,
          colSpan,
        });
      }
    }
  }
  return seats;
}

async function seedCinemas(trx) {
  const cinemas = await trx('cinemas')
    .insert(CINEMAS)
    .onConflict('name')
    .merge(['city'])
    .returning('id');
  const rows = cinemas.flatMap(({ id }) =>
    Object.keys(ROOM_LAYOUTS).map((name) => ({ cinemaId: id, name })),
  );
  await trx('rooms').insert(rows).onConflict(['cinema_id', 'name']).ignore();
  // Keep custom seating charts intact when startup seeds run again.
  const demoRooms = trx('rooms')
    .select('id', 'name')
    .whereIn(
      'cinema_id',
      cinemas.map(({ id }) => id),
    )
    .whereIn('name', Object.keys(ROOM_LAYOUTS));
  const rooms = await demoRooms
    .clone()
    .whereNotExists(trx('seats').select('id').whereColumn('seats.room_id', 'rooms.id'));
  const seats = rooms.flatMap(buildSeats);
  if (seats.length) await trx('seats').insert(seats);
  return demoRooms.where({ status: 'active' });
}

// Seed rows follow the title, duration, rating and status columns in the spec.
const MOVIES = [
  ['Mùa Hè Trên Phố Cổ', 112, 'T13', 'now_showing', ['Tình cảm', 'Gia đình']],
  ['Biên Giới Sao Hỏa', 138, 'T13', 'now_showing', ['Khoa học viễn tưởng', 'Hành động']],
  ['Nhà Có Chín Cái Bóng', 98, 'T16', 'now_showing', ['Kinh dị', 'Tâm lý']],
  ['Tiệm Bánh Của Mây', 91, 'P', 'now_showing', ['Hoạt hình', 'Gia đình']],
  ['Đại Náo Phố Ăn Vặt', 105, 'T13', 'now_showing', ['Hài', 'Hành động']],
  ['Con Đường Cuối Tháng Chạp', 124, 'T16', 'now_showing', ['Tâm lý', 'Gia đình']],
  ['Hải Đăng Không Ngủ', 117, 'T13', 'coming_soon', ['Kinh dị', 'Tâm lý']],
  ['Bản Nhạc Dưới Mưa', 108, 'T13', 'coming_soon', ['Tình cảm', 'Tâm lý']],
  ['Robot Nhỏ Và Vườn Sao', 94, 'P', 'coming_soon', ['Hoạt hình', 'Khoa học viễn tưởng']],
  ['Đêm Trước Bình Minh', 129, 'T18', 'coming_soon', ['Hành động', 'Tâm lý']],
  ['Chuyến Tàu Cuối Hạ', 110, 'T13', 'ended', ['Tình cảm']],
  ['Cú Nhảy Mùa Đông', 101, 'K', 'ended', ['Hài', 'Gia đình']],
].map(([title, duration, rating, status, genres]) => ({ title, duration, rating, status, genres }));

// Price pairs are [weekday, weekend] in VND. A couple seat is sold as a single unit.
const PRICES = {
  '2D': { standard: [80000, 95000], vip: [100000, 115000], couple: [190000, 220000] },
  '3D': { standard: [100000, 115000], vip: [120000, 135000], couple: [230000, 260000] },
  IMAX: { standard: [120000, 135000], vip: [140000, 155000], couple: [270000, 300000] },
};

// Fixed v4-form UUIDs let reruns recognize demo combos even after an admin renames them.
const COMBOS = [
  {
    id: '7c4e9b21-3a6d-4f80-9c12-6b5a4d3e2f01',
    name: 'Combo 1 người',
    description: '1 bắp, 1 nước',
    price: 79000,
  },
  {
    id: '7c4e9b21-3a6d-4f80-9c12-6b5a4d3e2f02',
    name: 'Combo 2 người',
    description: '1 bắp lớn, 2 nước',
    price: 129000,
  },
  {
    id: '7c4e9b21-3a6d-4f80-9c12-6b5a4d3e2f03',
    name: 'Bắp lớn',
    description: '1 bắp lớn',
    price: 55000,
  },
  {
    id: '7c4e9b21-3a6d-4f80-9c12-6b5a4d3e2f04',
    name: 'Nước ngọt',
    description: '1 nước ngọt',
    price: 35000,
  },
];

async function seedMovies(trx) {
  const names = [...new Set(MOVIES.flatMap((movie) => movie.genres))];
  await trx('genres')
    .insert(names.map((name) => ({ name })))
    .onConflict('name')
    .ignore();
  const genres = await trx('genres').select('id', 'name').whereIn('name', names);
  const genreIds = new Map(genres.map(({ name, id }) => [name, id]));

  const rows = MOVIES.map(({ title, duration, rating, status }) => ({
    title,
    titleSearch: normalizeSearch(title),
    durationMinutes: duration,
    ageRating: rating,
    status,
    posterUrl: `https://placehold.co/400x600/172033/ffffff?text=${encodeURIComponent(title)}`,
  }));
  // movies.title has no UNIQUE constraint. Match by title before upserting by
  // primary key so references from other tables stay intact.
  const existing = await trx('movies')
    .select('id', 'title')
    .whereIn(
      'title',
      rows.map((row) => row.title),
    );
  const existingIds = new Map(existing.map((row) => [row.title, row.id]));
  if (existingIds.size !== existing.length) {
    throw new Error('Ambiguous seed data in movies: multiple rows match the same title');
  }

  const values = rows.map((row) => ({ ...row, id: existingIds.get(row.title) ?? trx.fn.uuid() }));
  const movies = await trx('movies')
    .insert(values)
    .onConflict('id')
    .merge(['title_search', 'duration_minutes', 'age_rating', 'status'])
    .returning(['id', 'title']);
  const movieIds = new Map(movies.map(({ title, id }) => [title, id]));
  const links = MOVIES.flatMap((movie) =>
    movie.genres.map((name) => ({
      movieId: movieIds.get(movie.title),
      genreId: genreIds.get(name),
    })),
  );
  await trx('movie_genres').insert(links).onConflict(['movie_id', 'genre_id']).ignore();
  return MOVIES.filter((movie) => movie.status === 'now_showing').map((movie) => ({
    id: movieIds.get(movie.title),
    duration: movie.duration,
  }));
}

async function seedCombos(trx) {
  // Skip any demo combo whose name already exists (including legacy random-ID
  // or duplicate rows), and ignore fixed-ID conflicts to preserve renamed rows.
  const existingNames = new Set(
    await trx('combos')
      .whereIn(
        'name',
        COMBOS.map((combo) => combo.name),
      )
      .pluck('name'),
  );
  const missing = COMBOS.filter((combo) => !existingNames.has(combo.name));
  if (missing.length) {
    await trx('combos').insert(missing).onConflict('id').ignore();
  }
}

const SHOW_TIMES = ['10:00', '13:30', '16:45', '20:00'];
const DAY_MS = 86_400_000;
const VIETNAM_DATE = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });

function buildSchedule(rooms, movies, today) {
  const imaxMovies = movies.toSorted((a, b) => b.duration - a.duration).slice(0, 2);
  const shows = [];
  for (let offset = -14; offset <= 7; offset++) {
    if (offset === 0) continue;
    const day = today + offset * DAY_MS;
    const date = new Date(day).toISOString().slice(0, 10);
    for (const room of rooms) {
      const { formats } = ROOM_LAYOUTS[room.name];
      for (const [slot, time] of SHOW_TIMES.entries()) {
        const format = formats[slot % formats.length];
        // Anchor rotation to the calendar, not to the day the seed happens to run.
        const index = day / DAY_MS + slot + (room.name === 'Phòng 2' ? 2 : 0);
        const movie =
          format === 'IMAX' ? imaxMovies[slot % imaxMovies.length] : movies[index % movies.length];
        const startsAt = new Date(`${date}T${time}:00+07:00`);
        const { endsAt, blockedUntil } = getShowtimeTimes(startsAt, movie.duration);
        const draft = offset === 7 && room.name === 'Phòng 1' && time === '20:00';
        shows.push({
          roomId: room.id,
          movieId: movie.id,
          startsAt,
          endsAt,
          blockedUntil,
          format,
          languageMode: 'subtitled',
          createdBy: null,
          status: offset < 0 ? 'completed' : draft ? 'draft' : 'on_sale',
        });
      }
    }
  }
  return shows;
}

async function seedShowtimes(trx, rooms, movies) {
  // UTC midnight is only a calendar-day counter. Each screening uses Vietnam time.
  const today = Date.parse(VIETNAM_DATE.format(new Date()));
  const shows = buildSchedule(rooms, movies, today);
  if (!shows.length) return;

  const existing = await trx('showtimes')
    .whereIn(
      'room_id',
      rooms.map(({ id }) => id),
    )
    .whereBetween('starts_at', [shows[0].startsAt, shows.at(-1).startsAt])
    .forUpdate();
  const key = (show) => `${show.roomId}:${show.startsAt.getTime()}`;
  const slots = new Map(existing.map((show) => [key(show), show]));
  const pending = [];
  const open = [];
  const complete = [];
  for (const show of shows) {
    const previous = slots.get(key(show));
    if (!previous) {
      pending.push(show);
      continue;
    }
    // Only advance matching demo screenings. Never reset cancellations or overwrite edits.
    if (
      previous.createdBy !== null ||
      previous.movieId !== show.movieId ||
      previous.format !== show.format ||
      previous.languageMode !== show.languageMode ||
      previous.endsAt.getTime() !== show.endsAt.getTime() ||
      previous.blockedUntil.getTime() !== show.blockedUntil.getTime()
    ) {
      continue;
    }
    if (previous.status === 'draft' && show.status === 'on_sale') open.push(previous.id);
    if (show.status === 'completed' && ['started', 'on_sale'].includes(previous.status)) {
      complete.push(previous.id);
    }
  }
  if (open.length) {
    await trx('showtimes')
      .whereIn('id', open)
      .where({ status: 'draft' })
      .update({ status: 'on_sale', updatedAt: trx.fn.now() });
  }
  if (complete.length) {
    await trx('showtimes')
      .whereIn('id', complete)
      .whereIn('status', ['started', 'on_sale'])
      .update({ status: 'completed', updatedAt: trx.fn.now() });
  }
  // The exclusion constraint also protects existing shows that start at a different time.
  if (pending.length) await trx('showtimes').insert(pending).onConflict().ignore();
}

async function seedPrices(trx) {
  const rules = [];
  for (const [format, prices] of Object.entries(PRICES)) {
    for (const [seatType, [weekday, weekend]] of Object.entries(prices)) {
      const scope = { cinemaId: null, format, seatType };
      rules.push({ ...scope, dayType: 'weekday', price: weekday });
      rules.push({ ...scope, dayType: 'weekend', price: weekend });
    }
  }

  const cinema = await trx('cinemas').where({ name: 'Cinema Cầu Giấy' }).first('id');
  if (cinema) {
    rules.push({
      cinemaId: cinema.id,
      format: '2D',
      seatType: 'standard',
      dayType: 'weekday',
      price: 75000,
    });
  }

  await trx('price_rules')
    .insert(rules)
    .onConflict(['cinema_id', 'format', 'seat_type', 'day_type'])
    .ignore();
}

export async function seed(knex) {
  await knex.transaction(async (trx) => {
    // Serialize concurrent startup seeds while resolving non-unique natural keys.
    await trx.raw('SELECT pg_advisory_xact_lock(hashtext(?))', ['cinema_core.01_catalog']);
    const rooms = await seedCinemas(trx);
    const movies = await seedMovies(trx);
    await seedPrices(trx);
    await seedShowtimes(trx, rooms, movies);
    await seedCombos(trx);
  });
}
