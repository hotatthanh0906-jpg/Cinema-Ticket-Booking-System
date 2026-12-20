import { randomUUID } from 'node:crypto';
import knex from 'knex';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { down, up } from '../../migrations/001_cinemas.js';

let db;
let trx;
let schema;

beforeAll(() => {
  const connection = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
  if (!connection || new URL(connection).pathname !== '/cinema_core_test') {
    throw new Error('Set TEST_DATABASE_URL to the cinema_core_test database.');
  }
  db = knex({ client: 'pg', connection });
});

beforeEach(async () => {
  trx = await db.transaction();
  // Isolate both up and down from the migrated tables, including when down runs twice.
  schema = `cinemas_test_${randomUUID().replaceAll('-', '')}`;
  await trx.schema.createSchema(schema);
  await trx.raw('SET LOCAL search_path TO ??', [schema]);
  await up(trx);
});

afterEach(async () => {
  await trx?.rollback();
});

afterAll(async () => {
  await db?.destroy();
});

it('creates the cinema columns and primary key in an empty schema', async () => {
  const columns = await trx.withSchema(schema).table('cinemas').columnInfo();
  const types = Object.entries(columns).map(([name, column]) => [name, column.type]);
  expect(Object.fromEntries(types)).toEqual({
    id: 'uuid',
    name: 'text',
    address: 'text',
    city: 'text',
    phone: 'text',
    created_at: 'timestamp with time zone',
    updated_at: 'timestamp with time zone',
  });

  const [cinema] = await trx('cinemas').insert({ name: 'Rạp A' }).returning('id');
  await expect(trx('cinemas').insert({ id: cinema.id, name: 'Rạp B' })).rejects.toMatchObject({
    code: '23505',
  });
});

it('generates a UUID and timestamps and preserves cinema contact details', async () => {
  const cinema = {
    name: `Rạp thử ${randomUUID()}`,
    address: '12 Nguyễn Huệ',
    city: 'TP.HCM',
    phone: '02800000000',
  };
  const [row] = await trx('cinemas').insert(cinema).returning('*');

  expect(row).toMatchObject(cinema);
  expect(row.id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i);
  expect(row.created_at).toBeInstanceOf(Date);
  expect(row.updated_at).toBeInstanceOf(Date);
});

it('rejects a duplicate cinema name', async () => {
  const name = `Rạp thử ${randomUUID()}`;
  await trx('cinemas').insert({ name });
  await expect(trx('cinemas').insert({ name })).rejects.toMatchObject({ code: '23505' });
});

it.each(['name', 'created_at', 'updated_at'])('rejects explicit NULL for %s', async (column) => {
  await expect(trx('cinemas').insert({ name: 'Rạp A', [column]: null })).rejects.toMatchObject({
    code: '23502',
    column,
  });
});

it('drops cinemas safely even if the table is already absent and supports reapplying up', async () => {
  const hasCinemas = () => trx.schema.withSchema(schema).hasTable('cinemas');
  await down(trx);
  expect(await hasCinemas()).toBe(false);
  await down(trx);
  await up(trx);
  expect(await hasCinemas()).toBe(true);
});
