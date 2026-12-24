import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { up } from '../../migrations/003_catalog.js';
import { catalogApp } from '../helpers/catalog-app.js';
import { createCatalogTestDb } from '../helpers/catalog-test-db.js';

const PATH = '/api/v1/price-rules';
const RULE_FIELDS = ['id', 'cinema_id', 'format', 'seat_type', 'day_type', 'price'];
// 2099-01-08 is Thursday: 06:00Z/10:00Z = Thu VN (weekday), 18:00Z = Fri 01:00 VN (weekend).
// 2020-01-02 is Thursday: 10:00Z = Thu 17:00 VN (weekday).
const FUTURE_WEEKDAY_EARLY = '2099-01-08T06:00:00Z';
const FUTURE_WEEKDAY = '2099-01-08T10:00:00Z';
const FUTURE_VN_WEEKEND = '2099-01-08T18:00:00Z';
const PAST_WEEKDAY = '2020-01-02T10:00:00Z';

let db;
let trx;
let home;
let other;
let movie;
let homeRoom;
let otherRoom;
let guest;
let admin;
let manager;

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

async function insertRoomWithSeats(cinemaId, name) {
  const [room] = await trx('rooms').insert({ cinema_id: cinemaId, name }).returning('id');
  await trx('seats').insert([
    { room_id: room.id, row_label: 'A', seat_number: 1, type: 'standard', col_span: 1 },
    { room_id: room.id, row_label: 'B', seat_number: 1, type: 'vip', col_span: 1 },
    { room_id: room.id, row_label: 'C', seat_number: 1, type: 'couple', col_span: 2 },
  ]);
  return room;
}

async function insertRule(overrides = {}) {
  const [row] = await trx('price_rules')
    .insert({
      cinema_id: null,
      format: '2D',
      seat_type: 'standard',
      day_type: 'weekday',
      price: 80000,
      ...overrides,
    })
    .returning(RULE_FIELDS);
  return row;
}

async function insertShowtime({
  roomId = homeRoom.id,
  startsAt = FUTURE_WEEKDAY,
  status = 'on_sale',
  format = '2D',
} = {}) {
  const start = new Date(startsAt);
  const endsAt = new Date(start.getTime() + 120 * 60_000);
  const blockedUntil = new Date(endsAt.getTime() + 15 * 60_000);
  const [show] = await trx('showtimes')
    .insert({
      movie_id: movie.id,
      room_id: roomId,
      starts_at: start,
      ends_at: endsAt,
      blocked_until: blockedUntil,
      format,
      language_mode: 'subtitled',
      status,
    })
    .returning('id');
  return show;
}

beforeAll(() => {
  db = createCatalogTestDb();
});

beforeEach(async () => {
  trx = await db.transaction();
  await createIsolatedCatalog();

  [home, other] = await trx('cinemas')
    .insert([{ name: `Rạp A ${randomUUID()}` }, { name: `Rạp B ${randomUUID()}` }])
    .returning('id');
  [movie] = await trx('movies')
    .insert({
      title: `Phim ${randomUUID()}`,
      title_search: 'phim mau',
      duration_minutes: 120,
      age_rating: 'P',
      status: 'now_showing',
    })
    .returning('id');
  homeRoom = await insertRoomWithSeats(home.id, 'Phòng 1');
  otherRoom = await insertRoomWithSeats(other.id, 'Phòng 1');

  guest = request(catalogApp(trx));
  admin = request(catalogApp(trx, 'admin'));
  manager = request(catalogApp(trx, 'manager', home.id));
});

afterEach(async () => {
  await trx?.rollback();
});

afterAll(async () => {
  await db?.destroy();
});

describe('GET /api/v1/price-rules', () => {
  it('enforces authentication and role checks', async () => {
    expectError(await guest.get(PATH), 401, 'UNAUTHENTICATED');
    for (const role of ['staff', 'customer']) {
      const client = request(catalogApp(trx, role, home.id));
      expectError(await client.get(PATH), 403, 'FORBIDDEN');
    }
  });

  it('scopes manager to default and own cinema rules while admin sees all', async () => {
    const empty = await admin.get(PATH).expect(200);
    expect(empty.body).toEqual({
      data: [],
      meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
    });

    const shared = await insertRule({ cinema_id: null, seat_type: 'standard', price: 80000 });
    const own = await insertRule({ cinema_id: home.id, seat_type: 'vip', price: 110000 });
    const foreign = await insertRule({ cinema_id: other.id, seat_type: 'couple', price: 200000 });

    const managerList = await manager.get(PATH).query({ sort: 'price:asc' }).expect(200);
    expect(managerList.body).toEqual({
      data: [shared, own],
      meta: { page: 1, pageSize: 20, total: 2, totalPages: 1 },
    });

    const adminList = await admin.get(PATH).query({ sort: 'price:asc' }).expect(200);
    expect(adminList.body).toEqual({
      data: [shared, own, foreign],
      meta: { page: 1, pageSize: 20, total: 3, totalPages: 1 },
    });
  });

  it('paginates, sorts by allowed fields and tie-breaks by id', async () => {
    const a = await insertRule({ seat_type: 'standard', day_type: 'weekday', price: 90000 });
    const b = await insertRule({ seat_type: 'vip', day_type: 'weekend', price: 90000 });
    const c = await insertRule({
      cinema_id: home.id,
      seat_type: 'couple',
      day_type: 'weekday',
      price: 150000,
    });

    const tiedIds = [a.id, b.id].sort();
    const page1 = await admin
      .get(PATH)
      .query({ page: 1, pageSize: 2, sort: 'price:asc' })
      .expect(200);
    expect(page1.body.meta).toEqual({ page: 1, pageSize: 2, total: 3, totalPages: 2 });
    expect(page1.body.data.map(({ id }) => id)).toEqual(tiedIds);

    const page2 = await admin
      .get(PATH)
      .query({ page: 2, pageSize: 2, sort: 'price:asc' })
      .expect(200);
    expect(page2.body.data).toEqual([c]);

    const beyond = await admin.get(PATH).query({ page: 3, pageSize: 2 }).expect(200);
    expect(beyond.body).toEqual({
      data: [],
      meta: { page: 3, pageSize: 2, total: 3, totalPages: 2 },
    });

    for (const sort of ['format:asc', 'seatType:desc', 'dayType:desc', 'price:desc']) {
      const sorted = await admin.get(PATH).query({ sort }).expect(200);
      expect(sorted.body.data).toHaveLength(3);
    }
    const byDay = await admin.get(PATH).query({ sort: 'dayType:desc' }).expect(200);
    expect(byDay.body.data[0].id).toBe(b.id);
    const bySeat = await admin.get(PATH).query({ sort: 'seatType:asc' }).expect(200);
    expect(bySeat.body.data.map(({ seatType }) => seatType)).toEqual(['couple', 'standard', 'vip']);
  });

  it('rejects invalid pagination, sort columns and extra filters', async () => {
    for (const query of [
      { page: 0 },
      { pageSize: 101 },
      { sort: 'cinemaId:asc' },
      { sort: 'price:up' },
      { cinemaId: home.id },
      { format: '2D' },
    ]) {
      expectError(await admin.get(PATH).query(query), 422, 'VALIDATION_ERROR');
    }
  });

  it('does not expose GET by id', async () => {
    const rule = await insertRule();
    const response = await admin.get(`${PATH}/${rule.id}`);
    expect(response.status).toBe(404);
  });
});

describe('POST / PATCH / DELETE /api/v1/price-rules', () => {
  it.each(['post', 'patch', 'delete'])(
    'requires admin for %s before validation',
    async (method) => {
      const path = method === 'post' ? PATH : `${PATH}/bad-id`;
      expectError(await guest[method](path), 401, 'UNAUTHENTICATED');
      for (const role of ['manager', 'staff', 'customer']) {
        const client = request(catalogApp(trx, role, home.id));
        expectError(await client[method](path), 403, 'FORBIDDEN');
      }
    },
  );

  it('creates default and cinema-specific rules returning only DTO columns', async () => {
    const defaultPayload = {
      cinemaId: null,
      format: '2D',
      seatType: 'standard',
      dayType: 'weekday',
      price: 85000,
    };
    const defaultRes = await admin.post(PATH).send(defaultPayload).expect(201);
    expect(defaultRes.body).toEqual({ data: { ...defaultPayload, id: expect.any(String) } });

    const localPayload = {
      cinemaId: home.id,
      format: '2D',
      seatType: 'vip',
      dayType: 'weekend',
      price: 125000,
    };
    const localRes = await admin.post(PATH).send(localPayload).expect(201);
    expect(localRes.body).toEqual({ data: { ...localPayload, id: expect.any(String) } });

    const list = await admin.get(PATH).query({ sort: 'price:asc' }).expect(200);
    expect(list.body.data).toEqual([defaultRes.body.data, localRes.body.data]);
  });

  it('rejects duplicate pricing keys including null defaults on POST and PATCH', async () => {
    const shared = await insertRule({
      cinema_id: null,
      seat_type: 'standard',
      day_type: 'weekday',
    });
    const local = await insertRule({
      cinema_id: home.id,
      seat_type: 'standard',
      day_type: 'weekday',
    });

    expectError(
      await attemptAdmin((client) =>
        client.post(PATH).send({
          cinemaId: null,
          format: '2D',
          seatType: 'standard',
          dayType: 'weekday',
          price: 90000,
        }),
      ),
      409,
      'INVALID_STATE',
    );
    expectError(
      await attemptAdmin((client) =>
        client.post(PATH).send({
          cinemaId: home.id,
          format: '2D',
          seatType: 'standard',
          dayType: 'weekday',
          price: 90000,
        }),
      ),
      409,
      'INVALID_STATE',
    );
    expectError(
      await attemptAdmin((client) => client.patch(`${PATH}/${local.id}`).send({ cinemaId: null })),
      409,
      'INVALID_STATE',
    );
    expectError(
      await attemptAdmin((client) =>
        client.patch(`${PATH}/${shared.id}`).send({ cinemaId: home.id }),
      ),
      409,
      'INVALID_STATE',
    );
    expect(await trx('price_rules').where({ id: local.id }).first(RULE_FIELDS)).toEqual(local);
    expect(await trx('price_rules').where({ id: shared.id }).first(RULE_FIELDS)).toEqual(shared);
  });

  it('validates payloads, unknown cinemaId, empty PATCH and unknown IDs', async () => {
    const rule = await insertRule();
    const missingCinema = randomUUID();

    expectError(
      await attemptAdmin((client) =>
        client.post(PATH).send({
          cinemaId: missingCinema,
          format: '2D',
          seatType: 'standard',
          dayType: 'weekday',
          price: 80000,
        }),
      ),
      422,
      'VALIDATION_ERROR',
    );

    for (const body of [
      { cinemaId: 'bad-id', format: '2D', seatType: 'standard', dayType: 'weekday', price: 80000 },
      { cinemaId: null, format: '4DX', seatType: 'standard', dayType: 'weekday', price: 80000 },
      { cinemaId: null, format: '2D', seatType: 'sofa', dayType: 'weekday', price: 80000 },
      { cinemaId: null, format: '2D', seatType: 'standard', dayType: 'holiday', price: 80000 },
      { cinemaId: null, format: '2D', seatType: 'standard', dayType: 'weekday', price: 0 },
      { cinemaId: null, format: '2D', seatType: 'standard', dayType: 'weekday', price: -1000 },
      { cinemaId: null, format: '2D', seatType: 'standard', dayType: 'weekday', price: 80000.5 },
    ]) {
      expectError(await admin.post(PATH).send(body), 422, 'VALIDATION_ERROR');
    }

    expectError(await admin.patch(`${PATH}/${rule.id}`).send({}), 422, 'VALIDATION_ERROR');
    expectError(
      await attemptAdmin((client) =>
        client.patch(`${PATH}/${rule.id}`).send({ cinemaId: missingCinema }),
      ),
      422,
      'VALIDATION_ERROR',
    );
    expectError(
      await admin.patch(`${PATH}/${rule.id}`).send({ price: 0 }),
      422,
      'VALIDATION_ERROR',
    );
    expectError(
      await admin.patch(`${PATH}/bad-id`).send({ price: 90000 }),
      422,
      'VALIDATION_ERROR',
    );
    expectError(await admin.delete(`${PATH}/bad-id`), 422, 'VALIDATION_ERROR');
    expectError(
      await admin.patch(`${PATH}/${randomUUID()}`).send({ price: 90000 }),
      404,
      'NOT_FOUND',
    );
    expectError(await admin.delete(`${PATH}/${randomUUID()}`), 404, 'NOT_FOUND');
    expect(await trx('price_rules').where({ id: rule.id }).first(RULE_FIELDS)).toEqual(rule);
  });

  it('updates partial fields and deletes an unguarded rule', async () => {
    const rule = await insertRule({ cinema_id: home.id, price: 80000 });
    const old = new Date('2000-01-01T00:00:00Z');
    await trx('price_rules').where({ id: rule.id }).update({ updatedAt: old });

    await admin
      .patch(`${PATH}/${rule.id}`)
      .send({ price: 95000 })
      .expect(200, { data: { ...rule, price: 95000 } });

    const stored = await trx('price_rules').where({ id: rule.id }).first('updated_at');
    expect(stored.updatedAt.getTime()).toBeGreaterThan(old.getTime());

    await admin.delete(`${PATH}/${rule.id}`).expect(204, '');
    expect(await trx('price_rules').where({ id: rule.id })).toHaveLength(0);
  });
});

describe('price rule guard for effective on_sale showtimes', () => {
  it('blocks DELETE and moving PATCH when an on_sale show loses a seat price, but allows price-only PATCH', async () => {
    await insertShowtime({ roomId: homeRoom.id, startsAt: FUTURE_WEEKDAY, status: 'on_sale' });
    const rule = await insertRule({
      cinema_id: home.id,
      seat_type: 'standard',
      day_type: 'weekday',
      price: 80000,
    });

    expectError(await admin.delete(`${PATH}/${rule.id}`), 409, 'INVALID_STATE');
    expect(await trx('price_rules').where({ id: rule.id }).first(RULE_FIELDS)).toEqual(rule);

    for (const move of [{ dayType: 'weekend' }, { seatType: 'vip' }, { cinemaId: other.id }]) {
      expectError(await admin.patch(`${PATH}/${rule.id}`).send(move), 409, 'INVALID_STATE');
      expect(await trx('price_rules').where({ id: rule.id }).first(RULE_FIELDS)).toEqual(rule);
    }

    await admin
      .patch(`${PATH}/${rule.id}`)
      .send({ price: 88000 })
      .expect(200, { data: { ...rule, price: 88000 } });
  });

  it('allows deleting local when default covers, and default only when every affected cinema has a local override', async () => {
    await insertShowtime({ roomId: homeRoom.id, startsAt: FUTURE_WEEKDAY, status: 'on_sale' });
    await insertShowtime({ roomId: otherRoom.id, startsAt: FUTURE_WEEKDAY, status: 'on_sale' });

    const shared = await insertRule({
      cinema_id: null,
      seat_type: 'standard',
      day_type: 'weekday',
      price: 80000,
    });
    const homeLocal = await insertRule({
      cinema_id: home.id,
      seat_type: 'standard',
      day_type: 'weekday',
      price: 90000,
    });

    // Other cinema has no local override, so deleting default must fail and remain unchanged.
    expectError(await admin.delete(`${PATH}/${shared.id}`), 409, 'INVALID_STATE');
    expect(await trx('price_rules').where({ id: shared.id }).first(RULE_FIELDS)).toEqual(shared);

    // Deleting local rule when default covers it is allowed.
    await admin.delete(`${PATH}/${homeLocal.id}`).expect(204, '');

    // Once both affected cinemas have local overrides, deleting default is allowed.
    await insertRule({
      cinema_id: home.id,
      seat_type: 'standard',
      day_type: 'weekday',
      price: 90000,
    });
    await insertRule({
      cinema_id: other.id,
      seat_type: 'standard',
      day_type: 'weekday',
      price: 92000,
    });
    await admin.delete(`${PATH}/${shared.id}`).expect(204, '');
  });

  it('ensures unrelated missing seat-type prices neither block safe deletes nor hide lost prices', async () => {
    await insertShowtime({ roomId: homeRoom.id, startsAt: FUTURE_WEEKDAY, status: 'on_sale' });
    // Deliberately omit vip and couple price rules (unrelated gaps).
    const shared = await insertRule({
      cinema_id: null,
      seat_type: 'standard',
      day_type: 'weekday',
      price: 80000,
    });
    const local = await insertRule({
      cinema_id: home.id,
      seat_type: 'standard',
      day_type: 'weekday',
      price: 85000,
    });

    // Local delete is safe because shared standard fallback exists; missing vip/couple must not block it.
    await admin.delete(`${PATH}/${local.id}`).expect(204, '');

    // Now deleting shared standard loses standard price; missing vip/couple must not hide the loss.
    expectError(await admin.delete(`${PATH}/${shared.id}`), 409, 'INVALID_STATE');
    expect(await trx('price_rules').where({ id: shared.id }).first(RULE_FIELDS)).toEqual(shared);
  });

  it('classifies UTC Thursday evening as Vietnam Friday weekend', async () => {
    await insertShowtime({ roomId: homeRoom.id, startsAt: FUTURE_VN_WEEKEND, status: 'on_sale' });
    const weekendRule = await insertRule({
      cinema_id: home.id,
      seat_type: 'standard',
      day_type: 'weekend',
      price: 95000,
    });
    const weekdayRule = await insertRule({
      cinema_id: home.id,
      seat_type: 'standard',
      day_type: 'weekday',
      price: 80000,
    });

    expectError(await admin.delete(`${PATH}/${weekendRule.id}`), 409, 'INVALID_STATE');
    expect(await trx('price_rules').where({ id: weekendRule.id }).first(RULE_FIELDS)).toEqual(
      weekendRule,
    );

    await admin.delete(`${PATH}/${weekdayRule.id}`).expect(204, '');
  });

  it('ignores expired on_sale, future draft and future cancelled showtimes', async () => {
    await insertShowtime({ roomId: homeRoom.id, startsAt: PAST_WEEKDAY, status: 'on_sale' });
    await insertShowtime({ roomId: homeRoom.id, startsAt: FUTURE_WEEKDAY_EARLY, status: 'draft' });
    await insertShowtime({ roomId: homeRoom.id, startsAt: FUTURE_WEEKDAY, status: 'cancelled' });

    const rule = await insertRule({
      cinema_id: home.id,
      seat_type: 'standard',
      day_type: 'weekday',
      price: 80000,
    });

    await admin
      .patch(`${PATH}/${rule.id}`)
      .send({ dayType: 'weekend' })
      .expect(200, { data: { ...rule, dayType: 'weekend' } });
    await admin.delete(`${PATH}/${rule.id}`).expect(204, '');
  });
});

describe('price rule guard locking scope', () => {
  const STRONG_MODES = new Set([
    'ShareLock',
    'ShareRowExclusiveLock',
    'ExclusiveLock',
    'ShareUpdateExclusiveLock',
  ]);

  async function tableLockModes() {
    const result = await trx.raw(`
      SELECT c.relname, l.mode
      FROM pg_locks l JOIN pg_class c ON c.oid = l.relation
      WHERE l.pid = pg_backend_pid() AND l.locktype = 'relation'
        AND c.relname IN ('showtimes', 'price_rules')
    `);
    return new Set(result.rows.map(({ relname, mode }) => `${relname}:${mode}`));
  }

  // A row locked by this transaction (FOR UPDATE) has a non-zero xmax; untouched rows have 0.
  async function lockedShowIds(ids) {
    const rows = await trx('showtimes')
      .whereIn('id', ids)
      .select('id', trx.raw('xmax::text as locker'));
    return rows.filter(({ locker }) => locker !== '0').map(({ id }) => id);
  }

  it('takes no table-level locks and locks only relevant on_sale and draft rows', async () => {
    const homeOnSale = await insertShowtime({ roomId: homeRoom.id, status: 'on_sale' });
    const homeDraft = await insertShowtime({
      roomId: homeRoom.id,
      startsAt: FUTURE_WEEKDAY_EARLY,
      status: 'draft',
    });
    const unrelated = [
      await insertShowtime({ roomId: otherRoom.id, status: 'draft' }),
      await insertShowtime({ roomId: homeRoom.id, startsAt: FUTURE_VN_WEEKEND, status: 'draft' }),
      await insertShowtime({
        roomId: homeRoom.id,
        startsAt: '2099-01-08T14:00:00Z',
        format: '3D',
        status: 'draft',
      }),
      await insertShowtime({ roomId: homeRoom.id, startsAt: PAST_WEEKDAY, status: 'draft' }),
    ];
    await insertRule({ cinema_id: null, seat_type: 'standard', day_type: 'weekday' });
    const local = await insertRule({ cinema_id: home.id, seat_type: 'standard' });

    const before = await tableLockModes();
    await admin.delete(`${PATH}/${local.id}`).expect(204, '');
    const added = [...(await tableLockModes())].filter((lock) => !before.has(lock));

    expect(added.filter((lock) => STRONG_MODES.has(lock.split(':')[1]))).toEqual([]);
    const checked = [homeOnSale.id, homeDraft.id, ...unrelated.map((show) => show.id)];
    const locked = await lockedShowIds(checked);
    expect(locked.sort()).toEqual([homeOnSale.id, homeDraft.id].sort());
  });

  it('locks no showtime for a missing id, price-only PATCH or same-key rewrite', async () => {
    const show = await insertShowtime({ roomId: homeRoom.id, status: 'on_sale' });
    const rule = await insertRule({ cinema_id: home.id, seat_type: 'standard' });

    expectError(await admin.delete(`${PATH}/${randomUUID()}`), 404, 'NOT_FOUND');
    await admin.patch(`${PATH}/${rule.id}`).send({ price: 81000 }).expect(200);
    await admin.patch(`${PATH}/${rule.id}`).send({ dayType: 'weekday' }).expect(200);

    expect(await lockedShowIds([show.id])).toEqual([]);
  });

  it('locks default-rule scope across cinemas', async () => {
    const shows = [
      await insertShowtime({ roomId: homeRoom.id, status: 'draft' }),
      await insertShowtime({ roomId: otherRoom.id, status: 'draft' }),
    ];
    const shared = await insertRule({ cinema_id: null, seat_type: 'standard' });

    await admin.delete(`${PATH}/${shared.id}`).expect(204, '');
    expect((await lockedShowIds(shows.map((s) => s.id))).sort()).toEqual(
      shows.map((s) => s.id).sort(),
    );
  });
});
