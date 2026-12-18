import { randomUUID } from 'node:crypto';
import knex from 'knex';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';

let db;
let trx;

beforeAll(() => {
  const connection = process.env.DATABASE_URL;
  if (!connection || new URL(connection).pathname !== '/cinema_core_test') {
    throw new Error('Set DATABASE_URL to the migrated cinema_core_test database.');
  }
  db = knex({ client: 'pg', connection });
});

beforeEach(async () => {
  trx = await db.transaction();
});

afterEach(async () => {
  await trx?.rollback();
});

afterAll(async () => {
  await db?.destroy();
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
