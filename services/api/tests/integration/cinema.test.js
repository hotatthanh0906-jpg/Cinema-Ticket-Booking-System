import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it } from 'vitest';
import { catalogApp } from '../helpers/catalog-app.js';
import { createCatalogTestDb } from '../helpers/catalog-test-db.js';

const PATH = '/api/v1/cinemas';
let db;
let trx;
let guest;
let admin;

function cinema() {
  return { name: `Rạp ${randomUUID()}`, address: '12 Nguyễn Huệ', city: 'TP.HCM' };
}

async function insertCinema() {
  const [row] = await trx('cinemas')
    .insert(cinema())
    .returning(['id', 'name', 'address', 'city', 'phone']);
  return row;
}

function expectError(response, status, code) {
  expect(response.status).toBe(status);
  expect(response.body.error).toMatchObject({
    code,
    message: expect.any(String),
    details: expect.any(Array),
    requestId: expect.any(String),
  });
  expect(response.body.error.requestId).toBe(response.headers['x-request-id']);
}

beforeAll(() => {
  db = createCatalogTestDb();
});

beforeEach(async () => {
  trx = await db.transaction();
  guest = request(catalogApp(trx));
  admin = request(catalogApp(trx, 'admin'));
});

afterEach(async () => {
  await trx?.rollback();
});

afterAll(async () => {
  await db?.destroy();
});

it('paginates the public list with a stable order for identical cities', async () => {
  // Isolate totals from any pre-existing fixtures in the test database.
  await trx.raw('CREATE TEMP TABLE cinemas (LIKE cinemas INCLUDING ALL)');
  const rows = await trx('cinemas').insert([cinema(), cinema(), cinema()]).returning('id');
  const ids = rows.map(({ id }) => id).sort();
  const result = await guest
    .get(PATH)
    .query({ page: 2, pageSize: 2, sort: 'city:asc' })
    .expect(200);
  expect(result.body.meta).toEqual({ page: 2, pageSize: 2, total: 3, totalPages: 2 });
  expect(result.body.data.map(({ id }) => id)).toEqual(ids.slice(2));
  const beyond = await guest.get(PATH).query({ page: 4, pageSize: 2 }).expect(200);
  expect(beyond.body).toEqual({
    data: [],
    meta: { page: 4, pageSize: 2, total: 3, totalPages: 2 },
  });
});

it('rejects unknown sort columns before the list query', async () => {
  expectError(await guest.get(PATH).query({ sort: 'phone:asc' }), 422, 'VALIDATION_ERROR');
});

it('returns only public cinema fields to guests', async () => {
  const row = await insertCinema();
  await guest.get(`${PATH}/${row.id}`).expect(200, { data: row });
});

it('rejects malformed IDs before querying PostgreSQL', async () => {
  expectError(await guest.get(`${PATH}/bad-id`), 422, 'VALIDATION_ERROR');
});

it('creates a cinema, returns Location and makes it readable', async () => {
  const input = cinema();
  const response = await admin
    .post(PATH)
    .send({ ...input, name: ` ${input.name} ` })
    .expect(201);
  const { data } = response.body;
  expect(data).toEqual({ ...input, id: expect.any(String), phone: null });
  expect(response.headers.location).toBe(`${PATH}/${data.id}`);
  await guest.get(response.headers.location).expect(200, { data });
});

it('updates only the supplied fields', async () => {
  const row = await insertCinema();
  const change = { phone: '02800000000' };
  const path = `${PATH}/${row.id}`;
  await admin
    .patch(path)
    .send(change)
    .expect(200, { data: { ...row, ...change } });
  await guest.get(path).expect(200, { data: { ...row, ...change } });
});

it('updates the stored timestamp without exposing internal columns in the API', async () => {
  const row = await insertCinema();
  const old = new Date('2000-01-01T00:00:00Z');
  await trx('cinemas').where({ id: row.id }).update({ updatedAt: old });
  const change = { city: 'Hà Nội' };
  await admin
    .patch(`${PATH}/${row.id}`)
    .send(change)
    .expect(200, { data: { ...row, ...change } });
  const stored = await trx('cinemas').where({ id: row.id }).first('updated_at');
  expect(stored.updatedAt).toBeInstanceOf(Date);
  expect(stored.updatedAt.getTime()).toBeGreaterThan(old.getTime());
});

it('deletes a free cinema and returns an empty 204', async () => {
  const row = await insertCinema();
  const path = `${PATH}/${row.id}`;
  await admin.delete(path).expect(204, '');
  expectError(await guest.get(path), 404, 'NOT_FOUND');
});

it.each(['get', 'patch', 'delete'])('returns 404 for %s on a missing cinema', async (method) => {
  const call = admin[method](`${PATH}/${randomUUID()}`);
  if (method === 'patch') call.send({ city: 'Hà Nội' });
  expectError(await call, 404, 'NOT_FOUND');
});

it.each(['post', 'patch', 'delete'])(
  'requires an admin for %s before validation',
  async (method) => {
    const path = method === 'post' ? PATH : `${PATH}/bad-id`;
    expectError(await guest[method](path), 401, 'UNAUTHENTICATED');
    for (const role of ['manager', 'staff', 'customer']) {
      const client = request(catalogApp(trx, role));
      expectError(await client[method](path), 403, 'FORBIDDEN');
    }
  },
);

it('rejects invalid create and empty update payloads', async () => {
  expectError(await admin.post(PATH).send({ name: ' ' }), 422, 'VALIDATION_ERROR');
  expectError(await admin.patch(`${PATH}/${randomUUID()}`).send({}), 422, 'VALIDATION_ERROR');
});

it.each(['post', 'patch'])('rejects a duplicate name on %s', async (method) => {
  const existing = await insertCinema();
  const response =
    method === 'post'
      ? await admin.post(PATH).send({ ...cinema(), name: existing.name })
      : await admin.patch(`${PATH}/${(await insertCinema()).id}`).send({ name: existing.name });
  expectError(response, 409, 'INVALID_STATE');
  expect(response.body.error.message).toBe('Tên cụm rạp đã tồn tại.');
});

it.each(['rooms', 'users', 'price_rules'])(
  'blocks deletion when referenced by %s',
  async (table) => {
    const row = await insertCinema();
    const references = {
      rooms: { name: 'Phòng 1' },
      users: {
        email: `${randomUUID()}@example.test`,
        full_name: 'Nhân viên mẫu',
        role: 'staff',
        password_hash: 'fixture',
      },
      price_rules: { format: '2D', day_type: 'weekday', seat_type: 'standard', price: 75000 },
    };
    await trx(table).insert({ ...references[table], cinema_id: row.id });
    const response = await admin.delete(`${PATH}/${row.id}`);
    expectError(response, 409, 'INVALID_STATE');
    expect(response.body.error.message).not.toContain(table);
  },
);
