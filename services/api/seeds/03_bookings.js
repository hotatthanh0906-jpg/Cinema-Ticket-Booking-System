import crypto from 'node:crypto';

const HOUR_MS = 3_600_000;
const DAY_MS = 86_400_000;

const GUEST_TOKEN_SEED_PREFIX = 'seed-booking-guest-';

function hashGuestToken(key) {
  return crypto.createHash('sha256').update(`${GUEST_TOKEN_SEED_PREFIX}${key}`).digest('hex');
}

function getDayType(date) {
  const vnDay = new Intl.DateTimeFormat('en-US', {
    timeZone: 'Asia/Ho_Chi_Minh',
    weekday: 'short',
  }).format(date);
  return vnDay === 'Sat' || vnDay === 'Sun' ? 'weekend' : 'weekday';
}

async function resolveSeatPrice(trx, { cinemaId, format, seatType, startsAt }) {
  const dayType = getDayType(new Date(startsAt));
  const specific = await trx('price_rules')
    .where({ cinemaId, format, seatType, dayType })
    .first('price');
  if (specific) {
    return Number(specific.price);
  }
  const fallback = await trx('price_rules')
    .whereNull('cinema_id')
    .andWhere({ format, seatType, dayType })
    .first('price');
  return fallback ? Number(fallback.price) : 80_000;
}

async function insertSeedBooking(trx, spec) {
  const existing = await trx('bookings').where({ code: spec.code }).first('id');
  if (existing) {
    return { inserted: false, id: existing.id };
  }

  // Không ghi đè ghế đã có vé chưa hủy hoặc đang bị giữ (trường hợp DB đã có dữ liệu demo khác).
  const seatIds = spec.seats.map((seat) => seat.id);
  if (spec.tickets?.some((ticket) => ticket.status !== 'cancelled')) {
    const takenTicket = await trx('tickets')
      .where({ showtimeId: spec.showtime.id })
      .whereIn('seat_id', seatIds)
      .whereNot('status', 'cancelled')
      .first('id');
    if (takenTicket) {
      return { inserted: false, skippedReason: 'seat_ticket_taken' };
    }
  }
  if (spec.seatHold) {
    const takenHold = await trx('seat_holds')
      .where({ showtimeId: spec.showtime.id })
      .whereIn('seat_id', seatIds)
      .first('id');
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

/**
 * Seed dữ liệu mẫu đặt chỗ (chỉ khách vãng lai vì `02_users.js` chưa có trên `main`).
 * - Idempotent theo khóa tự nhiên `bookings.code` (chạy lại không nhân đôi).
 * - Mọi mốc thời gian tính theo thời điểm chạy seed (`now`).
 * - Không chứa bí mật hay dữ liệu cá nhân thật (`@example.com`, SĐT giả).
 * - Thiết kế để job hết hạn (`expirePendingBookings`) và job hoàn tiền
 *   (`findPendingRefundPayments`) KHÔNG gọi Payment service cho dữ liệu seed:
 *     - `pending_payment`: `expires_at` ở tương lai (+24h), KHÔNG tạo dòng `booking_payments`
 *       để có thể tạo giao dịch thanh toán thật (tránh đụng `uq_booking_payments_open`).
 *     - `confirmed`: có `confirmed_at`, `refund_due_amount = 0`, payment `succeeded`.
 *       Lưu ý: `SEEDAA01` **chỉ để tra cứu, không demo hủy** vì `services/payment` (mảng 4)
 *       chưa có cơ chế seed cùng `paymentId` bên CSDL `cinema_payment`.
 *     - `cancelled`: `refund_amount = refund_due_amount = total_amount`, payment `refunded`.
 *     - `expired`: không có payment `succeeded` (chỉ có payment `failed`).
 */
export async function seed(knex) {
  await knex.transaction(async (trx) => {
    const nowMs = Date.now();
    const now = new Date(nowMs);
    const minFutureStart = new Date(nowMs + DAY_MS);
    const maxPastStart = new Date(nowMs - DAY_MS);

    const futureShowtime = await trx('showtimes as st')
      .join('rooms as r', 'r.id', 'st.room_id')
      .select('st.id', 'st.room_id', 'st.starts_at', 'st.format', 'r.cinema_id')
      .where('st.status', 'on_sale')
      .andWhere('st.starts_at', '>=', minFutureStart)
      .orderBy('st.starts_at', 'asc')
      .first();

    const pastShowtime = await trx('showtimes as st')
      .join('rooms as r', 'r.id', 'st.room_id')
      .select('st.id', 'st.room_id', 'st.starts_at', 'st.format', 'r.cinema_id')
      .where('st.status', 'completed')
      .andWhere('st.starts_at', '<=', maxPastStart)
      .orderBy('st.starts_at', 'desc')
      .first();

    if (!futureShowtime || !pastShowtime) {
      console.warn('Skipping 03_bookings seed: required showtimes from 01_catalog not found.');
      return;
    }

    const futureSeatsRaw = await trx('seats')
      .select('id', 'row_label', 'seat_number', 'type')
      .where({ roomId: futureShowtime.roomId, type: 'standard' })
      .orderBy([
        { column: 'row_label', order: 'asc' },
        { column: 'seat_number', order: 'asc' },
      ])
      .limit(4);

    const pastSeatsRaw = await trx('seats')
      .select('id', 'row_label', 'seat_number', 'type')
      .where({ roomId: pastShowtime.roomId, type: 'standard' })
      .orderBy([
        { column: 'row_label', order: 'asc' },
        { column: 'seat_number', order: 'asc' },
      ])
      .limit(3);

    if (futureSeatsRaw.length < 4 || pastSeatsRaw.length < 3) {
      console.warn('Skipping 03_bookings seed: insufficient seats from 01_catalog.');
      return;
    }

    const futurePrice = await resolveSeatPrice(trx, {
      cinemaId: futureShowtime.cinemaId,
      format: futureShowtime.format,
      seatType: 'standard',
      startsAt: futureShowtime.startsAt,
    });
    const pastPrice = await resolveSeatPrice(trx, {
      cinemaId: pastShowtime.cinemaId,
      format: pastShowtime.format,
      seatType: 'standard',
      startsAt: pastShowtime.startsAt,
    });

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

    for (const spec of specs) {
      await insertSeedBooking(trx, spec);
    }

    // Tham chiếu biến `now` rõ ràng cho dễ đọc khi rà soát.
    void now;
  });
}
