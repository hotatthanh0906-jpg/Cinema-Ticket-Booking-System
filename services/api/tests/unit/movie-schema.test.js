import { describe, expect, it } from 'vitest';
import {
  createMovieSchema,
  updateMovieSchema,
  movieListQuerySchema,
  movieSchema,
  idParamsSchema,
} from '../../src/modules/catalog/schema.js';

const ID = '8b61d915-5d29-40eb-9a22-19b7a317da32';
const GENRE_ID = '59df75df-38f5-4841-984d-5ba3303bfc7d';
const MOVIE = {
  title: 'Mùa Hè Trên Phố Cổ',
  durationMinutes: 112,
  ageRating: 'T13',
  status: 'now_showing',
  genreIds: [GENRE_ID],
};
const OPTIONAL = {
  originalTitle: 'Summer in the Old Quarter',
  synopsis: 'Một mùa hè ở Hà Nội.',
  releaseDate: '2028-02-29',
  posterUrl: '/posters/mua-he.jpg',
  trailerUrl: 'https://example.test/trailer?id=123',
};

describe('movie creation', () => {
  it('accepts just the required fields and keeps the original display title', () => {
    expect(createMovieSchema.parse({ ...MOVIE, title: `  ${MOVIE.title}  ` })).toEqual(MOVIE);
  });

  it('accepts a leap day, a repository poster and a web trailer', () => {
    const input = { ...MOVIE, ...OPTIONAL };
    expect(createMovieSchema.parse(input)).toEqual(input);
  });

  it.each(Object.keys(MOVIE))('requires %s on create', (field) => {
    const result = createMovieSchema.safeParse({ ...MOVIE, [field]: undefined });
    expect(result.success).toBe(false);
    expect(result.error.issues[0].path).toEqual([field]);
  });

  it.each(['P', 'K', 'T13', 'T16', 'T18'])('accepts rating %s', (ageRating) => {
    expect(createMovieSchema.parse({ ...MOVIE, ageRating }).ageRating).toBe(ageRating);
  });

  it.each(['coming_soon', 'now_showing', 'ended'])(
    'accepts status %s for writes and filters',
    (status) => {
      expect(createMovieSchema.parse({ ...MOVIE, status }).status).toBe(status);
      expect(movieListQuerySchema.parse({ status }).status).toBe(status);
    },
  );

  it('allows more than two distinct genres and normalizes UUID case', () => {
    const ids = [
      GENRE_ID,
      'e5649c22-5309-4d03-bcb4-31047a990d1e',
      '80f76db4-2949-488e-85ac-38dc131b4252',
    ];
    const result = createMovieSchema.parse({
      ...MOVIE,
      genreIds: ids.map((id) => id.toUpperCase()),
    });
    expect(result.genreIds).toEqual(ids);
  });
});

describe('movie write validation', () => {
  it.each([
    { title: ' ' },
    { status: 'draft' },
    { ageRating: 'T12' },
    { durationMinutes: '112' },
    { durationMinutes: 0 },
    { durationMinutes: -1 },
    { durationMinutes: 2.5 },
    { durationMinutes: 2_147_483_648 },
    { genreIds: [] },
    { genreIds: ['invalid'] },
    { genreIds: GENRE_ID },
    { releaseDate: '2026-02-29' },
    { releaseDate: '2026-04-31' },
    { releaseDate: '0000-01-01' },
    { releaseDate: '30/12/2026' },
    { releaseDate: '2026-12-30T00:00:00Z' },
    { posterUrl: '//example.test/a.png' },
    { posterUrl: '/\\example.test/a.png' },
    { posterUrl: 'data:image/png;base64,AA' },
    { trailerUrl: 'javascript:void(0)' },
    { trailerUrl: 'https:///example.test' },
    { trailerUrl: 'https://example.test/a b' },
    { id: ID },
    { titleSearch: 'fake' },
    { title_search: 'fake' },
    { genres: [] },
  ])('rejects %j on both create and update', (fields) => {
    expect(createMovieSchema.safeParse({ ...MOVIE, ...fields }).success).toBe(false);
    expect(updateMovieSchema.safeParse(fields).success).toBe(false);
  });

  it.each([GENRE_ID, GENRE_ID.toUpperCase()])('points to the repeated genre ID %s', (duplicate) => {
    const fields = { genreIds: [GENRE_ID, duplicate] };
    const result = createMovieSchema.safeParse({ ...MOVIE, ...fields });
    expect(result.success).toBe(false);
    expect(result.error.issues[0]).toMatchObject({
      path: ['genreIds', 1],
      message: 'Mã thể loại bị trùng.',
    });
    expect(updateMovieSchema.safeParse(fields).success).toBe(false);
  });
});

describe('movie updates', () => {
  it('preserves omitted fields including genreIds and status', () => {
    expect(updateMovieSchema.parse({ title: '  Tên mới ' })).toEqual({ title: 'Tên mới' });
  });

  it('accepts a genre-only update', () => {
    expect(updateMovieSchema.parse({ genreIds: [GENRE_ID] })).toEqual({ genreIds: [GENRE_ID] });
  });

  it.each([{}, { title: undefined }, { synopsis: undefined }])(
    'rejects an empty patch %j',
    (body) => {
      expect(updateMovieSchema.safeParse(body).success).toBe(false);
    },
  );

  it.each(Object.keys(OPTIONAL))('clears %s only with explicit null', (field) => {
    expect(updateMovieSchema.parse({ [field]: null })).toEqual({ [field]: null });
    expect(updateMovieSchema.safeParse({ [field]: '' }).success).toBe(false);
    expect(updateMovieSchema.safeParse({ [field]: '   ' }).success).toBe(false);
  });

  it.each(Object.keys(MOVIE))('does not clear required field %s', (field) => {
    expect(updateMovieSchema.safeParse({ [field]: null }).success).toBe(false);
  });

  it('allows external poster URLs', () => {
    const posterUrl = 'https://placehold.co/400x600?text=Mua%20He';
    expect(updateMovieSchema.parse({ posterUrl })).toEqual({ posterUrl });
  });
});

describe('movie reads', () => {
  it('accepts an ID route and rejects an invalid ID', () => {
    expect(idParamsSchema.parse({ id: ID })).toEqual({ id: ID });
    expect(idParamsSchema.safeParse({ id: 'abc' }).success).toBe(false);
  });

  it('does not add a default status filter', () => {
    expect(movieListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
  });

  it.each([
    [' Đ ', 'Đ'],
    [' a ', 'a'],
  ])(
    'allows single-character movie search %j without applying the suggestions limit',
    (raw, trimmed) => {
      expect(movieListQuerySchema.parse({ q: raw }).q).toBe(trimmed);
    },
  );

  it.each(['releaseDate:asc', 'releaseDate:desc', 'title:asc', 'title:desc'])(
    'combines filters and pagination with %s',
    (sort) => {
      const query = { q: 'Mùa Hè', genreId: GENRE_ID, status: 'now_showing', sort };
      expect(movieListQuerySchema.parse({ ...query, page: '2', pageSize: '100' })).toEqual({
        ...query,
        page: 2,
        pageSize: 100,
      });
    },
  );

  it.each([
    { q: '' },
    { q: ' ' },
    { q: '\u0301' },
    { q: ' \u0301 \u0300 ' },
    { q: '\0' },
    { q: 'a\0' },
    { q: ['A', 'B'] },
    { genreId: '123' },
    { status: 'draft' },
    { sort: 'title' },
    { sort: 'release_date:asc' },
    { sort: 'title:desc,id:asc' },
    { pageSize: '101' },
    { page: '0' },
    { page: '1e2' },
    { pageSize: ['20'] },
    { limit: '20' },
  ])('rejects query %j', (query) => {
    expect(movieListQuerySchema.safeParse(query).success).toBe(false);
  });

  it('exposes genres in list items and detail, without internal search keys or write-only IDs', () => {
    const row = {
      id: ID,
      title: MOVIE.title,
      durationMinutes: 112,
      status: 'now_showing',
      ageRating: 'T13',
      genres: [{ id: GENRE_ID, name: 'Gia đình' }],
      releaseDate: null,
    };
    expect(movieSchema.parse(row)).toEqual(row);
    expect(movieSchema.safeParse({ ...row, genres: undefined }).success).toBe(false);
    expect(movieSchema.safeParse({ ...row, genres: [] }).success).toBe(false);
    expect(movieSchema.safeParse({ ...row, genres: [GENRE_ID] }).success).toBe(false);
    expect(movieSchema.safeParse({ ...row, genreIds: [GENRE_ID] }).success).toBe(false);
    expect(movieSchema.safeParse({ ...row, titleSearch: 'hidden' }).success).toBe(false);
  });
});
