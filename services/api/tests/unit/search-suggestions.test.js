import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createMovieController } from '../../src/modules/catalog/movie.controller.js';
import { registerMoviePaths } from '../../src/modules/catalog/movie.openapi.js';
import { createMovieRepository } from '../../src/modules/catalog/movie.repository.js';
import { createMovieService } from '../../src/modules/catalog/movie.service.js';
import { suggestionQuerySchema } from '../../src/modules/catalog/schema.js';
import { TestAppError } from '../helpers/test-app-error.js';

const FIRST_ID = '5411f2a3-5335-4b08-8b61-e6c634d2345f';
const SECOND_ID = '8b61d915-5d29-40eb-9a22-19b7a317da32';

describe('movie search suggestions service and controller', () => {
  let repository;
  let service;

  beforeEach(() => {
    repository = {
      suggest: vi.fn(),
    };
    service = createMovieService(repository, TestAppError);
  });

  it('normalizes accents, đ, casing and whitespace without mutating the query', async () => {
    const query = { q: '  ĐẠI   NÁO  ' };
    const rows = [
      { id: FIRST_ID, title: 'Đại Náo Phố Ăn Vặt', posterUrl: '/posters/dai-nao.jpg' },
      { id: SECOND_ID, title: 'Đại Náo 2', posterUrl: null },
    ];
    repository.suggest.mockResolvedValue(rows);

    await expect(service.suggest(query)).resolves.toEqual(rows);
    expect(repository.suggest).toHaveBeenCalledWith('dai nao');
    expect(query).toEqual({ q: '  ĐẠI   NÁO  ' });
  });

  it('returns an empty list when repository finds no matches', async () => {
    repository.suggest.mockResolvedValue([]);
    await expect(service.suggest({ q: 'khong ton tai' })).resolves.toEqual([]);
  });

  it('wraps suggestions in { data } without pagination metadata in controller', async () => {
    const rows = [{ id: FIRST_ID, title: 'Đêm Trắng', posterUrl: null }];
    const mockService = { suggest: vi.fn().mockResolvedValue(rows) };
    const controller = createMovieController(mockService);
    const res = {
      locals: { validated: { query: { q: 'dem' } } },
      json: vi.fn(),
    };

    await controller.suggest({}, res);

    expect(mockService.suggest).toHaveBeenCalledWith({ q: 'dem' });
    expect(res.json).toHaveBeenCalledWith({ data: rows });
  });
});

describe('movie search suggestions repository query', () => {
  it('escapes LIKE wildcards, orders by title_search then id, caps at 8 and selects exact columns', async () => {
    const rows = [{ id: FIRST_ID, title: '100%_\\', posterUrl: null }];
    const builder = {
      where: vi.fn().mockReturnThis(),
      orderBy: vi.fn().mockReturnThis(),
      limit: vi.fn().mockReturnThis(),
      select: vi.fn().mockResolvedValue(rows),
    };
    const db = vi.fn().mockReturnValue(builder);
    const repository = createMovieRepository(db);

    await expect(repository.suggest('100%_\\')).resolves.toEqual(rows);
    expect(db).toHaveBeenCalledWith('movies');
    expect(builder.where).toHaveBeenCalledWith('title_search', 'like', '%100\\%\\_\\\\%');
    expect(builder.orderBy).toHaveBeenNthCalledWith(1, 'title_search', 'asc');
    expect(builder.orderBy).toHaveBeenNthCalledWith(2, 'id', 'asc');
    expect(builder.limit).toHaveBeenCalledWith(8);
    expect(builder.select).toHaveBeenCalledWith('id', 'title', 'poster_url');
  });
});

describe('suggestionQuerySchema contract', () => {
  it.each([
    ['  Đêm Trắng  ', 'Đêm Trắng'],
    ['  đê  ', 'đê'],
    ['100%_\\', '100%_\\'],
  ])('accepts %j and outputs trimmed original %j', (q, expected) => {
    expect(suggestionQuerySchema.parse({ q })).toEqual({ q: expected });
  });

  it.each([
    {},
    { q: '' },
    { q: '   ' },
    { q: 'a' },
    { q: ' đ ' },
    { q: 'a\u0301' },
    { q: 'ab\0cd' },
    { q: ['ab', 'cd'] },
    { q: 'ab', page: '1' },
    { q: 'ab', limit: '8' },
  ])('rejects invalid query %j', (query) => {
    expect(suggestionQuerySchema.safeParse(query).success).toBe(false);
  });
});

describe('registerMoviePaths search suggestions OpenAPI contract', () => {
  it('registers GET /api/v1/search/suggestions with public security, query schema and capped response', () => {
    const operations = [];
    const registry = {
      registerPath(definition) {
        operations.push(definition);
      },
    };

    registerMoviePaths(registry);

    const op = operations.find(
      (entry) => entry.method === 'get' && entry.path === '/api/v1/search/suggestions',
    );
    expect(op).toBeDefined();
    expect(op.security).toEqual([]);
    expect(op.operationId).toBe('suggestMovies');
    expect(op.summary).toEqual(expect.any(String));
    expect(op.request.query).toBe(suggestionQuerySchema);
    expect(op.responses).toHaveProperty('200');
    expect(op.responses).toHaveProperty('422');

    const responseSchema = op.responses[200].content['application/json'].schema;
    expect(
      responseSchema.parse({
        data: [
          { id: FIRST_ID, title: 'Đêm Trắng', posterUrl: '/posters/night.jpg' },
          { id: SECOND_ID, title: 'Ngày Mới', posterUrl: null },
        ],
      }),
    ).toEqual({
      data: [
        { id: FIRST_ID, title: 'Đêm Trắng', posterUrl: '/posters/night.jpg' },
        { id: SECOND_ID, title: 'Ngày Mới', posterUrl: null },
      ],
    });
    expect(responseSchema.parse({ data: [] })).toEqual({ data: [] });

    const nineItems = Array.from({ length: 9 }, (_, index) => ({
      id: FIRST_ID,
      title: `Movie ${index}`,
      posterUrl: null,
    }));
    expect(responseSchema.safeParse({ data: nineItems }).success).toBe(false);
    expect(
      responseSchema.safeParse({ data: [{ id: FIRST_ID, title: 'Thiếu poster' }] }).success,
    ).toBe(false);
  });
});
