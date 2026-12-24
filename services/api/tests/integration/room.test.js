import { randomUUID } from 'node:crypto';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createRoomRepository } from '../../src/modules/catalog/room.repository.js';
import { catalogApp } from '../helpers/catalog-app.js';
import { createCatalogTestDb } from '../helpers/catalog-test-db.js';

const listPath = (cinemaId) => `/api/v1/cinemas/${cinemaId}/rooms`;
const roomPath = (roomId) => `/api/v1/rooms/${roomId}`;
let db;
let trx;
let home;
let other;
let admin;
let manager;

beforeAll(() => {
  db = createCatalogTestDb();
});

beforeEach(async () => {
  trx = await db.transaction();
  [home, other] = await trx('cinemas')
    .insert([{ name: `Rạp A ${randomUUID()}` }, { name: `Rạp B ${randomUUID()}` }])
    .returning('id');
  admin = request(catalogApp(trx, 'admin'));
  manager = request(catalogApp(trx, 'manager', home.id));
});

afterEach(async () => {
  await trx?.rollback();
});

afterAll(async () => {
  await db?.destroy();
});

async function insertRoom(cinema = home, name = 'Phòng 1') {
  const [room] = await trx('rooms').insert({ cinema_id: cinema.id, name }).returning('id');
  return { id: room.id, cinemaId: cinema.id, name, status: 'active' };
}

async function insertMovie() {
  const [movie] = await trx('movies')
    .insert({
      title: 'Phim mẫu',
      title_search: 'phim mau',
      duration_minutes: 120,
      age_rating: 'P',
      status: 'now_showing',
    })
    .returning('id');
  return movie;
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

describe('PUT /rooms/:id/seats', () => {
  const standard = { row: 'A', number: 1, type: 'standard', colSpan: 1 };
  const vip = { row: 'F', number: 1, type: 'vip', colSpan: 1 };
  const couple = { row: 'H', number: 1, type: 'couple', colSpan: 2 };
  let room;
  let original;
  let path;

  beforeEach(async () => {
    room = await insertRoom();
    path = `${roomPath(room.id)}/seats`;
    [original] = await trx('seats')
      .insert({
        room_id: room.id,
        row_label: 'A',
        seat_number: 1,
        type: 'standard',
        col_span: 1,
      })
      .returning('*');
  });

  async function showtime(status) {
    const movie = await insertMovie();
    const [show] = await trx('showtimes')
      .insert({
        movie_id: movie.id,
        room_id: room.id,
        format: '2D',
        language_mode: 'subtitled',
        status,
        starts_at: '2027-01-02T10:00:00+07:00',
        ends_at: '2027-01-02T12:00:00+07:00',
        blocked_until: '2027-01-02T12:15:00+07:00',
      })
      .returning('id');
    return show.id;
  }

  async function linkSeat(kind) {
    const showtimeId = await showtime('completed');
    if (kind === 'hold') {
      await trx('seat_holds').insert({
        hold_id: randomUUID(),
        seat_id: original.id,
        showtime_id: showtimeId,
        guest_token_hash: 'fixture',
        expires_at: new Date(Date.now() + 60_000),
      });
      return;
    }
    const [booking] = await trx('bookings')
      .insert({
        code: 'ABCD2345',
        showtime_id: showtimeId,
        guest_token_hash: 'fixture',
        contact_name: 'Khách mẫu',
        contact_email: 'guest@example.test',
        contact_phone: '0900000000',
        status: kind === 'cancelled' ? 'cancelled' : 'confirmed',
        expires_at: new Date(),
        seat_amount: 80000,
        combo_amount: 0,
        total_amount: 80000,
      })
      .returning('id');
    if (kind === 'booking') {
      await trx('booking_seats').insert({
        booking_id: booking.id,
        seat_id: original.id,
        seat_label: 'A1',
        seat_type: 'standard',
        price: 80000,
      });
      return;
    }
    await trx('tickets').insert({
      booking_id: booking.id,
      showtime_id: showtimeId,
      seat_id: original.id,
      ticket_code: randomUUID().replaceAll('-', '').slice(0, 20),
      status: kind,
      seat_label: 'A1',
      price: 80000,
    });
  }

  async function expectUnchanged() {
    expect(await trx('seats').where({ room_id: room.id })).toEqual([original]);
  }

  it('replaces the complete chart, preserves IDs by position and returns the same detail as GET', async () => {
    await showtime('draft');
    const second = await insertRoom(other);
    const [foreign] = await trx('seats')
      .insert({
        room_id: second.id,
        row_label: 'A',
        seat_number: 1,
        type: 'standard',
      })
      .returning('*');
    const first = await admin
      .put(path)
      .send({ seats: [vip, standard] })
      .expect(200);
    const changed = { ...standard, type: 'vip' };
    const result = await admin
      .put(path)
      .send({ seats: [couple, changed] })
      .expect(200);
    expect(result.body.data).toEqual({
      ...room,
      seats: [
        { ...changed, id: original.id },
        { ...couple, id: expect.any(String) },
      ],
    });
    const removed = first.body.data.seats[1].id;
    expect(await trx('seats').where({ id: removed })).toHaveLength(0);
    expect(await trx('seats').where({ room_id: second.id })).toEqual([foreign]);
    await manager.get(roomPath(room.id)).expect(200, result.body);
    await admin
      .put(path)
      .send({ seats: [changed, couple] })
      .expect(200, result.body);
  });

  it('maps a width change to the same seat and keeps the public row and number fields', async () => {
    const replacement = { ...standard, type: 'couple', colSpan: 2 };
    const data = { ...room, seats: [{ id: original.id, ...replacement }] };
    await admin
      .put(path)
      .send({ seats: [replacement] })
      .expect(200, { data });
    await manager.get(roomPath(room.id)).expect(200, { data });
    const stored = await trx('seats').where({ id: original.id }).first();
    expect(stored).toMatchObject({
      roomId: room.id,
      rowLabel: standard.row,
      seatNumber: standard.number,
      type: 'couple',
      colSpan: 2,
    });
  });

  it('rejects overlapping columns before writing, then accepts adjacent couples', async () => {
    const overlap = { ...couple, row: ' h ', number: 2 };
    const invalid = await admin.put(path).send({ seats: [couple, overlap] });
    expectError(invalid, 422, 'VALIDATION_ERROR');
    expect(invalid.body.error.details).toMatchObject([{ field: 'seats.1.number' }]);
    await expectUnchanged();

    const seats = [1, 3, 5, 7, 9].map((number) => ({ ...couple, number }));
    const saved = await admin.put(path).send({ seats: seats.toReversed() }).expect(200);
    expect(saved.body.data.seats).toEqual(
      seats.map((seat) => ({ ...seat, id: expect.any(String) })),
    );
    await manager.get(roomPath(room.id)).expect(200, saved.body);
  });

  it('uses the normalized seat row when matching an existing seat on PUT', async () => {
    const response = await admin
      .put(path)
      .send({ seats: [{ ...standard, row: ' a ' }] })
      .expect(200);
    expect(response.body.data.seats).toEqual([{ ...standard, id: original.id }]);
    await expectUnchanged();
  });

  it('accepts the first layout of an empty room', async () => {
    const empty = await insertRoom(home, 'Phòng 2');
    const response = await admin
      .put(`${roomPath(empty.id)}/seats`)
      .send({ seats: [couple] })
      .expect(200);
    expect(response.body.data.seats).toEqual([{ ...couple, id: expect.any(String) }]);
    await expectUnchanged();
  });

  it('requires administrator privileges even for the manager of this room', async () => {
    expectError(
      await request(catalogApp(trx))
        .put(path)
        .send({ seats: [vip] }),
      401,
      'UNAUTHENTICATED',
    );
    for (const role of ['manager', 'staff', 'customer']) {
      const client = request(catalogApp(trx, role, home.id));
      expectError(await client.put(path).send({ seats: [vip] }), 403, 'FORBIDDEN');
    }
    await expectUnchanged();
  });

  it('rejects unknown rooms, malformed identifiers and invalid charts before writing', async () => {
    expectError(
      await admin.put(`${roomPath(randomUUID())}/seats`).send({ seats: [vip] }),
      404,
      'NOT_FOUND',
    );
    expectError(
      await admin.put('/api/v1/rooms/bad-id/seats').send({ seats: [vip] }),
      422,
      'VALIDATION_ERROR',
    );
    for (const seats of [
      [],
      [standard, standard],
      [{ ...couple, colSpan: 1 }],
      [{ ...vip, id: original.id }],
    ]) {
      expectError(await admin.put(path).send({ seats }), 422, 'VALIDATION_ERROR');
    }
    await expectUnchanged();
  });

  it('blocks the whole chart when a show is on sale, even without tickets', async () => {
    await showtime('on_sale');
    expectError(await admin.put(path).send({ seats: [standard, vip] }), 409, 'INVALID_STATE');
    await expectUnchanged();
  });

  it.each(['valid', 'checked_in'])(
    'blocks the whole chart for a %s ticket on a completed show',
    async (kind) => {
      await linkSeat(kind);
      expectError(await admin.put(path).send({ seats: [standard, vip] }), 409, 'INVALID_STATE');
      await expectUnchanged();
    },
  );

  it.each(['hold', 'booking', 'cancelled'])(
    'protects a seat with a %s reference and permits unrelated additions',
    async (kind) => {
      await linkSeat(kind);
      expectError(await admin.put(path).send({ seats: [vip] }), 409, 'INVALID_STATE');
      expectError(
        await admin.put(path).send({ seats: [{ ...standard, type: 'vip' }] }),
        409,
        'INVALID_STATE',
      );
      await expectUnchanged();
      const result = await admin
        .put(path)
        .send({ seats: [standard, vip] })
        .expect(200);
      expect(result.body.data.seats[0]).toEqual({ ...standard, id: original.id });
    },
  );

  it('rolls back removals when PostgreSQL rejects the subsequent insert', async () => {
    const repository = createRoomRepository(trx);
    // Deliberately bypass Zod here to fail the database CHECK after deleting A1.
    await expect(
      repository.withSeatTransaction(room.id, (_, tx) =>
        tx.apply({
          removedIds: [original.id],
          upserts: [{ ...couple, colSpan: 3 }],
        }),
      ),
    ).rejects.toMatchObject({ code: '23514' });
    await expectUnchanged();
  });
});

it('lists only the selected cinema and paginates without including seats', async () => {
  const first = await insertRoom();
  await insertRoom(home, 'Phòng 2');
  await insertRoom(other);
  const response = await manager
    .get(listPath(home.id))
    .query({ pageSize: 1, page: 2, sort: 'name:desc' });
  expect(response.status).toBe(200);
  expect(response.body).toEqual({
    data: [first],
    meta: { page: 2, pageSize: 1, total: 2, totalPages: 2 },
  });
});

it('distinguishes an empty cinema from an unknown cinema', async () => {
  await admin.get(listPath(home.id)).expect(200, {
    data: [],
    meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
  });
  expectError(await admin.get(listPath(randomUUID())), 404, 'NOT_FOUND');
});

it('returns all seats ordered by row and numeric seat number, with no booking state', async () => {
  const room = await insertRoom();
  const second = await insertRoom(other);
  const layout = [...'ABCDEFGHIJ'].flatMap((row) => {
    const type = row === 'J' ? 'couple' : row >= 'G' ? 'vip' : 'standard';
    return Array.from({ length: type === 'couple' ? 6 : 12 }, (_, i) => ({
      id: randomUUID(),
      row,
      number: type === 'couple' ? 2 * i + 1 : i + 1,
      type,
      colSpan: type === 'couple' ? 2 : 1,
    }));
  });
  await trx('seats').insert(
    layout.toReversed().map((seat) => ({
      id: seat.id,
      room_id: room.id,
      row_label: seat.row,
      seat_number: seat.number,
      type: seat.type,
      col_span: seat.colSpan,
    })),
  );
  await trx('seats').insert({
    room_id: second.id,
    row_label: 'A',
    seat_number: 1,
    type: 'standard',
  });
  expect(layout).toHaveLength(114);
  await manager.get(roomPath(room.id)).expect(200, { data: { ...room, seats: layout } });
});

it('hides cross-cinema reads and allows the admin to see both cinemas', async () => {
  const room = await insertRoom(other);
  const hidden = await manager.get(roomPath(room.id));
  const missing = await manager.get(roomPath(randomUUID()));
  expectError(hidden, 404, 'NOT_FOUND');
  expectError(missing, 404, 'NOT_FOUND');
  expect(hidden.body.error.message).toBe(missing.body.error.message);
  expectError(await manager.get(listPath(other.id)), 404, 'NOT_FOUND');
  await admin.get(roomPath(room.id)).expect(200, { data: { ...room, seats: [] } });
  expect((await admin.get(listPath(other.id)).expect(200)).body.data).toEqual([room]);
});

it('does not grant unrestricted access when a manager has no cinema', async () => {
  const unassigned = request(catalogApp(trx, 'manager', null));
  const room = await insertRoom();
  expectError(await unassigned.get(listPath(home.id)), 404, 'NOT_FOUND');
  expectError(await unassigned.get(roomPath(room.id)), 404, 'NOT_FOUND');
});

it('matches UUIDs in the manager scope regardless of letter case', async () => {
  const room = await insertRoom();
  const client = request(catalogApp(trx, 'manager', home.id.toUpperCase()));
  await client.get(listPath(home.id)).expect(200);
  await client.get(roomPath(room.id.toUpperCase())).expect(200);
});

it.each(['staff', 'customer'])('denies %s access to room administration details', async (role) => {
  const client = request(catalogApp(trx, role, home.id));
  const room = await insertRoom();
  expectError(await client.get(listPath(home.id)), 403, 'FORBIDDEN');
  expectError(await client.get(roomPath(room.id)), 403, 'FORBIDDEN');
});

it('requires authentication for both read routes', async () => {
  const guest = request(catalogApp(trx));
  expectError(await guest.get(listPath(home.id)), 401, 'UNAUTHENTICATED');
  expectError(await guest.get(roomPath(randomUUID())), 401, 'UNAUTHENTICATED');
});

it.each(['post', 'patch', 'delete'])('only allows admins to %s rooms', async (method) => {
  const path = method === 'post' ? listPath(home.id) : roomPath((await insertRoom()).id);
  expectError(await request(catalogApp(trx))[method](path), 401, 'UNAUTHENTICATED');
  for (const role of ['manager', 'staff', 'customer']) {
    expectError(await request(catalogApp(trx, role, home.id))[method](path), 403, 'FORBIDDEN');
  }
});

it('creates an active room and returns a usable Location even for a name used at another cinema', async () => {
  const original = await insertRoom(other);
  const result = await admin
    .post(listPath(home.id))
    .send({ name: ` ${original.name} ` })
    .expect(201);
  const { data } = result.body;
  expect(data).toEqual({
    id: expect.any(String),
    cinemaId: home.id,
    name: original.name,
    status: 'active',
  });
  expect(result.headers.location).toBe(roomPath(data.id));
  await manager.get(result.headers.location).expect(200, { data: { ...data, seats: [] } });
});

it('rejects a missing cinema on create', async () => {
  expectError(await admin.post(listPath(randomUUID())).send({ name: 'Phòng 1' }), 404, 'NOT_FOUND');
});

it.each(['post', 'patch'])(
  'rejects a duplicate room name within one cinema on %s',
  async (method) => {
    const { name } = await insertRoom();
    const path =
      method === 'post' ? listPath(home.id) : roomPath((await insertRoom(home, 'Phòng 2')).id);
    expectError(await admin[method](path).send({ name }), 409, 'INVALID_STATE');
  },
);

it('preserves inactive status on rename and allows sorting by status', async () => {
  const room = await insertRoom();
  await insertRoom(home, 'Phòng 2');
  const path = roomPath(room.id);
  await admin.patch(path).send({ status: 'inactive' }).expect(200);
  const updated = { ...room, name: 'IMAX', status: 'inactive' };
  await admin.patch(path).send({ name: 'IMAX' }).expect(200, { data: updated });
  const result = await manager.get(listPath(home.id)).query({ sort: 'status:desc' }).expect(200);
  expect(result.body.data[0]).toEqual(updated);
});

it('validates IDs, list sorting and bodies without moving a room across cinemas', async () => {
  const room = await insertRoom();
  expectError(
    await admin.get(listPath(home.id)).query({ sort: 'city:asc' }),
    422,
    'VALIDATION_ERROR',
  );
  expectError(await admin.post(listPath(home.id)).send({ name: ' ' }), 422, 'VALIDATION_ERROR');
  expectError(await admin.get(roomPath('bad-id')), 422, 'VALIDATION_ERROR');
  expectError(
    await admin.patch(roomPath(room.id)).send({ cinemaId: other.id }),
    422,
    'VALIDATION_ERROR',
  );
  expectError(await admin.delete(roomPath('bad-id')), 422, 'VALIDATION_ERROR');
  await manager.get(roomPath(room.id)).expect(200, { data: { ...room, seats: [] } });
});

it('returns 404 for changes to nonexistent rooms', async () => {
  const path = roomPath(randomUUID());
  expectError(await admin.patch(path).send({ name: 'Phòng mới' }), 404, 'NOT_FOUND');
  expectError(await admin.delete(path), 404, 'NOT_FOUND');
});

it('deletes an unused room and its seats without affecting another room', async () => {
  const room = await insertRoom();
  const remaining = await insertRoom(other);
  await trx('seats').insert(
    [room, remaining].map(({ id }) => ({
      room_id: id,
      row_label: 'A',
      seat_number: 1,
      type: 'standard',
    })),
  );
  await admin.delete(roomPath(room.id)).expect(204, '');
  expectError(await admin.get(roomPath(room.id)), 404, 'NOT_FOUND');
  expect(await trx('seats').where({ room_id: room.id })).toHaveLength(0);
  expect(await trx('seats').where({ room_id: remaining.id })).toHaveLength(1);
});

it.each(['draft', 'on_sale', 'started', 'completed', 'cancelled'])(
  'blocks deletion when the room has a %s showtime',
  async (status) => {
    const room = await insertRoom();
    const movie = await insertMovie();
    await trx('showtimes').insert({
      movie_id: movie.id,
      room_id: room.id,
      format: '2D',
      language_mode: 'subtitled',
      status,
      starts_at: '2026-12-19T10:00:00+07:00',
      ends_at: '2026-12-19T12:00:00+07:00',
      blocked_until: '2026-12-19T12:15:00+07:00',
    });
    expectError(await admin.delete(roomPath(room.id)), 409, 'INVALID_STATE');
  },
);
