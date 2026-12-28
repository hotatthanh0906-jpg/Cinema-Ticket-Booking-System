import { describe, expect, it, vi } from 'vitest';
import { createKnexConfig } from '../src/knex-config.js';

const connectionString = 'postgres://test_only:fake@localhost/test_only';

describe('createKnexConfig', () => {
  it('keeps the service schema, migration and seed directories', () => {
    const config = createKnexConfig({
      connectionString,
      dbSchema: 'core',
      migrationsDir: './test-migrations',
      seedsDir: './test-seeds',
    });
    expect(config.searchPath).toEqual(['core', 'public']);
    expect(config.migrations).toEqual({
      directory: './test-migrations',
      tableName: 'knex_migrations',
      schemaName: 'core',
    });
    expect(config.seeds).toEqual({ directory: './test-seeds' });
  });

  it('defaults to public, a bounded pool and no seed directory', () => {
    const config = createKnexConfig({ connectionString });
    expect(config.searchPath).toEqual(['public', 'public']);
    expect(config.pool).toMatchObject({ min: 0, max: 5 });
    expect(config).not.toHaveProperty('seeds');
    expect(config.connection).toEqual({ connectionString, ssl: false });
  });

  it('enables the configured TLS connection option', () => {
    expect(createKnexConfig({ connectionString, dbSsl: true }).connection.ssl).toEqual({
      rejectUnauthorized: false,
    });
  });

  it.each([0, -1, 1.5, NaN, '10'])('falls back for invalid pool size %j', (poolMax) => {
    expect(createKnexConfig({ connectionString, poolMax }).pool.max).toBe(5);
  });

  it('uses a configured positive integer pool size', () => {
    expect(createKnexConfig({ connectionString, poolMax: 2 }).pool.max).toBe(2);
  });

  it.each([0, -1, 1.5, NaN, '5000; SELECT 1'])(
    'bounds invalid timeout %j',
    (statementTimeoutMs) => {
      const config = createKnexConfig({ connectionString, statementTimeoutMs });
      const done = vi.fn();
      const conn = { query: vi.fn((_sql, callback) => callback(null)) };
      config.pool.afterCreate(conn, done);
      expect(conn.query).toHaveBeenCalledWith(
        'SET statement_timeout = 5000;',
        expect.any(Function),
      );
      expect(done).toHaveBeenCalledExactlyOnceWith(null, conn);
    },
  );

  it('propagates a setup failure instead of accepting an unconfigured connection', () => {
    const failure = new Error('test-only setup error');
    const done = vi.fn();
    const conn = { query: vi.fn((_sql, callback) => callback(failure)) };
    createKnexConfig({ connectionString, statementTimeoutMs: 1234 }).pool.afterCreate(conn, done);
    expect(conn.query).toHaveBeenCalledWith('SET statement_timeout = 1234;', expect.any(Function));
    expect(done).toHaveBeenCalledExactlyOnceWith(failure, conn);
  });
});
