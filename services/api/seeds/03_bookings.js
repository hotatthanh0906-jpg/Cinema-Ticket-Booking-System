import crypto from 'node:crypto';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;
const PRNG_SEED = 42;
const PAST_CONFIRMED_EXTRA_COUNT = 39; // + SEEDAA02 = 40 confirmed trong 14 ngày qua
const PAST_CANCELLED_EXTRA_COUNT = 4; // + SEEDAA03 = 5 cancelled trong 14 ngày qua
const FUTURE_CONFIRMED_EXTRA_COUNT = 4; // + SEEDAA01 = 5 confirmed sắp chiếu

const GUEST_TOKEN_SEED_PREFIX = 'seed-booking-guest-';

/**
 * PRNG xác định (Mulberry32) với seed cố định `42` theo docs/spec/05-env-and-seed.md.
 */
function createRng(seed = PRNG_SEED) {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), 1 | state);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

function hashGuestToken(key) {
  return crypto.createHash('sha256').update(`${GUEST_TOKEN_SEED_PREFIX}${key}`).digest('hex');
}

function pad(num, length) {
  return String(num).padStart(length, '0');
}

function makePaymentUuid(seq) {
  return `93000000-0000-4000-8000-${pad(seq, 12)}`;
}

function makeTicketCode(prefix, seq, seatIdx) {
  return `SEED${prefix}${pad(seq, 6)}${pad(seatIdx, 2)}00000`;
}

function getDayType(date) {
  const vnDay = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Ho_Chi_Minh',
    weekday: 'short',
  }).format(date);
  return vnDay === 'Sat' || vnDay === 'Sun' ? 'weekend' : 'weekday';
}

async function resolveSeatPrice(trx, { cinemaId, format, seatType, startsAt }, cache) {
  const dayType = getDayType(new Date(startsAt));
  const key = `${cinemaId}:${format}:${seatType}:${dayType}`;
  if (cache.has(key)) {
    return cache.get(key);
  }
  const specific = await trx('price_rules')
    .where({ cinemaId, format, seatType, dayType })
    .first('price');
  if (specific) {
    const price = Number(specific.price);
    cache.set(key, price);
    return price;
  }
  const fallback = await trx('price_rules')
    .whereNull('cinema_id')
    .andWhere({ format, seatType, dayType })
    .first('price');
  const price = fallback ? Number(fallback.price) : 80_000;
  cache.set(key, price);
  return price;
}

async function insertSeedBooking(trx, spec, now) {
  const existing = await trx('bookings').where({ code: spec.code }).first('id');
  if (existing) {
    return { inserted: false, id: existing.id };
  }

  // Kiểm tra chéo CẢ HAI bảng tickets (vé chưa hủy) và seat_holds (hold còn hạn / mọi hold nếu mẫu tạo hold)
  // để không đụng dữ liệu đã có trên DB (hai ràng buộc UNIQUE chỉ có hiệu lực trong từng bảng riêng).
  const seatIds = spec.seats.map((seat) => seat.id);
  const occupiesSeats =
    Boolean(spec.seatHold) ||
    Boolean(spec.tickets?.some((ticket) => ticket.status !== 'cancelled'));

  if (occupiesSeats) {
    const takenTicket = await trx('tickets')
      .where({ showtimeId: spec.showtime.id })
      .whereIn('seat_id', seatIds)
      .whereNot('status', 'cancelled')
      .first('id');
    if (takenTicket) {
      return { inserted: false, skippedReason: 'seat_ticket_taken' };
    }

    const holdQuery = trx('seat_holds')
      .where({ showtimeId: spec.showtime.id })
      .whereIn('seat_id', seatIds);
    if (!spec.seatHold) {
      holdQuery.andWhere('expires_at', '>', now);
    }
    const takenHold = await holdQuery.first('id');
    if (takenHold) {
      return { inserted: false, skippedReason: 'seat_hold_taken' };
    }
  }

  const seatAmount = spec.seats.reduce((sum, seat) => sum + seat.price, 0);
  const comboAmount = spec.combos.reduce((sum, combo) => sum + combo.unitPrice * combo.quantity, 0);
  const totalAmount = seatAmount + comboAmount;

  const [booking] = await trx('bookings')
    .insert({
      code: spec.code,
      userId: null,
      guestTokenHash: spec.guestTokenHash,
      contactName: spec.contactName,
      contactEmail: spec.contactEmail,
      contactPhone: spec.contactPhone,
      showtimeId: spec.showtime.id,
      status: spec.status,
      seatAmount,
      comboAmount,
      totalAmount,
      refundAmount: spec.refundFull ? totalAmount : 0,
      refundDueAmount: spec.refundFull ? totalAmount : 0,
      confirmedPaymentId: spec.confirmedPaymentId ?? null,
      expiresAt: spec.expiresAt,
      confirmedAt: spec.confirmedAt ?? null,
      cancelledAt: spec.cancelledAt ?? null,
    })
    .returning('id');

  const bookingId = booking.id;

  await trx('booking_seats').insert(
    spec.seats.map((seat) => ({
      bookingId,
      seatId: seat.id,
      seatLabel: `${seat.rowLabel}${seat.seatNumber}`,
      seatType: seat.type,
      price: seat.price,
    })),
  );

  if (spec.combos.length > 0) {
    await trx('booking_combos').insert(
      spec.combos.map((combo) => ({
        bookingId,
        comboId: combo.id,
        name: combo.name,
        quantity: combo.quantity,
        unitPrice: combo.unitPrice,
      })),
    );
  }

  if (spec.tickets?.length > 0) {
    await trx('tickets').insert(
      spec.tickets.map((ticket) => ({
        bookingId,
        showtimeId: spec.showtime.id,
        seatId: ticket.seat.id,
        ticketCode: ticket.ticketCode,
        seatLabel: `${ticket.seat.rowLabel}${ticket.seat.seatNumber}`,
        price: ticket.seat.price,
        status: ticket.status,
        checkedInAt: ticket.checkedInAt ?? null,
        checkedInBy: null,
      })),
    );
  }

  if (spec.seatHold) {
    await trx('seat_holds').insert(
      spec.seats.map((seat) => ({
        holdId: spec.seatHold.holdId,
        showtimeId: spec.showtime.id,
        seatId: seat.id,
        userId: null,
        guestTokenHash: spec.guestTokenHash,
        bookingId,
        expiresAt: spec.expiresAt,
      })),
    );
  }

  if (spec.payment) {
    await trx('booking_payments').insert({
      bookingId,
      paymentId: spec.payment.paymentId,
      amount: totalAmount,
      status: spec.payment.status,
    });
  }

  return { inserted: true, id: bookingId };
}

function takeNextFreeSeats(roomSeats, usedSeatKeys, showtimeId, count) {
  const picked = [];
  for (const seat of roomSeats) {
    const key = `${showtimeId}:${seat.id}`;
    if (!usedSeatKeys.has(key)) {
      picked.push(seat);
      if (picked.length === count) {
        break;
      }
    }
  }
  if (picked.length < count) {
    return null;
  }
  for (const seat of picked) {
    usedSeatKeys.add(`${showtimeId}:${seat.id}`);
  }
  return picked;
}

/**
 * Seed dữ liệu mẫu đặt chỗ (chỉ khách vãng lai vì `02_users.js` chưa có trên `main`).
 * - Idempotent theo khóa tự nhiên `bookings.code` (chạy lại không nhân đôi).
 * - PRNG cố định `seed = 42` theo `docs/spec/05-env-and-seed.md`:
 *     - 40 đơn `confirmed` cho các suất trong 14 ngày qua (`SEEDAA02` + `SEEDP001`..`SEEDP039`), một phần vé `checked_in`.
 *     - 5 đơn `cancelled` (`SEEDAA03` + `SEEDC001`..`SEEDC004`), đã hoàn tiền đủ 100%, payment `refunded`.
 *     - 5 đơn `confirmed` cho các suất sắp chiếu (`SEEDAA01` + `SEEDF001`..`SEEDF004`).
 *     - 1 đơn `pending_payment` (`SEEDAA04`), KHÔNG tạo `booking_payments` để tạo payment thật không vướng `uq_booking_payments_open`.
 *     - 1 đơn `expired` (`SEEDAA05`), chỉ có payment `failed`.
 * - Không chạm dữ liệu đã có: kiểm tra chéo cả `tickets` chưa hủy và `seat_holds` còn hiệu lực.
 */
/**
 * Chọn suất chiếu mẫu theo thứ tự hoàn toàn xác định (tie-break bằng `st.id ASC`)
 * để khi nhiều phòng trùng `starts_at`, seed và test luôn chọn đúng cùng một suất.
 */
export async function selectSeedShowtimes(trx, nowMs = Date.now()) {
  const minFutureStart = new Date(nowMs + DAY_MS);
  const maxPastStart = new Date(nowMs - DAY_MS);
  const minPastStart = new Date(nowMs - 14 * DAY_MS);

  const futureShowtimes = await trx('showtimes as st')
    .join('rooms as r', 'r.id', 'st.room_id')
    .select('st.id', 'st.room_id', 'st.starts_at', 'st.format', 'r.cinema_id')
    .where('st.status', 'on_sale')
    .andWhere('st.starts_at', '>=', minFutureStart)
    .orderBy([
      { column: 'st.starts_at', order: 'asc' },
      { column: 'st.id', order: 'asc' },
    ])
    .limit(20);

  const pastShowtimes = await trx('showtimes as st')
    .join('rooms as r', 'r.id', 'st.room_id')
    .select('st.id', 'st.room_id', 'st.starts_at', 'st.format', 'r.cinema_id')
    .where('st.status', 'completed')
    .andWhere('st.starts_at', '>=', minPastStart)
    .andWhere('st.starts_at', '<=', maxPastStart)
    .orderBy([
      { column: 'st.starts_at', order: 'desc' },
      { column: 'st.id', order: 'asc' },
    ])
    .limit(60);

  return { futureShowtimes, pastShowtimes };
}

/**
 * Chọn danh sách ghế `standard` theo thứ tự xác định (`room_id`, `row_label`, `seat_number`, `id`).
 */
export async function selectStandardSeatsByRoom(trx, roomIds) {
  if (!roomIds || roomIds.length === 0) {
    return new Map();
  }
  const allSeatsRaw = await trx('seats')
    .select('id', 'room_id', 'row_label', 'seat_number', 'type')
    .whereIn('room_id', roomIds)
    .andWhere('type', 'standard')
    .orderBy([
      { column: 'room_id', order: 'asc' },
      { column: 'row_label', order: 'asc' },
      { column: 'seat_number', order: 'asc' },
      { column: 'id', order: 'asc' },
    ]);

  const seatsByRoom = new Map();
  for (const seat of allSeatsRaw) {
    if (!seatsByRoom.has(seat.roomId)) {
      seatsByRoom.set(seat.roomId, []);
    }
    seatsByRoom.get(seat.roomId).push(seat);
  }
  return seatsByRoom;
}

export async function seed(knex) {
  await knex.transaction(async (trx) => {
    const nowMs = Date.now();
    const now = new Date(nowMs);
    const rng = createRng(PRNG_SEED);
    const priceCache = new Map();

    const { futureShowtimes, pastShowtimes } = await selectSeedShowtimes(trx, nowMs);

    const futureShowtime = futureShowtimes[0];
    const pastShowtime = pastShowtimes[0];

    if (!futureShowtime || !pastShowtime) {
      console.warn('Skipping 03_bookings seed: required showtimes from 01_catalog not found.');
      return;
    }

    const roomIds = [
      ...new Set([...futureShowtimes, ...pastShowtimes].map((showtime) => showtime.roomId)),
    ];
    const seatsByRoom = await selectStandardSeatsByRoom(trx, roomIds);

    const futureSeatsRaw = seatsByRoom.get(futureShowtime.roomId) ?? [];
    const pastSeatsRaw = seatsByRoom.get(pastShowtime.roomId) ?? [];

    if (futureSeatsRaw.length < 4 || pastSeatsRaw.length < 3) {
      console.warn('Skipping 03_bookings seed: insufficient seats from 01_catalog.');
      return;
    }

    const futurePrice = await resolveSeatPrice(
      trx,
      {
        cinemaId: futureShowtime.cinemaId,
        format: futureShowtime.format,
        seatType: 'standard',
        startsAt: futureShowtime.startsAt,
      },
      priceCache,
    );
    const pastPrice = await resolveSeatPrice(
      trx,
      {
        cinemaId: pastShowtime.cinemaId,
        format: pastShowtime.format,
        seatType: 'standard',
        startsAt: pastShowtime.startsAt,
      },
      priceCache,
    );

    const futureSeats = futureSeatsRaw.map((seat) => ({ ...seat, price: futurePrice }));
    const pastSeats = pastSeatsRaw.map((seat) => ({ ...seat, price: pastPrice }));

    const comboRow = await trx('combos')
      .select('id', 'name', 'price')
      .where({ name: 'Combo 1 người', isActive: true })
      .first();
    const sampleCombo = comboRow
      ? [{ id: comboRow.id, name: comboRow.name, unitPrice: Number(comboRow.price), quantity: 1 }]
      : [];

    const pastStartMs = new Date(pastShowtime.startsAt).getTime();

    const specs = [
      // 1. Confirmed (tương lai >= 24h, chưa soát vé — CHỈ ĐỂ TRA CỨU, KHÔNG DEMO HỦY
      //    vì paymentId chưa được seed bên services/payment của mảng 4).
      {
        code: 'SEEDAA01',
        guestTokenHash: hashGuestToken('confirmed'),
        contactName: 'Khách Mẫu Xác Nhận',
        contactEmail: 'khach.confirmed@example.com',
        contactPhone: '+84900000001',
        showtime: futureShowtime,
        status: 'confirmed',
        seats: [futureSeats[0], futureSeats[1]],
        combos: sampleCombo,
        confirmedPaymentId: '93000000-0000-4000-8000-000000000001',
        expiresAt: new Date(nowMs - 50 * 60_000),
        confirmedAt: new Date(nowMs - HOUR_MS),
        tickets: [
          { seat: futureSeats[0], ticketCode: 'SEEDTKT0000000000001', status: 'valid' },
          { seat: futureSeats[1], ticketCode: 'SEEDTKT0000000000002', status: 'valid' },
        ],
        payment: {
          paymentId: '93000000-0000-4000-8000-000000000001',
          status: 'succeeded',
        },
      },
      // 2. Confirmed (suất quá khứ, có vé đã soát checked_in)
      {
        code: 'SEEDAA02',
        guestTokenHash: hashGuestToken('checked-in'),
        contactName: 'Khách Mẫu Đã Soát',
        contactEmail: 'khach.checkedin@example.com',
        contactPhone: '+84900000002',
        showtime: pastShowtime,
        status: 'confirmed',
        seats: [pastSeats[0], pastSeats[1]],
        combos: [],
        confirmedPaymentId: '93000000-0000-4000-8000-000000000002',
        expiresAt: new Date(pastStartMs - 110 * 60_000),
        confirmedAt: new Date(pastStartMs - 2 * HOUR_MS),
        tickets: [
          {
            seat: pastSeats[0],
            ticketCode: 'SEEDTKT0000000000003',
            status: 'checked_in',
            checkedInAt: new Date(pastStartMs - 15 * 60_000),
          },
          { seat: pastSeats[1], ticketCode: 'SEEDTKT0000000000004', status: 'valid' },
        ],
        payment: {
          paymentId: '93000000-0000-4000-8000-000000000002',
          status: 'succeeded',
        },
      },
      // 3. Cancelled (đã hoàn tiền đủ 100%, payment refunded nên job không gọi Payment)
      {
        code: 'SEEDAA03',
        guestTokenHash: hashGuestToken('cancelled'),
        contactName: 'Khách Mẫu Đã Hủy',
        contactEmail: 'khach.cancelled@example.com',
        contactPhone: '+84900000003',
        showtime: pastShowtime,
        status: 'cancelled',
        refundFull: true,
        seats: [pastSeats[2]],
        combos: [],
        confirmedPaymentId: '93000000-0000-4000-8000-000000000003',
        expiresAt: new Date(pastStartMs - 47 * HOUR_MS),
        confirmedAt: new Date(pastStartMs - 48 * HOUR_MS),
        cancelledAt: new Date(pastStartMs - 24 * HOUR_MS),
        tickets: [{ seat: pastSeats[2], ticketCode: 'SEEDTKT0000000000005', status: 'cancelled' }],
        payment: {
          paymentId: '93000000-0000-4000-8000-000000000003',
          status: 'refunded',
        },
      },
      // 4. Pending payment (expires_at +24h để job hết hạn không tự hủy ngay;
      //    không tạo booking_payments để có thể tạo payment thật qua API).
      {
        code: 'SEEDAA04',
        guestTokenHash: hashGuestToken('pending'),
        contactName: 'Khách Mẫu Chờ Thanh Toán',
        contactEmail: 'khach.pending@example.com',
        contactPhone: '+84900000004',
        showtime: futureShowtime,
        status: 'pending_payment',
        seats: [futureSeats[2]],
        combos: [],
        expiresAt: new Date(nowMs + DAY_MS),
        seatHold: { holdId: '94000000-0000-4000-8000-000000000004' },
      },
      // 5. Expired (không có payment succeeded nên job hoàn tiền bỏ qua)
      {
        code: 'SEEDAA05',
        guestTokenHash: hashGuestToken('expired'),
        contactName: 'Khách Mẫu Hết Hạn',
        contactEmail: 'khach.expired@example.com',
        contactPhone: '+84900000005',
        showtime: futureShowtime,
        status: 'expired',
        seats: [futureSeats[3]],
        combos: [],
        expiresAt: new Date(nowMs - 2 * HOUR_MS),
        payment: {
          paymentId: '93000000-0000-4000-8000-000000000005',
          status: 'failed',
        },
      },
    ];

    const usedSeatKeys = new Set();
    for (const spec of specs) {
      if (spec.status !== 'expired') {
        for (const seat of spec.seats) {
          usedSeatKeys.add(`${spec.showtime.id}:${seat.id}`);
        }
      }
    }

    // 39 đơn confirmed quá khứ (+ SEEDAA02 = 40 đơn), phân bố trên các suất completed trong 14 ngày qua
    for (let i = 1; i <= PAST_CONFIRMED_EXTRA_COUNT; i += 1) {
      const showtime = pastShowtimes[i % pastShowtimes.length];
      const seatCount = 1 + Math.floor(rng() * 3); // 1..3 ghế
      const picked = takeNextFreeSeats(
        seatsByRoom.get(showtime.roomId) ?? [],
        usedSeatKeys,
        showtime.id,
        seatCount,
      );
      if (!picked) continue;

      const unitPrice = await resolveSeatPrice(
        trx,
        {
          cinemaId: showtime.cinemaId,
          format: showtime.format,
          seatType: 'standard',
          startsAt: showtime.startsAt,
        },
        priceCache,
      );
      const pricedSeats = picked.map((seat) => ({ ...seat, price: unitPrice }));
      const stMs = new Date(showtime.startsAt).getTime();
      const paymentId = makePaymentUuid(100 + i);
      const useCombo = sampleCombo.length > 0 && rng() < 0.45;
      const isCheckedIn = rng() < 0.45;

      specs.push({
        code: `SEEDP${pad(i, 3)}`,
        guestTokenHash: hashGuestToken(`past-confirmed-${i}`),
        contactName: `Khách Báo Cáo ${i}`,
        contactEmail: `khach.past.${i}@example.com`,
        contactPhone: `+8491000${pad(i, 4)}`,
        showtime,
        status: 'confirmed',
        seats: pricedSeats,
        combos: useCombo ? sampleCombo : [],
        confirmedPaymentId: paymentId,
        expiresAt: new Date(stMs - 110 * 60_000),
        confirmedAt: new Date(stMs - 2 * HOUR_MS),
        tickets: pricedSeats.map((seat, idx) => ({
          seat,
          ticketCode: makeTicketCode('PP', i, idx + 1),
          status: isCheckedIn && idx === 0 ? 'checked_in' : 'valid',
          checkedInAt: isCheckedIn && idx === 0 ? new Date(stMs - 15 * 60_000) : null,
        })),
        payment: { paymentId, status: 'succeeded' },
      });
    }

    // 4 đơn cancelled quá khứ (+ SEEDAA03 = 5 đơn), refund đủ 100%, payment refunded
    for (let i = 1; i <= PAST_CANCELLED_EXTRA_COUNT; i += 1) {
      const showtime = pastShowtimes[(i * 7) % pastShowtimes.length];
      const picked = takeNextFreeSeats(
        seatsByRoom.get(showtime.roomId) ?? [],
        usedSeatKeys,
        showtime.id,
        1,
      );
      if (!picked) continue;

      const unitPrice = await resolveSeatPrice(
        trx,
        {
          cinemaId: showtime.cinemaId,
          format: showtime.format,
          seatType: 'standard',
          startsAt: showtime.startsAt,
        },
        priceCache,
      );
      const pricedSeats = picked.map((seat) => ({ ...seat, price: unitPrice }));
      const stMs = new Date(showtime.startsAt).getTime();
      const paymentId = makePaymentUuid(200 + i);

      specs.push({
        code: `SEEDC${pad(i, 3)}`,
        guestTokenHash: hashGuestToken(`past-cancelled-${i}`),
        contactName: `Khách Đã Hủy ${i}`,
        contactEmail: `khach.cancel.${i}@example.com`,
        contactPhone: `+8492000${pad(i, 4)}`,
        showtime,
        status: 'cancelled',
        refundFull: true,
        seats: pricedSeats,
        combos: [],
        confirmedPaymentId: paymentId,
        expiresAt: new Date(stMs - 47 * HOUR_MS),
        confirmedAt: new Date(stMs - 48 * HOUR_MS),
        cancelledAt: new Date(stMs - 24 * HOUR_MS),
        tickets: pricedSeats.map((seat, idx) => ({
          seat,
          ticketCode: makeTicketCode('CC', i, idx + 1),
          status: 'cancelled',
        })),
        payment: { paymentId, status: 'refunded' },
      });
    }

    // 4 đơn confirmed sắp chiếu (+ SEEDAA01 = 5 đơn)
    for (let i = 1; i <= FUTURE_CONFIRMED_EXTRA_COUNT; i += 1) {
      const showtime = futureShowtimes[i % futureShowtimes.length];
      const picked = takeNextFreeSeats(
        seatsByRoom.get(showtime.roomId) ?? [],
        usedSeatKeys,
        showtime.id,
        2,
      );
      if (!picked) continue;

      const unitPrice = await resolveSeatPrice(
        trx,
        {
          cinemaId: showtime.cinemaId,
          format: showtime.format,
          seatType: 'standard',
          startsAt: showtime.startsAt,
        },
        priceCache,
      );
      const pricedSeats = picked.map((seat) => ({ ...seat, price: unitPrice }));
      const paymentId = makePaymentUuid(300 + i);

      specs.push({
        code: `SEEDF${pad(i, 3)}`,
        guestTokenHash: hashGuestToken(`future-confirmed-${i}`),
        contactName: `Khách Sắp Chiếu ${i}`,
        contactEmail: `khach.future.${i}@example.com`,
        contactPhone: `+8493000${pad(i, 4)}`,
        showtime,
        status: 'confirmed',
        seats: pricedSeats,
        combos: i % 2 === 1 ? sampleCombo : [],
        confirmedPaymentId: paymentId,
        expiresAt: new Date(nowMs - 50 * 60_000),
        confirmedAt: new Date(nowMs - HOUR_MS),
        tickets: pricedSeats.map((seat, idx) => ({
          seat,
          ticketCode: makeTicketCode('FF', i, idx + 1),
          status: 'valid',
        })),
        payment: { paymentId, status: 'succeeded' },
      });
    }

    for (const spec of specs) {
      await insertSeedBooking(trx, spec, now);
    }
  });
}
