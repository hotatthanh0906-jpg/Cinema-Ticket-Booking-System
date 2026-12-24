import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { up } from '../../migrations/003_catalog.js';
import { catalogApp } from '../helpers/catalog-app.js';
import { createCatalogTestDb } from '../helpers/catalog-test-db.js';

const PATH = '/api/v1/combos';
const COMBO_FIELDS = ['id', 'name', 'description', 'price', 'image_url', 'is_active'];

let db;
let trx;
let guest;
let admin;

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

async function createIsolatedCatalog() {
  // Keep migrated cinemas and users visible for external foreign keys.
  const schema = `catalog_test_${randomUUID().replaceAll('-', '')}`;
  await trx.schema.createSchema(schema);
  await trx.raw(
    "SELECT set_config('search_path', quote_ident(?) || ', ' || current_setting('search_path'), true)",
    [schema],
  );
  await up(trx);
  return schema;
}

// Wrap calls expected to trigger PostgreSQL constraint errors in a savepoint so outer trx stays usable.
async function attemptAdmin(operation) {
  const nested = await trx.transaction();
  try {
    return await operation(request(catalogApp(nested, 'admin')));
  } finally {
    await nested.rollback();
  }
}

async function insertCombo(overrides = {}) {
  const [row] = await trx('combos')
    .insert({
      name: `Combo ${randomUUID()}`,
      description: '1 bắp lớn, 2 nước',
      price: 99000,
      image_url: 'https://example.org/combo.jpg',
      is_active: true,
      ...overrides,
    })
    .returning(COMBO_FIELDS);
  return row;
}

beforeAll(() => {
  db = createCatalogTestDb();
});

beforeEach(async () => {
  trx = await db.transaction();
  await createIsolatedCatalog();
  guest = request(catalogApp(trx));
  admin = request(catalogApp(trx, 'admin'));
});

afterEach(async () => {
  await trx?.rollback();
});

afterAll(async () => {
  await db?.destroy();
});

describe('GET /api/v1/combos', () => {
  it('returns only active combos publicly with DTO fields, pagination, sort and id tie-break', async () => {
    const empty = await guest.get(PATH).expect(200);
    expect(empty.body).toEqual({
      data: [],
      meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
    });

    const a = await insertCombo({ name: 'Combo Bắp', price: 80000, is_active: true });
    const b = await insertCombo({ name: 'Combo Bắp', price: 80000, is_active: true });
    const c = await insertCombo({ name: 'Combo Nước', price: 45000, is_active: true });
    await insertCombo({ name: 'Combo Ẩn', price: 30000, is_active: false });

    const tiedIds = [a.id, b.id].sort();
    const byName = await guest
      .get(PATH)
      .query({ page: 1, pageSize: 2, sort: 'name:asc' })
      .expect(200);
    expect(byName.body.meta).toEqual({ page: 1, pageSize: 2, total: 3, totalPages: 2 });
    expect(byName.body.data.map(({ id }) => id)).toEqual(tiedIds);

    const page2 = await guest
      .get(PATH)
      .query({ page: 2, pageSize: 2, sort: 'name:asc' })
      .expect(200);
    expect(page2.body.data).toEqual([c]);

    const beyond = await guest.get(PATH).query({ page: 3, pageSize: 2 }).expect(200);
    expect(beyond.body).toEqual({
      data: [],
      meta: { page: 3, pageSize: 2, total: 3, totalPages: 2 },
    });

    const byPriceAsc = await guest.get(PATH).query({ sort: 'price:asc' }).expect(200);
    expect(byPriceAsc.body.data.map(({ id }) => id)).toEqual([c.id, ...tiedIds]);

    const byPriceDesc = await guest.get(PATH).query({ sort: 'price:desc' }).expect(200);
    expect(byPriceDesc.body.data.map(({ id }) => id)).toEqual([...tiedIds, c.id]);
  });

  it('rejects invalid pagination, unknown sort columns and extra filters', async () => {
    for (const query of [
      { page: 0 },
      { pageSize: 101 },
      { sort: 'isActive:asc' },
      { sort: 'price:up' },
      { isActive: 'false' },
      { q: 'bắp' },
    ]) {
      expectError(await guest.get(PATH).query(query), 422, 'VALIDATION_ERROR');
    }
  });

  it('does not expose GET by id', async () => {
    const combo = await insertCombo();
    const response = await guest.get(`${PATH}/${combo.id}`);
    expect(response.status).toBe(404);
  });
});

describe('POST / PATCH / DELETE /api/v1/combos', () => {
  it.each(['post', 'patch', 'delete'])(
    'requires admin for %s before validation',
    async (method) => {
      const path = method === 'post' ? PATH : `${PATH}/bad-id`;
      expectError(await guest[method](path), 401, 'UNAUTHENTICATED');
      for (const role of ['manager', 'staff', 'customer']) {
        const client = request(catalogApp(trx, role));
        expectError(await client[method](path), 403, 'FORBIDDEN');
      }
    },
  );

  it('creates combos with defaults and optional fields returning only DTO columns', async () => {
    const minimal = await admin.post(PATH).send({ name: '  Nước suối  ', price: 0 }).expect(201);
    expect(minimal.body).toEqual({
      data: {
        id: expect.any(String),
        name: 'Nước suối',
        description: null,
        price: 0,
        imageUrl: null,
        isActive: true,
      },
    });

    const inactive = await admin
      .post(PATH)
      .send({
        name: 'Combo VIP',
        description: 'Bắp caramel',
        price: 149000,
        imageUrl: 'https://example.org/vip.jpg',
        isActive: false,
      })
      .expect(201);
    expect(inactive.body.data).toMatchObject({
      name: 'Combo VIP',
      description: 'Bắp caramel',
      price: 149000,
      imageUrl: 'https://example.org/vip.jpg',
      isActive: false,
    });

    const visible = await guest.get(PATH).expect(200);
    expect(visible.body.data).toEqual([minimal.body.data]);
  });

  it('updates fields, disables and re-enables a combo via PATCH', async () => {
    const combo = await insertCombo({ name: 'Combo 1 người', price: 79000, is_active: true });
    const old = new Date('2000-01-01T00:00:00Z');
    await trx('combos').where({ id: combo.id }).update({ updatedAt: old });

    const disabled = await admin
      .patch(`${PATH}/${combo.id}`)
      .send({ price: 85000, isActive: false })
      .expect(200);
    expect(disabled.body).toEqual({ data: { ...combo, price: 85000, isActive: false } });

    const stored = await trx('combos').where({ id: combo.id }).first('updated_at');
    expect(stored.updatedAt.getTime()).toBeGreaterThan(old.getTime());

    const afterDisable = await guest.get(PATH).expect(200);
    expect(afterDisable.body.data).toEqual([]);

    const reenabled = await admin.patch(`${PATH}/${combo.id}`).send({ isActive: true }).expect(200);
    expect(reenabled.body).toEqual({ data: { ...combo, price: 85000, isActive: true } });

    const afterEnable = await guest.get(PATH).expect(200);
    expect(afterEnable.body.data).toEqual([reenabled.body.data]);
  });

  it('rejects invalid payloads, empty PATCH, malformed IDs and unknown IDs', async () => {
    const combo = await insertCombo();

    for (const body of [
      { name: '   ', price: 50000 },
      { name: 'Combo lỗi', price: -1 },
      { name: 'Combo lỗi', price: 10.5 },
      { name: 'Combo lỗi', price: 50000, isActive: 'yes' },
      { name: 'Combo lỗi', price: 50000, extra: true },
    ]) {
      expectError(await admin.post(PATH).send(body), 422, 'VALIDATION_ERROR');
    }

    expectError(await admin.patch(`${PATH}/${combo.id}`).send({}), 422, 'VALIDATION_ERROR');
    expectError(
      await admin.patch(`${PATH}/${combo.id}`).send({ price: -5 }),
      422,
      'VALIDATION_ERROR',
    );
    expectError(
      await admin.patch(`${PATH}/${combo.id}`).send({ name: ' ' }),
      422,
      'VALIDATION_ERROR',
    );
    expectError(
      await admin.patch(`${PATH}/bad-id`).send({ price: 50000 }),
      422,
      'VALIDATION_ERROR',
    );
    expectError(await admin.delete(`${PATH}/bad-id`), 422, 'VALIDATION_ERROR');
    expectError(
      await admin.patch(`${PATH}/${randomUUID()}`).send({ price: 50000 }),
      404,
      'NOT_FOUND',
    );
    expectError(await admin.delete(`${PATH}/${randomUUID()}`), 404, 'NOT_FOUND');
  });

  it('rejects U+0000 in name, description and imageUrl with 422 without persisting and preserves nullability', async () => {
    const invalidCases = [
      ['name', { name: 'Combo\u00001', price: 50000 }, { name: 'Combo\u00001' }],
      [
        'description',
        { name: 'Combo hợp lệ', price: 50000, description: 'Bắp\u0000nước' },
        { description: 'Bắp\u0000nước' },
      ],
      [
        'imageUrl',
        { name: 'Combo hợp lệ', price: 50000, imageUrl: '/images/combo\u0000.jpg' },
        { imageUrl: '/images/combo\u0000.jpg' },
      ],
      [
        'imageUrl',
        { name: 'Combo hợp lệ', price: 50000, imageUrl: 'https://example.org/combo\u0000.jpg' },
        { imageUrl: 'https://example.org/combo\u0000.jpg' },
      ],
    ];

    for (const [field, createBody] of invalidCases) {
      const response = await admin.post(PATH).send(createBody);
      expectError(response, 422, 'VALIDATION_ERROR');
      expect(response.body.error.details).toEqual([
        { field, message: expect.stringContaining('U+0000') },
      ]);
    }
    expect(await trx('combos')).toHaveLength(0);

    const nullableCreated = await admin
      .post(PATH)
      .send({ name: 'Combo không ảnh', price: 50000, description: null, imageUrl: null })
      .expect(201);
    expect(nullableCreated.body.data).toMatchObject({
      name: 'Combo không ảnh',
      description: null,
      imageUrl: null,
      isActive: true,
    });

    const combo = await insertCombo({
      name: 'Combo chuẩn',
      description: '1 bắp, 1 nước',
      image_url: '/images/combo.jpg',
    });

    for (const [field, , patchBody] of invalidCases) {
      const response = await admin.patch(`${PATH}/${combo.id}`).send(patchBody);
      expectError(response, 422, 'VALIDATION_ERROR');
      expect(response.body.error.details).toEqual([
        { field, message: expect.stringContaining('U+0000') },
      ]);
    }
    expect(await trx('combos').where({ id: combo.id }).first(COMBO_FIELDS)).toEqual(combo);

    const cleared = await admin
      .patch(`${PATH}/${combo.id}`)
      .send({ description: null, imageUrl: null })
      .expect(200);
    expect(cleared.body.data).toEqual({ ...combo, description: null, imageUrl: null });
    expect(await trx('combos').where({ id: combo.id }).first(COMBO_FIELDS)).toEqual(
      cleared.body.data,
    );
  });

  it('hard-deletes an unreferenced combo and blocks deletion when referenced by booking_combos', async () => {
    const free = await insertCombo({ name: 'Combo tự do' });
    const referenced = await insertCombo({ name: 'Combo đã đặt' });

    await trx.schema.createTable('booking_combos', (table) => {
      table.uuid('id').primary().defaultTo(trx.fn.uuid());
      table.uuid('combo_id').notNullable().references('id').inTable('combos');
    });
    await trx('booking_combos').insert({ combo_id: referenced.id });

    await admin.delete(`${PATH}/${free.id}`).expect(204, '');
    expect(await trx('combos').where({ id: free.id })).toHaveLength(0);

    expectError(
      await attemptAdmin((client) => client.delete(`${PATH}/${referenced.id}`)),
      409,
      'INVALID_STATE',
    );
    expect(await trx('combos').where({ id: referenced.id }).first(COMBO_FIELDS)).toEqual(
      referenced,
    );
  });
});
