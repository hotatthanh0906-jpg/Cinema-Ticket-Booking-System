import { describe, expect, it } from 'vitest';
import {
  CINEMAS,
  MOVIES,
  ROOMS,
  createCatalogShowtimes,
} from '../../src/mocks/catalog/catalog-fixtures.js';
import {
  filterPublicShowtimes,
  getVietnamShowtimeParts,
  validateShowtimeFilters,
} from '../../src/features/catalog/showtime-filters.js';

describe('showtime-filters', () => {
  const shows = createCatalogShowtimes('2026-12-20');

  it('returns only on_sale showtimes and excludes draft, completed, started, and cancelled', () => {
    const publicShows = filterPublicShowtimes(shows);
    expect(publicShows).toHaveLength(166);
    expect(publicShows.every((show) => show.status === 'on_sale')).toBe(true);

    expect(filterPublicShowtimes(shows, { status: 'draft' })).toHaveLength(166);
    expect(filterPublicShowtimes(shows, { status: 'completed' })).toHaveLength(166);

    const mixed = [
      { ...publicShows[0], status: 'started' },
      { ...publicShows[1], status: 'cancelled' },
      publicShows[2],
    ];
    expect(filterPublicShowtimes(mixed)).toEqual([publicShows[2]]);
  });

  it('returns showtimes in chronological order with id asc tie-break without mutating input', () => {
    const reversed = Object.freeze([...shows].reverse());
    const result = filterPublicShowtimes(reversed);

    for (let i = 1; i < result.length; i += 1) {
      const prevMs = Date.parse(result[i - 1].startsAt);
      const currMs = Date.parse(result[i].startsAt);
      expect(prevMs).toBeLessThanOrEqual(currMs);
      if (prevMs === currMs) {
        expect(result[i - 1].id < result[i].id).toBe(true);
      }
    }
    expect(reversed[0]).toBe(shows.at(-1));
  });

  it('filters by movieId and cinemaId, supporting both embedded cinemaId and room lookup', () => {
    const cinemaOneShows = filterPublicShowtimes(shows, { cinemaId: CINEMAS[0].id });
    expect(cinemaOneShows).toHaveLength(83);
    expect(cinemaOneShows.every((show) => show.cinemaId === CINEMAS[0].id)).toBe(true);

    const withoutCinemaId = shows.map((show) => {
      const copy = { ...show };
      delete copy.cinemaId;
      return copy;
    });
    const viaRooms = filterPublicShowtimes(
      withoutCinemaId,
      { cinemaId: CINEMAS[0].id },
      { rooms: ROOMS },
    );
    expect(viaRooms.map((show) => show.id)).toEqual(cinemaOneShows.map((show) => show.id));

    const scifiMovie = MOVIES.find((movie) => movie.title === 'Biên Giới Sao Hỏa');
    const movieShows = filterPublicShowtimes(shows, { movieId: scifiMovie.id });
    expect(movieShows.length).toBeGreaterThan(0);
    expect(movieShows.every((show) => show.movieId === scifiMovie.id)).toBe(true);
  });

  it('filters by Vietnam calendar date including UTC day-boundary timestamps', () => {
    expect(filterPublicShowtimes(shows, { date: '2026-12-21' })).toHaveLength(24);
    expect(filterPublicShowtimes(shows, { date: '2026-12-27' })).toHaveLength(22);
    expect(filterPublicShowtimes(shows, { date: '2026-12-20' })).toEqual([]);
    expect(filterPublicShowtimes(shows, { date: '2026-12-19' })).toEqual([]);

    const midnightBoundaryShow = {
      id: '50000000-2026-4120-8210-000099000000',
      movieId: MOVIES[0].id,
      roomId: ROOMS[0].id,
      cinemaId: CINEMAS[0].id,
      startsAt: '2026-12-20T17:30:00.000Z',
      endsAt: '2026-12-20T19:22:00.000Z',
      format: '2D',
      languageMode: 'subtitled',
      status: 'on_sale',
    };
    expect(filterPublicShowtimes([midnightBoundaryShow], { date: '2026-12-21' })).toEqual([
      midnightBoundaryShow,
    ]);
    expect(filterPublicShowtimes([midnightBoundaryShow], { date: '2026-12-20' })).toEqual([]);
  });

  it('filters by format 2D, 3D, and IMAX accurately', () => {
    const on2d = filterPublicShowtimes(shows, { date: '2026-12-21', format: '2D' });
    const on3d = filterPublicShowtimes(shows, { date: '2026-12-21', format: '3D' });
    const onImax = filterPublicShowtimes(shows, { date: '2026-12-21', format: 'IMAX' });

    expect(on2d).toHaveLength(12);
    expect(on3d).toHaveLength(4);
    expect(onImax).toHaveLength(8);
    expect(on2d.every((show) => show.format === '2D')).toBe(true);
    expect(on3d.every((show) => show.format === '3D')).toBe(true);
    expect(onImax.every((show) => show.format === 'IMAX')).toBe(true);
  });

  it('filters by inclusive timeFrom and timeTo windows in Vietnam time', () => {
    expect(filterPublicShowtimes(shows, { date: '2026-12-21', timeFrom: '13:30' })).toHaveLength(
      18,
    );
    expect(filterPublicShowtimes(shows, { date: '2026-12-21', timeTo: '16:45' })).toHaveLength(18);
    expect(
      filterPublicShowtimes(shows, { date: '2026-12-21', timeFrom: '13:30', timeTo: '16:45' }),
    ).toHaveLength(12);
    expect(
      filterPublicShowtimes(shows, { date: '2026-12-21', timeFrom: '16:45', timeTo: '16:45' }),
    ).toHaveLength(6);

    const vnMidnightShow = {
      id: '50000000-2026-4120-8210-000098000000',
      movieId: MOVIES[0].id,
      roomId: ROOMS[0].id,
      cinemaId: CINEMAS[0].id,
      startsAt: '2026-12-20T17:00:00.000Z',
      endsAt: '2026-12-20T18:52:00.000Z',
      format: '2D',
      languageMode: 'subtitled',
      status: 'on_sale',
    };
    expect(
      filterPublicShowtimes([vnMidnightShow], {
        date: '2026-12-21',
        timeFrom: '00:00',
        timeTo: '00:00',
      }),
    ).toEqual([vnMidnightShow]);
  });

  it('combines movieId, cinemaId, date, format, and time range filters', () => {
    const scifiMovie = MOVIES.find((movie) => movie.title === 'Biên Giới Sao Hỏa');
    const result = filterPublicShowtimes(shows, {
      movieId: scifiMovie.id,
      cinemaId: CINEMAS[0].id,
      date: '2026-12-21',
      format: 'IMAX',
      timeFrom: '10:00',
      timeTo: '17:00',
    });

    expect(result.map((show) => show.startsAt)).toEqual([
      '2026-12-21T03:00:00.000Z',
      '2026-12-21T09:45:00.000Z',
    ]);
  });

  it('treats empty, whitespace, and nullish filter values as unset and normalizes UUID case', () => {
    const emptyCheck = validateShowtimeFilters({
      movieId: '',
      cinemaId: '   ',
      date: null,
      format: undefined,
      timeFrom: '',
      timeTo: null,
    });
    expect(emptyCheck.valid).toBe(true);
    expect(filterPublicShowtimes(shows, { movieId: '', cinemaId: '  ' })).toHaveLength(166);

    const upperCinema = filterPublicShowtimes(shows, { cinemaId: CINEMAS[0].id.toUpperCase() });
    expect(upperCinema).toHaveLength(83);
  });

  it('validates invalid filter values safely and returns empty results without throwing', () => {
    const invalidInputs = [
      { movieId: 'not-a-uuid' },
      { cinemaId: '12345' },
      { date: '2026-02-30' },
      { date: '0000-01-01' },
      { date: '21-12-2026' },
      { format: '4DX' },
      { timeFrom: '25:00' },
      { timeFrom: '9:00' },
      { timeTo: '12:60' },
      { timeFrom: '20:00', timeTo: '10:00' },
      { format: 2 },
      'not-an-object',
    ];

    for (const input of invalidInputs) {
      const check = validateShowtimeFilters(input);
      expect(check.valid).toBe(false);
      expect(check.errors.length).toBeGreaterThan(0);
      expect(filterPublicShowtimes(shows, input)).toEqual([]);
    }
  });

  it('extracts Vietnam date/time parts safely and ignores invalid timestamps', () => {
    expect(getVietnamShowtimeParts('2026-12-20T17:00:00.000Z')).toEqual({
      date: '2026-12-21',
      time: '00:00',
      timestampMs: Date.parse('2026-12-20T17:00:00.000Z'),
    });
    expect(getVietnamShowtimeParts('invalid-timestamp')).toBeNull();

    const brokenShow = { ...shows[0], status: 'on_sale', startsAt: 'invalid-timestamp' };
    expect(filterPublicShowtimes([brokenShow])).toEqual([]);
  });

  it('rejects missing, non-string, blank, or timezone-less startsAt and accepts explicit offsets', () => {
    for (const invalid of [null, undefined, 0, 1700000000000, '', '   ', '2026-12-21T10:00:00']) {
      expect(getVietnamShowtimeParts(invalid)).toBeNull();
      expect(
        filterPublicShowtimes([{ ...shows[0], status: 'on_sale', startsAt: invalid }]),
      ).toEqual([]);
    }

    expect(getVietnamShowtimeParts('2026-12-21T10:00:00+07:00')).toEqual({
      date: '2026-12-21',
      time: '10:00',
      timestampMs: Date.parse('2026-12-21T03:00:00.000Z'),
    });
  });
});
