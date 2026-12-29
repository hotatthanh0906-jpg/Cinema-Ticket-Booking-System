import { describe, expect, it } from 'vitest';
import { registerShowtimePaths } from '../../src/modules/catalog/showtime.openapi.js';

const MOVIE_ID = '8b61d915-5d29-40eb-9a22-19b7a317da32';
const CINEMA_ID = 'e5649c22-5309-4d03-bcb4-31047a990d1e';

describe('registerShowtimePaths', () => {
  it('registers all six showtime operations with expected methods, paths and responses', () => {
    const operations = [];
    const registry = {
      registerPath(definition) {
        operations.push(definition);
      },
    };

    registerShowtimePaths(registry);

    expect(operations).toHaveLength(6);
    const byKey = new Map(operations.map((op) => [`${op.method.toUpperCase()} ${op.path}`, op]));
    expect([...byKey.keys()].sort()).toEqual([
      'DELETE /api/v1/showtimes/{id}',
      'GET /api/v1/showtimes',
      'GET /api/v1/showtimes/{id}',
      'PATCH /api/v1/showtimes/{id}',
      'PATCH /api/v1/showtimes/{id}/status',
      'POST /api/v1/showtimes',
    ]);

    for (const op of operations) {
      expect(op.operationId).toEqual(expect.any(String));
      expect(op.summary).toEqual(expect.any(String));
      expect(op.responses).toBeDefined();
    }

    expect(byKey.get('GET /api/v1/showtimes').responses).toHaveProperty('200');
    expect(byKey.get('GET /api/v1/showtimes/{id}').responses).toHaveProperty('200');
    expect(byKey.get('GET /api/v1/showtimes/{id}').responses).toHaveProperty('404');
    expect(byKey.get('POST /api/v1/showtimes').responses).toHaveProperty('201');
    expect(byKey.get('POST /api/v1/showtimes').responses).toHaveProperty('409');
    expect(byKey.get('POST /api/v1/showtimes').responses[409].description).toContain(
      'INVALID_STATE',
    );
    expect(byKey.get('PATCH /api/v1/showtimes/{id}').responses).toHaveProperty('200');
    expect(byKey.get('PATCH /api/v1/showtimes/{id}').responses[409].description).toContain(
      'INVALID_STATE',
    );
    expect(byKey.get('PATCH /api/v1/showtimes/{id}/status').responses).toHaveProperty('200');
    expect(byKey.get('PATCH /api/v1/showtimes/{id}/status').responses).toHaveProperty('409');
    expect(byKey.get('PATCH /api/v1/showtimes/{id}/status').responses[409].description).toContain(
      'INVALID_STATE',
    );
    expect(byKey.get('DELETE /api/v1/showtimes/{id}').responses).toHaveProperty('204');

    for (const key of ['GET /api/v1/showtimes', 'GET /api/v1/showtimes/{id}']) {
      expect(byKey.get(key).security).toEqual([{}, { BearerAuth: [] }]);
    }

    for (const key of [
      'POST /api/v1/showtimes',
      'PATCH /api/v1/showtimes/{id}',
      'PATCH /api/v1/showtimes/{id}/status',
      'DELETE /api/v1/showtimes/{id}',
    ]) {
      expect(byKey.get(key).security).toEqual([{ BearerAuth: [] }]);
    }
  });

  it('registers the GET /showtimes query schema with all six filters and validation rules', () => {
    const operations = [];
    registerShowtimePaths({
      registerPath(definition) {
        operations.push(definition);
      },
    });

    const listOp = operations.find(
      (op) => op.method.toUpperCase() === 'GET' && op.path === '/api/v1/showtimes',
    );
    const querySchema = listOp?.request?.query;
    expect(querySchema).toBeDefined();
    expect(Object.keys(querySchema.shape)).toEqual(
      expect.arrayContaining([
        'page',
        'pageSize',
        'movieId',
        'cinemaId',
        'date',
        'format',
        'timeFrom',
        'timeTo',
        'status',
        'sort',
      ]),
    );

    expect(
      querySchema.safeParse({
        movieId: MOVIE_ID,
        cinemaId: CINEMA_ID,
        date: '2026-12-20',
        format: '2D',
        timeFrom: '09:00',
        timeTo: '23:59',
        status: 'on_sale',
        sort: 'startsAt:desc',
      }),
    ).toMatchObject({
      success: true,
      data: {
        page: 1,
        pageSize: 20,
        movieId: MOVIE_ID,
        cinemaId: CINEMA_ID,
        date: '2026-12-20',
        format: '2D',
        timeFrom: '09:00',
        timeTo: '23:59',
        status: 'on_sale',
        sort: 'startsAt:desc',
      },
    });

    expect(querySchema.safeParse({ timeFrom: '14:00' }).success).toBe(true);
    expect(querySchema.safeParse({ timeTo: '23:59' }).success).toBe(true);
    expect(querySchema.safeParse({ timeFrom: '14:00', timeTo: '14:00' }).success).toBe(true);

    for (const invalidQuery of [
      { movieId: 'not-a-uuid' },
      { cinemaId: 'not-a-uuid' },
      { date: '2026-02-29' },
      { date: '0000-01-01' },
      { format: '4DX' },
      { timeFrom: '24:00' },
      { timeTo: '12:60' },
      { timeFrom: '18:00', timeTo: '17:59' },
      { unknownParam: '1' },
    ]) {
      expect(querySchema.safeParse(invalidQuery).success).toBe(false);
    }
  });
});
