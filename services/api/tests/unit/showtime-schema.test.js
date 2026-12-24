import { describe, expect, it } from 'vitest';
import {
  createShowtimeSchema,
  updateShowtimeSchema,
  showtimeStatusPatchSchema,
  showtimeListQuerySchema,
  showtimeSchema,
  showtimeDetailSchema,
} from '../../src/modules/catalog/schema.js';

const MOVIE_ID = '8b61d915-5d29-40eb-9a22-19b7a317da32';
const ROOM_ID = '59df75df-38f5-4841-984d-5ba3303bfc7d';
const CINEMA_ID = 'e5649c22-5309-4d03-bcb4-31047a990d1e';
const SHOWTIME_ID = '80f76db4-2949-488e-85ac-38dc131b4252';

const VALID_CREATE = {
  movieId: MOVIE_ID,
  roomId: ROOM_ID,
  startsAt: '2026-12-20T13:30:00Z',
  format: '2D',
  languageMode: 'subtitled',
};

describe('createShowtimeSchema', () => {
  it('accepts valid payloads with Z, timezone offset, fractional seconds, and leap day', () => {
    expect(createShowtimeSchema.parse(VALID_CREATE)).toEqual(VALID_CREATE);
    expect(
      createShowtimeSchema.parse({
        ...VALID_CREATE,
        startsAt: '2026-12-20T20:30:00+07:00',
        format: 'IMAX',
        languageMode: 'dubbed',
      }),
    ).toEqual({
      ...VALID_CREATE,
      startsAt: '2026-12-20T20:30:00+07:00',
      format: 'IMAX',
      languageMode: 'dubbed',
    });
    expect(
      createShowtimeSchema.parse({
        ...VALID_CREATE,
        startsAt: '2028-02-29T09:15:30.250-05:30',
        format: '3D',
      }).startsAt,
    ).toBe('2028-02-29T09:15:30.250-05:30');
  });

  it('normalizes uppercase UUIDs to lowercase', () => {
    const parsed = createShowtimeSchema.parse({
      ...VALID_CREATE,
      movieId: MOVIE_ID.toUpperCase(),
      roomId: ROOM_ID.toUpperCase(),
    });
    expect(parsed.movieId).toBe(MOVIE_ID);
    expect(parsed.roomId).toBe(ROOM_ID);
  });

  it.each(Object.keys(VALID_CREATE))('requires %s on create', (field) => {
    const result = createShowtimeSchema.safeParse({ ...VALID_CREATE, [field]: undefined });
    expect(result.success).toBe(false);
    expect(result.error.issues[0].path).toEqual([field]);
  });

  it.each([
    '2026-12-20',
    '2026-12-20T13:30:00',
    '2026-12-20T13:30Z',
    '2026-12-20T13:30+07:00',
    '2026-12-20 13:30:00Z',
    '2026-02-29T13:30:00Z',
    '2026-04-31T13:30:00Z',
    '0000-01-01T00:00:00Z',
    '2026-12-20T24:00:00Z',
    '2026-12-20T13:60:00Z',
    '2026-12-20T13:30:00+25:00',
    '2026-12-20T13:30:00-24:00',
    '2026-12-20T13:30:00+07:60',
    '2026-12-20T13:30:00+16:00',
  ])('rejects malformed startsAt %s', (startsAt) => {
    expect(createShowtimeSchema.safeParse({ ...VALID_CREATE, startsAt }).success).toBe(false);
    expect(updateShowtimeSchema.safeParse({ startsAt }).success).toBe(false);
  });

  it.each([
    '0001-01-01T00:30:00+01:00',
    '0001-01-01T06:59:59+07:00',
    '9999-12-31T23:30:00-01:00',
    '9999-12-31T20:00:00-05:00',
  ])('rejects offset startsAt %s normalizing to UTC year 0000 or 10000', (startsAt) => {
    expect(createShowtimeSchema.safeParse({ ...VALID_CREATE, startsAt }).success).toBe(false);
    expect(updateShowtimeSchema.safeParse({ startsAt }).success).toBe(false);
  });

  it.each([
    { movieId: 'not-a-uuid' },
    { roomId: '12345' },
    { format: '4DX' },
    { languageMode: 'original' },
    { id: SHOWTIME_ID },
    { status: 'draft' },
    { cinemaId: CINEMA_ID },
    { endsAt: '2026-12-20T15:30:00Z' },
    { blockedUntil: '2026-12-20T15:45:00Z' },
    { createdBy: MOVIE_ID },
  ])('rejects invalid or unknown field %j on create and update', (fields) => {
    expect(createShowtimeSchema.safeParse({ ...VALID_CREATE, ...fields }).success).toBe(false);
    expect(updateShowtimeSchema.safeParse(fields).success).toBe(false);
  });
});

describe('updateShowtimeSchema', () => {
  it('accepts partial updates with one or more editable fields', () => {
    expect(updateShowtimeSchema.parse({ format: '3D' })).toEqual({ format: '3D' });
    expect(
      updateShowtimeSchema.parse({
        startsAt: '2026-12-21T14:00:00+07:00',
        languageMode: 'dubbed',
      }),
    ).toEqual({
      startsAt: '2026-12-21T14:00:00+07:00',
      languageMode: 'dubbed',
    });
  });

  it.each([{}, { format: undefined }, { startsAt: null }, { roomId: null }])(
    'rejects empty or null-clearing patch %j',
    (body) => {
      expect(updateShowtimeSchema.safeParse(body).success).toBe(false);
    },
  );
});

describe('showtimeStatusPatchSchema', () => {
  it.each(['on_sale', 'cancelled'])('accepts target status %s', (status) => {
    expect(showtimeStatusPatchSchema.parse({ status })).toEqual({ status });
  });

  it.each([
    {},
    { status: 'draft' },
    { status: 'started' },
    { status: 'completed' },
    { status: 'on_sale', extra: true },
  ])('rejects invalid status patch %j', (body) => {
    expect(showtimeStatusPatchSchema.safeParse(body).success).toBe(false);
  });
});

describe('showtimeListQuerySchema', () => {
  it('applies pagination defaults without forcing status or sort', () => {
    expect(showtimeListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
  });

  it.each(['draft', 'on_sale', 'started', 'completed', 'cancelled'])(
    'accepts status filter %s with pagination and sort',
    (status) => {
      expect(
        showtimeListQuerySchema.parse({
          page: '2',
          pageSize: '50',
          status,
          sort: 'startsAt:desc',
        }),
      ).toEqual({
        page: 2,
        pageSize: 50,
        status,
        sort: 'startsAt:desc',
      });
    },
  );

  it('accepts all six showtime filters combined with pagination, status, and sort', () => {
    expect(
      showtimeListQuerySchema.parse({
        page: '2',
        pageSize: '25',
        movieId: MOVIE_ID,
        cinemaId: CINEMA_ID,
        date: '2026-12-20',
        format: 'IMAX',
        timeFrom: '09:00',
        timeTo: '23:59',
        status: 'on_sale',
        sort: 'startsAt:asc',
      }),
    ).toEqual({
      page: 2,
      pageSize: 25,
      movieId: MOVIE_ID,
      cinemaId: CINEMA_ID,
      date: '2026-12-20',
      format: 'IMAX',
      timeFrom: '09:00',
      timeTo: '23:59',
      status: 'on_sale',
      sort: 'startsAt:asc',
    });
  });

  it.each(['2D', '3D', 'IMAX'])('accepts format filter %s', (format) => {
    expect(showtimeListQuerySchema.parse({ format })).toEqual({
      page: 1,
      pageSize: 20,
      format,
    });
  });

  it.each(['2026-12-20', '2028-02-29', '2000-02-29', '0001-01-01', '9999-12-31'])(
    'accepts valid calendar date %s with positive year',
    (date) => {
      expect(showtimeListQuerySchema.parse({ date })).toEqual({
        page: 1,
        pageSize: 20,
        date,
      });
    },
  );

  it.each([
    { timeFrom: '00:00' },
    { timeFrom: '09:30' },
    { timeTo: '23:59' },
    { timeTo: '00:00' },
    { timeFrom: '14:30', timeTo: '14:30' },
    { timeFrom: '00:00', timeTo: '00:00' },
    { timeFrom: '23:59', timeTo: '23:59' },
    { timeFrom: '08:15', timeTo: '22:45' },
  ])('accepts valid time filter %j', (query) => {
    expect(showtimeListQuerySchema.parse(query)).toEqual({
      page: 1,
      pageSize: 20,
      ...query,
    });
  });

  it.each([
    { status: 'active' },
    { sort: 'startsAt' },
    { sort: 'starts_at:asc' },
    { sort: 'endsAt:asc' },
    { page: '0' },
    { pageSize: '101' },
    { movieId: 'not-a-uuid' },
    { movieId: '' },
    { cinemaId: '12345' },
    { cinemaId: '' },
    { format: '4DX' },
    { format: '2d' },
    { date: '0000-01-01' },
    { date: '-2026-12-20' },
    { date: '2026-02-29' },
    { date: '2100-02-29' },
    { date: '2026-04-31' },
    { date: '2026-13-01' },
    { date: '2026-00-10' },
    { date: '2026-01-00' },
    { date: '2026-1-5' },
    { date: '20-12-2026' },
    { date: '2026/12/20' },
    { date: '2026-12-20T00:00:00Z' },
    { date: '' },
    { timeFrom: '9:00' },
    { timeFrom: '09:5' },
    { timeFrom: '24:00' },
    { timeFrom: '25:00' },
    { timeFrom: '12:60' },
    { timeFrom: '09:00:00' },
    { timeFrom: '09:00Z' },
    { timeFrom: ' 09:00' },
    { timeFrom: '' },
    { timeTo: '9:00' },
    { timeTo: '24:00' },
    { timeTo: '23:60' },
    { timeTo: '23:59:59' },
    { timeTo: '23:59+07:00' },
    { timeTo: '' },
    { timeFrom: '18:01', timeTo: '18:00' },
    { timeFrom: '23:59', timeTo: '00:00' },
    { roomId: ROOM_ID },
  ])('rejects invalid query %j', (query) => {
    expect(showtimeListQuerySchema.safeParse(query).success).toBe(false);
  });
});

describe('showtime DTO schemas', () => {
  const BASE = {
    id: SHOWTIME_ID,
    movieId: MOVIE_ID,
    roomId: ROOM_ID,
    cinemaId: CINEMA_ID,
    startsAt: '2026-12-20T13:30:00Z',
    endsAt: '2026-12-20T15:22:00Z',
    format: '2D',
    languageMode: 'subtitled',
    status: 'draft',
  };

  it('validates base and detail DTOs and rejects internal fields', () => {
    expect(showtimeSchema.parse(BASE)).toEqual(BASE);
    const detail = {
      ...BASE,
      movie: { id: MOVIE_ID, title: 'Mùa Hè Trên Phố Cổ' },
      cinema: { id: CINEMA_ID, name: 'CGV Vincom' },
      room: { id: ROOM_ID, name: 'Phòng 1' },
      minPrice: null,
    };
    expect(showtimeDetailSchema.parse(detail)).toEqual(detail);
    expect(showtimeDetailSchema.parse({ ...detail, minPrice: 95000 }).minPrice).toBe(95000);
    expect(
      showtimeSchema.safeParse({ ...BASE, blockedUntil: '2026-12-20T15:37:00Z' }).success,
    ).toBe(false);
    expect(showtimeSchema.safeParse({ ...BASE, createdBy: MOVIE_ID }).success).toBe(false);
    expect(showtimeDetailSchema.safeParse({ ...detail, minPrice: 95000.5 }).success).toBe(false);
    expect(showtimeDetailSchema.safeParse({ ...detail, minPrice: 0 }).success).toBe(false);
    expect(showtimeDetailSchema.safeParse({ ...detail, minPrice: -1 }).success).toBe(false);
  });
});
