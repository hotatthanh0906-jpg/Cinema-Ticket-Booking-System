const DAY_MS = 86_400_000;
const MINUTE_MS = 60_000;
const ISO_DATE_RE = /^\d{4}-\d{2}-\d{2}$/;
const SHOW_TIMES = Object.freeze(['10:00', '13:30', '16:45', '20:00']);
const VIETNAM_DATE = new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Ho_Chi_Minh' });

const ROOM_FORMATS = Object.freeze({
  'Phòng 1': Object.freeze(['2D']),
  'Phòng 2': Object.freeze(['2D', '3D']),
  'Phòng 3 (IMAX)': Object.freeze(['IMAX']),
});

const makeUuid = (prefix, index) => `${prefix}-0000-4000-8000-${String(index).padStart(12, '0')}`;

function makeShowtimeUuid(date, roomIndex, slotIndex) {
  const [year, month, day] = date.split('-');
  const room = String(roomIndex).padStart(6, '0');
  const slot = String(slotIndex).padStart(6, '0');
  return `50000000-${year}-4${month}0-8${day}0-${room}${slot}`;
}

export const GENRES = Object.freeze(
  [
    'Hành động',
    'Hài',
    'Tình cảm',
    'Kinh dị',
    'Hoạt hình',
    'Khoa học viễn tưởng',
    'Gia đình',
    'Tâm lý',
  ].map((name, i) => Object.freeze({ id: makeUuid('10000000', i + 1), name })),
);

const GENRE_BY_NAME = new Map(GENRES.map((genre) => [genre.name, genre]));

const MOVIE_SEED_ROWS = [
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
];

export const MOVIES = Object.freeze(
  MOVIE_SEED_ROWS.map(([title, durationMinutes, ageRating, status, genreNames], i) =>
    Object.freeze({
      id: makeUuid('20000000', i + 1),
      title,
      originalTitle: null,
      synopsis: null,
      durationMinutes,
      releaseDate: null,
      posterUrl: `https://placehold.co/400x600/172033/ffffff?text=${encodeURIComponent(title)}`,
      trailerUrl: null,
      ageRating,
      status,
      genres: Object.freeze(genreNames.map((name) => GENRE_BY_NAME.get(name))),
    }),
  ),
);

export const CINEMAS = Object.freeze(
  [
    ['Cinema Quận 1', 'TP.HCM'],
    ['Cinema Cầu Giấy', 'Hà Nội'],
  ].map(([name, city], i) =>
    Object.freeze({ id: makeUuid('30000000', i + 1), name, city, address: null, phone: null }),
  ),
);

export const ROOMS = Object.freeze(
  CINEMAS.flatMap((cinema, cinemaIdx) =>
    Object.keys(ROOM_FORMATS).map((name, localIdx) =>
      Object.freeze({
        id: makeUuid('40000000', cinemaIdx * 3 + localIdx + 1),
        cinemaId: cinema.id,
        name,
        status: 'active',
      }),
    ),
  ),
);

const NOW_SHOWING_MOVIES = Object.freeze(MOVIES.filter((movie) => movie.status === 'now_showing'));
const IMAX_MOVIES = Object.freeze(
  [...NOW_SHOWING_MOVIES].sort((a, b) => b.durationMinutes - a.durationMinutes).slice(0, 2),
);

function resolveVietnamTodayMs(clock) {
  if (typeof clock === 'string' && ISO_DATE_RE.test(clock)) {
    const [year, month, day] = clock.split('-').map(Number);
    const utcMs = Date.UTC(year, month - 1, day);
    if (year < 1 || Number.isNaN(utcMs) || new Date(utcMs).toISOString().slice(0, 10) !== clock) {
      throw new RangeError('Invalid Vietnam calendar date for catalog showtime fixtures.');
    }
    return utcMs;
  }
  if (clock instanceof Date || typeof clock === 'number' || typeof clock === 'string') {
    const instant = clock instanceof Date ? clock : new Date(clock);
    if (Number.isNaN(instant.getTime())) {
      throw new RangeError('Invalid clock timestamp for catalog showtime fixtures.');
    }
    return Date.parse(VIETNAM_DATE.format(instant));
  }
  throw new RangeError('Explicit clock or YYYY-MM-DD today input is required.');
}

/**
 * Pure deterministic factory mirroring services/api/seeds/01_catalog.js:
 * 14 past days (completed) + 7 next days (166 on_sale, 2 draft), skipping today.
 */
export function createCatalogShowtimes(clock) {
  const today = resolveVietnamTodayMs(clock);
  const shows = [];

  for (let offset = -14; offset <= 7; offset += 1) {
    if (offset === 0) continue;
    const day = today + offset * DAY_MS;
    const date = new Date(day).toISOString().slice(0, 10);
    const dayNumber = day / DAY_MS;

    for (const [roomIndex, room] of ROOMS.entries()) {
      const formats = ROOM_FORMATS[room.name];
      for (const [slot, time] of SHOW_TIMES.entries()) {
        const format = formats[slot % formats.length];
        const rawIndex = dayNumber + slot + (room.name === 'Phòng 2' ? 2 : 0);
        const movieIndex =
          ((rawIndex % NOW_SHOWING_MOVIES.length) + NOW_SHOWING_MOVIES.length) %
          NOW_SHOWING_MOVIES.length;
        const movie =
          format === 'IMAX'
            ? IMAX_MOVIES[slot % IMAX_MOVIES.length]
            : NOW_SHOWING_MOVIES[movieIndex];
        const startsAtMs = Date.parse(`${date}T${time}:00+07:00`);
        const isDraft = offset === 7 && room.name === 'Phòng 1' && time === '20:00';

        shows.push(
          Object.freeze({
            id: makeShowtimeUuid(date, roomIndex + 1, slot),
            movieId: movie.id,
            roomId: room.id,
            cinemaId: room.cinemaId,
            startsAt: new Date(startsAtMs).toISOString(),
            endsAt: new Date(startsAtMs + movie.durationMinutes * MINUTE_MS).toISOString(),
            format,
            languageMode: 'subtitled',
            status: offset < 0 ? 'completed' : isDraft ? 'draft' : 'on_sale',
          }),
        );
      }
    }
  }

  return shows;
}
