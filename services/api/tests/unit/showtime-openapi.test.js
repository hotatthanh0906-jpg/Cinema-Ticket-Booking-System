import { describe, expect, it } from 'vitest';
import { registerShowtimePaths } from '../../src/modules/catalog/showtime.openapi.js';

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
    expect(byKey.get('PATCH /api/v1/showtimes/{id}').responses).toHaveProperty('200');
    expect(byKey.get('PATCH /api/v1/showtimes/{id}/status').responses).toHaveProperty('200');
    expect(byKey.get('PATCH /api/v1/showtimes/{id}/status').responses).toHaveProperty('409');
    expect(byKey.get('DELETE /api/v1/showtimes/{id}').responses).toHaveProperty('204');

    for (const key of [
      'POST /api/v1/showtimes',
      'PATCH /api/v1/showtimes/{id}',
      'PATCH /api/v1/showtimes/{id}/status',
      'DELETE /api/v1/showtimes/{id}',
    ]) {
      expect(byKey.get(key).security).toBeDefined();
    }
  });
});
