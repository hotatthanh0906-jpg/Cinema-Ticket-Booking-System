import { describe, expect, it } from 'vitest';
import {
  CINEMAS,
  GENRES,
  MOVIES,
  ROOMS,
  createCatalogShowtimes,
} from '../../src/mocks/catalog/catalog-fixtures.js';
import { getVietnamShowtimeParts } from '../../src/features/catalog/showtime-filters.js';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

describe('catalog-fixtures', () => {
  it('matches exact seed genres, movies, cinemas, and rooms', () => {
    expect(GENRES.map((genre) => genre.name)).toEqual([
      'Hành động',
      'Hài',
      'Tình cảm',
      'Kinh dị',
      'Hoạt hình',
      'Khoa học viễn tưởng',
      'Gia đình',
      'Tâm lý',
    ]);

    expect(
      MOVIES.map((movie) => [
        movie.title,
        movie.durationMinutes,
        movie.ageRating,
        movie.status,
        movie.genres.map((genre) => genre.name),
      ]),
    ).toEqual([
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
    ]);

    expect(CINEMAS.map((cinema) => [cinema.name, cinema.city])).toEqual([
      ['Cinema Quận 1', 'TP.HCM'],
      ['Cinema Cầu Giấy', 'Hà Nội'],
    ]);
    expect(ROOMS).toHaveLength(6);
    expect(ROOMS.every((room) => room.status === 'active')).toBe(true);
  });

  it('exposes only public movie fields with seed posterUrl and nullable fields', () => {
    const expectedKeys = [
      'ageRating',
      'durationMinutes',
      'genres',
      'id',
      'originalTitle',
      'posterUrl',
      'releaseDate',
      'status',
      'synopsis',
      'title',
      'trailerUrl',
    ];

    for (const movie of MOVIES) {
      expect(Object.keys(movie).sort()).toEqual(expectedKeys);
      expect(movie.posterUrl).toBe(
        `https://placehold.co/400x600/172033/ffffff?text=${encodeURIComponent(movie.title)}`,
      );
      expect(movie.originalTitle).toBeNull();
      expect(movie.synopsis).toBeNull();
      expect(movie.releaseDate).toBeNull();
      expect(movie.trailerUrl).toBeNull();
    }
  });

  it('uses deterministic valid unique UUIDs and consistent foreign references', () => {
    const shows = createCatalogShowtimes('2026-12-20');
    const allIds = [
      ...GENRES.map((item) => item.id),
      ...MOVIES.map((item) => item.id),
      ...CINEMAS.map((item) => item.id),
      ...ROOMS.map((item) => item.id),
      ...shows.map((item) => item.id),
    ];

    expect(new Set(allIds).size).toBe(allIds.length);
    for (const id of allIds) {
      expect(id).toMatch(UUID_RE);
    }

    const genreMap = new Map(GENRES.map((genre) => [genre.id, genre]));
    const cinemaIds = new Set(CINEMAS.map((cinema) => cinema.id));
    const roomMap = new Map(ROOMS.map((room) => [room.id, room]));
    const nowShowingIds = new Set(
      MOVIES.filter((movie) => movie.status === 'now_showing').map((movie) => movie.id),
    );

    for (const movie of MOVIES) {
      expect(movie.genres.length).toBeGreaterThanOrEqual(1);
      for (const genre of movie.genres) {
        expect(genreMap.get(genre.id)).toEqual(genre);
      }
    }

    for (const room of ROOMS) {
      expect(cinemaIds.has(room.cinemaId)).toBe(true);
    }

    for (const show of shows) {
      expect(nowShowingIds.has(show.movieId)).toBe(true);
      const room = roomMap.get(show.roomId);
      expect(room).toBeDefined();
      expect(show.cinemaId).toBe(room.cinemaId);
    }
  });

  it('generates 504 showtimes (336 completed, 2 draft, 166 on_sale) and skips today', () => {
    const shows = createCatalogShowtimes('2026-12-20');
    const byStatus = { completed: 0, draft: 0, on_sale: 0 };
    const dates = new Set();

    for (const show of shows) {
      byStatus[show.status] += 1;
      dates.add(getVietnamShowtimeParts(show.startsAt).date);
    }

    expect(shows).toHaveLength(504);
    expect(byStatus).toEqual({ completed: 336, draft: 2, on_sale: 166 });
    expect(dates.has('2026-12-20')).toBe(false);
    expect(dates.size).toBe(21);
    expect([...dates].sort()[0]).toBe('2026-12-06');
    expect([...dates].sort().at(-1)).toBe('2026-12-27');
  });

  it('places the 2 draft showtimes on day +7 in Phòng 1 at 20:00 VN for both cinemas', () => {
    const shows = createCatalogShowtimes('2026-12-20');
    const roomMap = new Map(ROOMS.map((room) => [room.id, room]));
    const drafts = shows.filter((show) => show.status === 'draft');

    expect(drafts).toHaveLength(2);
    expect(drafts.map((show) => show.cinemaId)).toEqual(CINEMAS.map((cinema) => cinema.id));
    for (const show of drafts) {
      expect(roomMap.get(show.roomId).name).toBe('Phòng 1');
      expect(show.startsAt).toBe('2026-12-27T13:00:00.000Z');
      expect(show.format).toBe('2D');
    }
  });

  it('handles Asia/Ho_Chi_Minh midnight rollover across year boundary', () => {
    const beforeMidnightVn = createCatalogShowtimes('2026-12-31T16:59:59.000Z');
    const afterMidnightVn = createCatalogShowtimes('2026-12-31T17:00:00.000Z');

    const beforeDates = [
      ...new Set(beforeMidnightVn.map((s) => getVietnamShowtimeParts(s.startsAt).date)),
    ].sort();
    const afterDates = [
      ...new Set(afterMidnightVn.map((s) => getVietnamShowtimeParts(s.startsAt).date)),
    ].sort();

    expect(beforeDates.includes('2026-12-31')).toBe(false);
    expect(beforeDates[0]).toBe('2026-12-17');
    expect(beforeDates.at(-1)).toBe('2027-01-07');

    expect(afterDates.includes('2027-01-01')).toBe(false);
    expect(afterDates.includes('2026-12-31')).toBe(true);
    expect(afterDates[0]).toBe('2026-12-18');
    expect(afterDates.at(-1)).toBe('2027-01-08');
  });

  it('handles Asia/Ho_Chi_Minh month rollover for both non-leap and leap February', () => {
    const nonLeap = createCatalogShowtimes('2026-02-28T17:00:00.000Z');
    const leap = createCatalogShowtimes('2024-02-28T17:00:00.000Z');

    const nonLeapDates = new Set(nonLeap.map((s) => getVietnamShowtimeParts(s.startsAt).date));
    const leapDates = new Set(leap.map((s) => getVietnamShowtimeParts(s.startsAt).date));

    expect(nonLeapDates.has('2026-03-01')).toBe(false);
    expect(nonLeapDates.has('2026-02-28')).toBe(true);
    expect(nonLeapDates.has('2026-03-02')).toBe(true);

    expect(leapDates.has('2024-02-29')).toBe(false);
    expect(leapDates.has('2024-02-28')).toBe(true);
    expect(leapDates.has('2024-03-01')).toBe(true);
  });

  it('computes UTC ISO timestamps and exact movie duration endsAt', () => {
    const shows = createCatalogShowtimes('2026-12-20');
    const movieMap = new Map(MOVIES.map((movie) => [movie.id, movie]));
    const firstRoomNextDay = shows.filter(
      (show) =>
        show.roomId === ROOMS[0].id && getVietnamShowtimeParts(show.startsAt).date === '2026-12-21',
    );

    expect(firstRoomNextDay.map((show) => show.startsAt)).toEqual([
      '2026-12-21T03:00:00.000Z',
      '2026-12-21T06:30:00.000Z',
      '2026-12-21T09:45:00.000Z',
      '2026-12-21T13:00:00.000Z',
    ]);

    for (const show of shows) {
      const movie = movieMap.get(show.movieId);
      expect(Date.parse(show.endsAt) - Date.parse(show.startsAt)).toBe(
        movie.durationMinutes * 60_000,
      );
    }
  });

  it('alternates formats in Phòng 2 and alternates the 2 longest now_showing movies in IMAX', () => {
    const shows = createCatalogShowtimes('2026-12-20');
    const movieMap = new Map(MOVIES.map((movie) => [movie.id, movie]));
    const forRoomOnDate = (roomId) =>
      shows.filter(
        (show) =>
          show.roomId === roomId && getVietnamShowtimeParts(show.startsAt).date === '2026-12-21',
      );

    expect(forRoomOnDate(ROOMS[0].id).map((show) => show.format)).toEqual(['2D', '2D', '2D', '2D']);
    expect(forRoomOnDate(ROOMS[1].id).map((show) => show.format)).toEqual(['2D', '3D', '2D', '3D']);

    const imaxSlots = forRoomOnDate(ROOMS[2].id);
    expect(imaxSlots.map((show) => show.format)).toEqual(['IMAX', 'IMAX', 'IMAX', 'IMAX']);
    expect(imaxSlots.map((show) => movieMap.get(show.movieId).title)).toEqual([
      'Biên Giới Sao Hỏa',
      'Con Đường Cuối Tháng Chạp',
      'Biên Giới Sao Hỏa',
      'Con Đường Cuối Tháng Chạp',
    ]);
  });

  it('keeps stable showtime IDs and slot assignments across different clock dates', () => {
    const dayOne = createCatalogShowtimes('2026-12-20');
    const dayTwo = createCatalogShowtimes('2026-12-21');
    const dayOneByKey = new Map(dayOne.map((show) => [`${show.roomId}:${show.startsAt}`, show]));

    const sharedDateShows = dayTwo.filter(
      (show) => getVietnamShowtimeParts(show.startsAt).date === '2026-12-23',
    );
    expect(sharedDateShows).toHaveLength(24);
    for (const show of sharedDateShows) {
      expect(show).toEqual(dayOneByKey.get(`${show.roomId}:${show.startsAt}`));
    }

    const draftKey = `${ROOMS[0].id}:2026-12-27T13:00:00.000Z`;
    const asDraft = dayOneByKey.get(draftKey);
    const asOnSale = dayTwo.find((show) => `${show.roomId}:${show.startsAt}` === draftKey);
    expect(asDraft.id).toBe(asOnSale.id);
    expect(asDraft.movieId).toBe(asOnSale.movieId);
    expect(asDraft.status).toBe('draft');
    expect(asOnSale.status).toBe('on_sale');
  });

  it('accepts YYYY-MM-DD, Date, and epoch ms equivalently and rejects invalid clocks', () => {
    const byDateStr = createCatalogShowtimes('2026-12-20');
    const byDateObj = createCatalogShowtimes(new Date('2026-12-20T05:00:00.000Z'));
    const byEpochMs = createCatalogShowtimes(Date.parse('2026-12-20T05:00:00.000Z'));

    expect(byDateObj).toEqual(byDateStr);
    expect(byEpochMs).toEqual(byDateStr);

    expect(() => createCatalogShowtimes()).toThrow(RangeError);
    expect(() => createCatalogShowtimes(null)).toThrow(RangeError);
    expect(() => createCatalogShowtimes('2026-02-30')).toThrow(RangeError);
    expect(() => createCatalogShowtimes('not-a-date')).toThrow(RangeError);
    expect(() => createCatalogShowtimes(Number.NaN)).toThrow(RangeError);
  });

  it('keeps internal showtime rows restricted to expected mock fields', () => {
    const shows = createCatalogShowtimes('2026-12-20');
    const expectedKeys = [
      'cinemaId',
      'endsAt',
      'format',
      'id',
      'languageMode',
      'movieId',
      'roomId',
      'startsAt',
      'status',
    ];

    for (const show of shows.slice(0, 24)) {
      expect(Object.keys(show).sort()).toEqual(expectedKeys);
      expect(show.languageMode).toBe('subtitled');
    }
  });
});
