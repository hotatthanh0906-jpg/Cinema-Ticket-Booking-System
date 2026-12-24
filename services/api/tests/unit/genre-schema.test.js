import { describe, expect, it } from 'vitest';
import {
  createGenreSchema,
  updateGenreSchema,
  genreListQuerySchema,
  genreSchema,
  idParamsSchema,
} from '../../src/modules/catalog/schema.js';

const ID = '59df75df-38f5-4841-984d-5ba3303bfc7d';

describe('genre bodies', () => {
  it('trims the name and preserves Vietnamese accents on create and rename', () => {
    const input = { name: '  Khoa học viễn tưởng  ' };
    const expected = { name: 'Khoa học viễn tưởng' };
    expect(createGenreSchema.parse(input)).toEqual(expected);
    expect(updateGenreSchema.parse(input)).toEqual(expected);
  });

  it.each([
    {},
    { name: '' },
    { name: '   ' },
    { name: null },
    { name: 123 },
    { name: 'Hài', id: ID },
    { name: 'Hài', movies: [] },
  ])('rejects an invalid create or update %j', (body) => {
    expect(createGenreSchema.safeParse(body).success).toBe(false);
    expect(updateGenreSchema.safeParse(body).success).toBe(false);
  });

  it('returns a Vietnamese validation message tied to name', () => {
    const result = updateGenreSchema.safeParse({ name: ' ' });
    expect(result.error.issues[0]).toMatchObject({
      path: ['name'],
      message: 'Tên thể loại không được để trống.',
    });
  });

  it('requires an ID in the public genre response and excludes database fields', () => {
    const row = { id: ID, name: 'Tình cảm' };
    expect(genreSchema.parse(row)).toEqual(row);
    expect(genreSchema.safeParse({ name: row.name }).success).toBe(false);
    expect(genreSchema.safeParse({ ...row, created_at: '2026-12-01' }).success).toBe(false);
  });
});

describe('genre requests', () => {
  it('checks the UUID route parameter', () => {
    expect(idParamsSchema.parse({ id: ID })).toEqual({ id: ID });
    expect(idParamsSchema.safeParse({ id: '123' }).success).toBe(false);
    expect(idParamsSchema.safeParse({ genreId: ID }).success).toBe(false);
  });

  it('defaults to page 1 with 20 genres and accepts up to 100', () => {
    expect(genreListQuerySchema.parse({})).toEqual({ page: 1, pageSize: 20 });
    expect(genreListQuerySchema.parse({ page: '2', pageSize: '100' })).toEqual({
      page: 2,
      pageSize: 100,
    });
  });

  it.each([{ page: '0' }, { pageSize: '101' }, { page: '1.5' }, { status: 'ended' }])(
    'rejects invalid or unknown query parameters %j',
    (query) => {
      expect(genreListQuerySchema.safeParse(query).success).toBe(false);
    },
  );
});
