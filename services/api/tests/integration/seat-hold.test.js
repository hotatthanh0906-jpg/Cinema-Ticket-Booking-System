import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import knex from 'knex';
import config from '../../knexfile.js';
import { up as upCinemas } from '../../migrations/001_cinemas.js';
import { up as upUsers } from '../../migrations/002_users.js';
import { up as upCatalog } from '../../migrations/003_catalog.js';
import { up as upBooking } from '../../migrations/004_booking.js';
import { AppError } from '../../src/utils/app-error.js';
import { hashOpaqueToken } from '../../src/utils/opaque-token.js';
import { createSeatHoldService } from '../../src/modules/booking/seat-hold.service.js';

const NOW_ISO = '2026-12-25T12:00:00.000Z';
const NOW = new Date(NOW_ISO);
const DEFAULT_PRICES = { standard: 80000, vip: 100000, couple: 190000 };

let adminDb;
let testDb;
let schema;

function createConnectionString() {
  const connectionString = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString || new URL(connectionString).pathname !== '/cinema_core_test') {
    throw new Error('Set TEST_DATABASE_URL to the cinema_core_test database.');
  }
  return connectionString;
}

beforeAll(() => {
  const connectionString = createConnectionString();
  adminDb = knex({
    ...config.test,
    connection: { ...config.test.connection, connectionString },
  });
});

afterEach(async () => {
  if (testDb) {
    await testDb.destroy();
    testDb = undefined;
  }
  if (schema) {
    await adminDb.raw('DROP SCHEMA IF EXISTS ?? CASCADE', [schema]);
    schema = undefined;
  }
});

afterAll(async () => {
  await adminDb?.destroy();
});

async function setupIsolatedPool() {
  const connectionString = createConnectionString();
  schema = `seat_hold_${randomUUID().replaceAll('-', '')}`;
  await adminDb.schema.createSchema(schema);

  testDb = knex({
    ...config.test,
    searchPath: [schema, 'public'],
    pool: {
      ...config.test.pool,
      min: 1,
      max: 6,
    },
    connection: {
      ...config.test.connection,
      connectionString,
    },
  });

  const { rows } = await testDb.raw('SELECT current_schema() AS current');
  const currentSchema = rows[0]?.current;
  if (currentSchema !== schema) {
    throw new Error(`Expected current_schema() to be "${schema}", got "${currentSchema}".`);
  }

  await upCinemas(testDb);
  await upUsers(testDb);
  await upCatalog(testDb);
  await upBooking(testDb);
}

async function insert(table, values) {
  const [row] = await testDb(table).insert(values).returning('*');
  return row;
}

async function createBaseFixture() {
  const cinema = await insert('cinemas', { name: `Rạp ${randomUUID()}` });
  const room = await insert('rooms', { cinemaId: cinema.id, name: 'Phòng 1' });

  const defs = [
    { rowLabel: 'A', seatNumber: 1, type: 'standard', colSpan: 1 },
    { rowLabel: 'A', seatNumber: 2, type: 'standard', colSpan: 1 },
    { rowLabel: 'A', seatNumber: 3, type: 'standard', colSpan: 1 },
    { rowLabel: 'A', seatNumber: 4, type: 'standard', colSpan: 1 },
    { rowLabel: 'H', seatNumber: 1, type: 'couple', colSpan: 2 },
  ];

  const seats = [];
  for (const def of defs) {
    seats.push(await insert('seats', { roomId: room.id, ...def }));
  }

  const movie = await insert('movies', {
    title: 'Phim thử',
    titleSearch: 'phim thu',
    durationMinutes: 90,
    ageRating: 'P',
    status: 'now_showing',
  });

  const showtime = await insert('showtimes', {
    movieId: movie.id,
    roomId: room.id,
    startsAt: new Date('2026-12-25T15:00:00Z'),
    endsAt: new Date('2026-12-25T16:30:00Z'),
    blockedUntil: new Date('2026-12-25T16:45:00Z'),
    format: '2D',
    languageMode: 'subtitled',
    status: 'on_sale',
  });

  const user1 = await insert('users', {
    email: `u1-${randomUUID()}@example.com`,
    passwordHash: 'hash-1',
    fullName: 'Người dùng 1',
    role: 'customer',
    status: 'active',
  });
  const user2 = await insert('users', {
    email: `u2-${randomUUID()}@example.com`,
    passwordHash: 'hash-2',
    fullName: 'Người dùng 2',
    role: 'customer',
    status: 'active',
  });

  const getShowtimeForSale = vi.fn(async () => ({
    id: showtime.id,
    movieId: movie.id,
    roomId: room.id,
    cinemaId: cinema.id,
    startsAt: showtime.startsAt.toISOString(),
    endsAt: showtime.endsAt.toISOString(),
    format: '2D',
    languageMode: 'subtitled',
    status: 'on_sale',
    room: { id: room.id, name: room.name },
  }));

  const getPriceMap = vi.fn(async () => DEFAULT_PRICES);

  const service = createSeatHoldService({
    db: testDb,
    getShowtimeForSale,
    getPriceMap,
    now: () => NOW,
  });

  return { cinema, room, seats, showtime, user1, user2, service, getShowtimeForSale, getPriceMap };
}

describe('createSeatHoldService (integration)', () => {
  it('tạo hold thành công cho guest mới, trả guestToken và chỉ lưu hash trong DB', async () => {
    await setupIsolatedPool();
    const { seats, showtime, service } = await createBaseFixture();

    const result = await service.createHold({
      showtimeId: showtime.id,
      seatIds: [seats[0].id, seats[4].id],
      actor: null,
    });

    expect(typeof result.holdId).toBe('string');
    expect(result.seatIds).toEqual([seats[0].id, seats[4].id]);
    expect(result.seatAmount).toBe(270000);
    expect(result.expiresAt).toBe('2026-12-25T12:10:00.000Z');
    expect(typeof result.guestToken).toBe('string');
    expect(result.guestToken.length).toBeGreaterThanOrEqual(20);

    const rows = await testDb('seat_holds').where({ holdId: result.holdId });
    expect(rows).toHaveLength(2);
    for (const row of rows) {
      expect(row.guestTokenHash).toBe(hashOpaqueToken(result.guestToken));
      expect(row.guestTokenHash).not.toBe(result.guestToken);
      expect(row.userId).toBeNull();
    }
  });

  it('hai người tranh cùng ghế song song thì đúng một người thắng, người còn lại nhận 409', async () => {
    await setupIsolatedPool();
    const { seats, showtime, user1, user2, service } = await createBaseFixture();

    const results = await Promise.allSettled([
      service.createHold({
        showtimeId: showtime.id,
        seatIds: [seats[0].id],
        actor: { type: 'user', userId: user1.id },
      }),
      service.createHold({
        showtimeId: showtime.id,
        seatIds: [seats[0].id],
        actor: { type: 'user', userId: user2.id },
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(AppError);
    expect(rejected[0].reason.status).toBe(409);
    expect(rejected[0].reason.code).toBe('SEAT_UNAVAILABLE');
    expect(rejected[0].reason.details[0].seatId).toBe(seats[0].id);

    const rows = await testDb('seat_holds').where({ showtimeId: showtime.id });
    expect(rows).toHaveLength(1);
  });

  it('hai người giữ tập ghế giao nhau song song ngược thứ tự không deadlock', async () => {
    await setupIsolatedPool();
    const { seats, showtime, user1, user2, service } = await createBaseFixture();

    const results = await Promise.allSettled([
      service.createHold({
        showtimeId: showtime.id,
        seatIds: [seats[0].id, seats[1].id],
        actor: { type: 'user', userId: user1.id },
      }),
      service.createHold({
        showtimeId: showtime.id,
        seatIds: [seats[1].id, seats[0].id],
        actor: { type: 'user', userId: user2.id },
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason.status).toBe(409);
  });

  it('xóa hold hết hạn của đúng ghế đang xin mà không xóa hold hết hạn của ghế khác', async () => {
    await setupIsolatedPool();
    const { seats, showtime, user1, user2, service } = await createBaseFixture();

    const expiredAt = new Date('2026-12-25T11:59:59Z');
    await testDb('seat_holds').insert([
      {
        holdId: randomUUID(),
        showtimeId: showtime.id,
        seatId: seats[0].id,
        userId: user2.id,
        expiresAt: expiredAt,
      },
      {
        holdId: randomUUID(),
        showtimeId: showtime.id,
        seatId: seats[2].id,
        userId: user2.id,
        expiresAt: expiredAt,
      },
    ]);

    const result = await service.createHold({
      showtimeId: showtime.id,
      seatIds: [seats[0].id],
      actor: { type: 'user', userId: user1.id },
    });

    expect(result.seatIds).toEqual([seats[0].id]);

    const seat0Holds = await testDb('seat_holds').where({
      showtimeId: showtime.id,
      seatId: seats[0].id,
    });
    expect(seat0Holds).toHaveLength(1);
    expect(seat0Holds[0].userId).toBe(user1.id);

    const seat2Holds = await testDb('seat_holds').where({
      showtimeId: showtime.id,
      seatId: seats[2].id,
    });
    expect(seat2Holds).toHaveLength(1);
    expect(seat2Holds[0].userId).toBe(user2.id);
  });

  it('thay hold cũ của cùng người khi giữ ghế mới hợp lệ', async () => {
    await setupIsolatedPool();
    const { seats, showtime, user1, service } = await createBaseFixture();

    const first = await service.createHold({
      showtimeId: showtime.id,
      seatIds: [seats[0].id],
      actor: { type: 'user', userId: user1.id },
    });

    const second = await service.createHold({
      showtimeId: showtime.id,
      seatIds: [seats[0].id, seats[1].id],
      actor: { type: 'user', userId: user1.id },
    });

    expect(second.holdId).not.toBe(first.holdId);

    const rows = await testDb('seat_holds').where({ showtimeId: showtime.id, userId: user1.id });
    expect(rows.map((r) => r.seatId).sort()).toEqual([seats[0].id, seats[1].id].sort());
  });

  it('rollback giữ nguyên hold cũ nếu lần giữ mới thất bại (409 hoặc 422 ghế lẻ)', async () => {
    await setupIsolatedPool();
    const { seats, showtime, user1, user2, service } = await createBaseFixture();

    const first = await service.createHold({
      showtimeId: showtime.id,
      seatIds: [seats[0].id],
      actor: { type: 'user', userId: user1.id },
    });

    // user2 giữ ghế A4
    await service.createHold({
      showtimeId: showtime.id,
      seatIds: [seats[3].id],
      actor: { type: 'user', userId: user2.id },
    });

    // user1 thử giành A4 -> 409
    await expect(
      service.createHold({
        showtimeId: showtime.id,
        seatIds: [seats[3].id],
        actor: { type: 'user', userId: user1.id },
      }),
    ).rejects.toMatchObject({ status: 409, code: 'SEAT_UNAVAILABLE' });

    // user1 chọn A2 -> hold cũ A1 được coi là trống, nên A1 và A3 thành ghế lẻ -> 422
    await expect(
      service.createHold({
        showtimeId: showtime.id,
        seatIds: [seats[1].id],
        actor: { type: 'user', userId: user1.id },
      }),
    ).rejects.toMatchObject({ status: 422, code: 'INVALID_SEAT_SELECTION' });

    // Hold cũ của user1 vẫn còn nguyên.
    const user1Rows = await testDb('seat_holds').where({
      showtimeId: showtime.id,
      userId: user1.id,
    });
    expect(user1Rows).toHaveLength(1);
    expect(user1Rows[0].holdId).toBe(first.holdId);
    expect(user1Rows[0].seatId).toBe(seats[0].id);
  });

  it('ghế đã bán (ticket chưa hủy) trả 409 SEAT_UNAVAILABLE kèm danh sách ghế', async () => {
    await setupIsolatedPool();
    const { seats, showtime, user1, user2, service } = await createBaseFixture();

    const booking = await insert('bookings', {
      code: `B${randomUUID().replaceAll('-', '').slice(0, 7).toUpperCase()}`,
      userId: user2.id,
      contactName: 'Người dùng 2',
      contactEmail: user2.email,
      contactPhone: '0901234567',
      showtimeId: showtime.id,
      status: 'confirmed',
      seatAmount: 80000,
      comboAmount: 0,
      totalAmount: 80000,
      refundAmount: 0,
      expiresAt: new Date('2026-12-25T12:10:00Z'),
    });

    await insert('tickets', {
      bookingId: booking.id,
      showtimeId: showtime.id,
      seatId: seats[0].id,
      ticketCode: randomUUID().replaceAll('-', '').slice(0, 20),
      seatLabel: 'A1',
      price: 80000,
      status: 'valid',
    });

    await expect(
      service.createHold({
        showtimeId: showtime.id,
        seatIds: [seats[0].id, seats[1].id],
        actor: { type: 'user', userId: user1.id },
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'SEAT_UNAVAILABLE',
      details: [{ field: 'seatIds', seatId: seats[0].id, message: expect.any(String) }],
    });
  });

  it('guest đã có guestTokenHash thì không sinh token mới trong response', async () => {
    await setupIsolatedPool();
    const { seats, showtime, service } = await createBaseFixture();

    const existingHash = hashOpaqueToken('existing-guest-token');
    const result = await service.createHold({
      showtimeId: showtime.id,
      seatIds: [seats[0].id],
      actor: { type: 'guest', guestTokenHash: existingHash },
    });

    expect(result).not.toHaveProperty('guestToken');

    const rows = await testDb('seat_holds').where({ holdId: result.holdId });
    expect(rows[0].guestTokenHash).toBe(existingHash);
  });

  it('đổi ghế khi đang có hold cũ: hold cũ được coi là trống nên không báo ghế lẻ sai', async () => {
    await setupIsolatedPool();
    const { seats, showtime, user1, service } = await createBaseFixture();

    // Giữ A1 trước.
    const first = await service.createHold({
      showtimeId: showtime.id,
      seatIds: [seats[0].id],
      actor: { type: 'user', userId: user1.id },
    });

    // Đổi sang A3+A4: nếu A1 còn bị tính là chiếm chỗ thì A2 sẽ bị báo ghế lẻ 422.
    // Vì A1 là hold cũ của chính user1 (sẽ bị thay), thao tác phải thành công.
    const second = await service.createHold({
      showtimeId: showtime.id,
      seatIds: [seats[2].id, seats[3].id],
      actor: { type: 'user', userId: user1.id },
    });

    expect(second.holdId).not.toBe(first.holdId);
    const rows = await testDb('seat_holds').where({ showtimeId: showtime.id, userId: user1.id });
    expect(rows.map((r) => r.seatId).sort()).toEqual([seats[2].id, seats[3].id].sort());
  });

  it('hai transaction song song chọn ghế khác nhau cùng hàng tạo ghế lẻ thì chỉ một thành công', async () => {
    await setupIsolatedPool();
    const { seats, showtime, user1, user2, service } = await createBaseFixture();

    // Hàng A có 4 ghế (A1..A4). Chọn A1 và A3 song song sẽ để lại A2 là ghế lẻ -> chỉ 1 người thắng.
    // (Nếu chỉ chọn 1 ghế ở đầu hàng: A1 lẻ A2? Không — A1..A4 để trống A2, A3, A4 thì A1 hợp lệ;
    //  còn nếu A4 đã bán thì A1 và A3 đều hợp lệ riêng lẻ nhưng cùng nhau sẽ để lẻ A2.)
    await testDb('seat_holds').insert({
      holdId: randomUUID(),
      showtimeId: showtime.id,
      seatId: seats[3].id,
      userId: (
        await insert('users', {
          email: `u3-${randomUUID()}@example.com`,
          passwordHash: 'hash-3',
          fullName: 'Người dùng 3',
          role: 'customer',
          status: 'active',
        })
      ).id,
      expiresAt: new Date('2026-12-25T12:10:00Z'),
    });

    // Chèn thêm A1 và A3? Đúng bài: A1..A4 (A4 đang giữ):
    // - user1 chọn A1 -> còn trống A2, A3 (2 ghế liên tiếp -> HỢP LỆ)
    // - user2 chọn A3 -> còn trống A1, A2 (2 ghế liên tiếp -> HỢP LỆ)
    // - Nếu CẢ HAI cùng commit -> chỉ còn trống A2 ở giữa A1 và A3 (GHẾ LẺ!)
    const results = await Promise.allSettled([
      service.createHold({
        showtimeId: showtime.id,
        seatIds: [seats[0].id],
        actor: { type: 'user', userId: user1.id },
      }),
      service.createHold({
        showtimeId: showtime.id,
        seatIds: [seats[2].id],
        actor: { type: 'user', userId: user2.id },
      }),
    ]);

    const fulfilled = results.filter((r) => r.status === 'fulfilled');
    const rejected = results.filter((r) => r.status === 'rejected');

    expect(fulfilled).toHaveLength(1);
    expect(rejected).toHaveLength(1);
    expect(rejected[0].reason).toBeInstanceOf(AppError);
    expect(rejected[0].reason.status).toBe(422);
    expect(rejected[0].reason.code).toBe('INVALID_SEAT_SELECTION');
  });

  it('hold đã gắn booking pending_payment: giữ ghế khác vẫn giữ nguyên hold đó, xin đúng ghế đó trả 409', async () => {
    await setupIsolatedPool();
    const { seats, showtime, user1, service } = await createBaseFixture();

    const booking = await insert('bookings', {
      code: `P${randomUUID().replaceAll('-', '').slice(0, 7).toUpperCase()}`,
      userId: user1.id,
      contactName: 'Người dùng 1',
      contactEmail: user1.email,
      contactPhone: '0901234567',
      showtimeId: showtime.id,
      status: 'pending_payment',
      seatAmount: 80000,
      comboAmount: 0,
      totalAmount: 80000,
      refundAmount: 0,
      expiresAt: new Date('2026-12-25T12:10:00Z'),
    });

    const bookingHoldId = randomUUID();
    await testDb('seat_holds').insert({
      holdId: bookingHoldId,
      showtimeId: showtime.id,
      seatId: seats[0].id,
      userId: user1.id,
      bookingId: booking.id,
      expiresAt: new Date('2026-12-25T12:10:00Z'),
    });

    // Xin đúng ghế A1 đang gắn với booking pending_payment của chính user1 -> 409.
    await expect(
      service.createHold({
        showtimeId: showtime.id,
        seatIds: [seats[0].id],
        actor: { type: 'user', userId: user1.id },
      }),
    ).rejects.toMatchObject({
      status: 409,
      code: 'SEAT_UNAVAILABLE',
      details: [{ field: 'seatIds', seatId: seats[0].id, message: expect.any(String) }],
    });

    // Giữ cặp ghế khác hợp lệ (A3+A4): thành công và hold gắn booking trên A1 vẫn còn nguyên.
    const nextHold = await service.createHold({
      showtimeId: showtime.id,
      seatIds: [seats[2].id, seats[3].id],
      actor: { type: 'user', userId: user1.id },
    });

    const bookingHoldRows = await testDb('seat_holds').where({ holdId: bookingHoldId });
    expect(bookingHoldRows).toHaveLength(1);
    expect(bookingHoldRows[0].seatId).toBe(seats[0].id);
    expect(bookingHoldRows[0].bookingId).toBe(booking.id);

    const newHoldRows = await testDb('seat_holds').where({ holdId: nextHold.holdId });
    expect(newHoldRows.map((r) => r.seatId).sort()).toEqual([seats[2].id, seats[3].id].sort());
  });
});
