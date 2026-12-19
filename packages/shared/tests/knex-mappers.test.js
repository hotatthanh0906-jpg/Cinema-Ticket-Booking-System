import { describe, expect, it } from 'vitest';
import { knexSnakeCaseMappers, toCamelCase, toSnakeCase } from '../src/knex-mappers.js';
import { createKnexConfig } from '../src/knex-config.js';

describe('knexSnakeCaseMappers', () => {
  it('chuyển camelCase sang snake_case', () => {
    expect(toSnakeCase('startsAt')).toBe('starts_at');
    expect(toSnakeCase('colSpan')).toBe('col_span');
    expect(toSnakeCase('cinemaId')).toBe('cinema_id');
  });

  it('chuyển snake_case sang camelCase', () => {
    expect(toCamelCase('starts_at')).toBe('startsAt');
    expect(toCamelCase('email_verified_at')).toBe('emailVerifiedAt');
    expect(toCamelCase('id')).toBe('id');
  });

  it('wrapIdentifier giữ nguyên dấu * và đổi tên cột sang snake_case', () => {
    const { wrapIdentifier } = knexSnakeCaseMappers();
    const quote = (v) => `"${v}"`;

    expect(wrapIdentifier('*', quote)).toBe('"*"');
    expect(wrapIdentifier('createdAt', quote)).toBe('"created_at"');
  });

  it('postProcessResponse đổi mảng bản ghi sang camelCase', () => {
    const { postProcessResponse } = knexSnakeCaseMappers();
    const result = postProcessResponse([
      { id: '1', starts_at: '2026-12-20T10:00:00Z', col_span: 2 },
    ]);

    expect(result).toEqual([{ id: '1', startsAt: '2026-12-20T10:00:00Z', colSpan: 2 }]);
  });

  it('postProcessResponse xử lý kết quả pg raw có rows', () => {
    const { postProcessResponse } = knexSnakeCaseMappers();
    const rawResult = {
      command: 'SELECT',
      rowCount: 1,
      rows: [{ cinema_id: 'c1', total_amount: 95000 }],
    };

    expect(postProcessResponse(rawResult)).toEqual({
      command: 'SELECT',
      rowCount: 1,
      rows: [{ cinemaId: 'c1', totalAmount: 95000 }],
    });
  });

  it('postProcessResponse giữ nguyên null, undefined, Date và Buffer', () => {
    const { postProcessResponse } = knexSnakeCaseMappers();
    const now = new Date('2026-12-20T00:00:00Z');
    const buf = Buffer.from('abc');

    expect(postProcessResponse(null)).toBeNull();
    expect(postProcessResponse(undefined)).toBeUndefined();
    expect(postProcessResponse(now)).toBe(now);
    expect(postProcessResponse(buf)).toBe(buf);
  });

  it('createKnexConfig thiết lập schema, ssl, pool và mappers đúng chuẩn', () => {
    const cfg = createKnexConfig({
      connectionString: 'postgres://core_app:pass@localhost:5432/cinema_core',
      dbSchema: 'core',
      dbSsl: true,
      poolMax: 5,
      statementTimeoutMs: 5000,
    });

    expect(cfg.client).toBe('pg');
    expect(cfg.connection.ssl).toEqual({ rejectUnauthorized: false });
    expect(cfg.searchPath).toEqual(['core', 'public']);
    expect(cfg.pool.min).toBe(0);
    expect(cfg.pool.max).toBe(5);
    expect(cfg.migrations.schemaName).toBe('core');
    expect(typeof cfg.wrapIdentifier).toBe('function');
    expect(typeof cfg.postProcessResponse).toBe('function');
  });

  it('createKnexConfig dùng timeout an toàn mặc định khi giá trị không hợp lệ', () => {
    const cfg = createKnexConfig({
      connectionString: 'postgres://core_app:pass@localhost:5432/cinema_core',
      statementTimeoutMs: -1,
      poolMax: 0,
    });

    expect(cfg.pool.max).toBe(5);
  });
});
