import { calculateTotals } from '@cinema/shared/totals';
import { AppError } from '../../utils/app-error.js';
import { generateBookingCode } from './booking-codes.js';
import { createBookingRepository } from './booking.repository.js';

const UNIQUE_VIOLATION = '23505';
const MAX_CODE_ATTEMPTS = 5;

function isValidCustomerOrGuestActor(actor) {
  if (!actor) {
    return false;
  }
  if (actor.type === 'user') {
    return typeof actor.userId === 'string' && actor.userId.length > 0;
  }
  if (actor.type === 'guest') {
    return typeof actor.guestTokenHash === 'string' && actor.guestTokenHash.length > 0;
  }
  return false;
}

function isOwnedByActor(record, actor) {
  if (!actor) {
    return false;
  }
  if (actor.type === 'user') {
    return typeof actor.userId === 'string' && record.userId === actor.userId;
  }
  if (actor.type === 'guest') {
    return (
      typeof actor.guestTokenHash === 'string' && record.guestTokenHash === actor.guestTokenHash
    );
  }
  return false;
}

function toIsoString(value) {
  return value instanceof Date ? value.toISOString() : new Date(value).toISOString();
}

function toBookingDto(header, seats, combos, tickets = []) {
  return {
    id: header.id,
    code: header.code,
    status: header.status,
    expiresAt: toIsoString(header.expiresAt),
    showtime: {
      id: header.showtimeId,
      movieTitle: header.movieTitle,
      cinemaName: header.cinemaName,
      roomName: header.roomName,
      startsAt: toIsoString(header.showtimeStartsAt),
      format: header.showtimeFormat,
    },
    seats: seats.map((seat) => ({
      label: seat.seatLabel,
      type: seat.seatType,
      price: Number(seat.price),
    })),
    combos: combos.map((combo) => ({
      name: combo.name,
      quantity: Number(combo.quantity),
      unitPrice: Number(combo.unitPrice),
    })),
    seatAmount: Number(header.seatAmount),
    comboAmount: Number(header.comboAmount),
    totalAmount: Number(header.totalAmount),
    tickets: tickets.map((ticket) => ({
      ticketCode: ticket.ticketCode,
      seatLabel: ticket.seatLabel,
      status: ticket.status,
    })),
  };
}

function compareSeatOrder(a, b) {
  if (a.rowLabel !== b.rowLabel) {
    return a.rowLabel.localeCompare(b.rowLabel);
  }
  return Number(a.seatNumber) - Number(b.seatNumber);
}

/**
 * Tạo booking service (3.5a+b+c: `createBooking`, `getBookingById`, `createPayment`, `simulatePayment`).
 *
 * Thứ tự khóa trong `createBooking`:
 * `showtimes (FOR SHARE)` -> `seats của hold (ORDER BY id, FOR KEY SHARE)` -> `seat_holds (FOR UPDATE)`.
 *
 * @param {Object} deps
 * @param {import('knex').Knex} deps.db
 * @param {(params: { cinemaId: string, format: string, startsAt: Date | string, trx?: import('knex').Knex.Transaction }) => Promise<Record<string, number>>} deps.getPriceMap
 * @param {{ createPayment: Function, simulatePayment: Function } | null} [deps.paymentClient]
 * @param {() => Date} [deps.now]
 * @param {() => string} [deps.codeGenerator]
 */
export function createBookingService({
  db,
  getPriceMap,
  paymentClient = null,
  now = () => new Date(),
  codeGenerator = generateBookingCode,
}) {
  const repository = createBookingRepository();

  async function loadBookingDto(conn, bookingId) {
    const header = await repository.findBookingHeaderById(conn, bookingId);
    if (!header) {
      return null;
    }
    const seats = await repository.findBookingSeats(conn, bookingId);
    const combos = await repository.findBookingCombos(conn, bookingId);
    const tickets =
      header.status === 'confirmed' ? await repository.findBookingTickets(conn, bookingId) : [];
    return toBookingDto(header, seats, combos, tickets);
  }

  async function insertBookingWithUniqueCode(trx, values) {
    for (let attempt = 1; attempt <= MAX_CODE_ATTEMPTS; attempt += 1) {
      const code = codeGenerator();
      const savepoint = `sp_booking_code_${attempt}`;
      await trx.raw(`SAVEPOINT ${savepoint}`);
      try {
        const booking = await repository.insertBooking(trx, { ...values, code });
        await trx.raw(`RELEASE SAVEPOINT ${savepoint}`);
        return booking;
      } catch (error) {
        await trx.raw(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        await trx.raw(`RELEASE SAVEPOINT ${savepoint}`);
        if (error?.code === UNIQUE_VIOLATION && attempt < MAX_CODE_ATTEMPTS) {
          continue;
        }
        throw error;
      }
    }
    throw new AppError('INTERNAL_ERROR', 500, 'Không thể sinh mã đặt chỗ duy nhất');
  }

  /**
   * Tạo đặt chỗ `pending_payment` từ `holdId` (hoặc trả lại đặt chỗ cũ nếu gọi lại cùng `holdId`).
   * Trả `{ booking, created }`: `created = true` (HTTP 201), `created = false` (HTTP 200).
   */
  async function createBooking({ holdId, contact, combos = [], actor = null }) {
    if (!isValidCustomerOrGuestActor(actor)) {
      throw new AppError(
        'UNAUTHENTICATED',
        401,
        'Bạn cần đăng nhập hoặc cung cấp X-Guest-Token để đặt vé.',
      );
    }

    const comboIds = combos.map((item) => item.comboId);
    const uniqueComboIds = new Set(comboIds);
    if (uniqueComboIds.size !== comboIds.length) {
      throw new AppError('VALIDATION_ERROR', 422, 'Danh sách combo không được trùng lặp', [
        { field: 'combos', message: 'Danh sách combo không được trùng lặp' },
      ]);
    }

    return db.transaction(async (trx) => {
      // Đọc tham chiếu không khóa để xác định chủ sở hữu, suất chiếu và tập ghế cần khóa.
      const refs = await repository.findHoldRefsByHoldId(trx, holdId);
      if (refs.length === 0) {
        throw new AppError('NOT_FOUND', 404, 'Không tìm thấy lần giữ ghế.');
      }
      if (!refs.every((row) => isOwnedByActor(row, actor))) {
        throw new AppError('NOT_FOUND', 404, 'Không tìm thấy lần giữ ghế.');
      }

      const showtimeId = refs[0].showtimeId;
      const sortedSeatIds = [...new Set(refs.map((row) => row.seatId))].sort();

      // 1. Khóa showtimes FOR SHARE.
      const showtime = await repository.lockShowtimeForShare(trx, showtimeId);
      if (!showtime) {
        throw new AppError('NOT_FOUND', 404, 'Không tìm thấy suất chiếu.');
      }

      // 2. Khóa seats của hold theo ORDER BY id, FOR KEY SHARE.
      const lockedSeats = await repository.lockSeatsForKeyShare(trx, sortedSeatIds);
      if (lockedSeats.length !== sortedSeatIds.length) {
        throw new AppError('NOT_FOUND', 404, 'Không tìm thấy đầy đủ ghế của lần giữ.');
      }

      // 3. Khóa seat_holds FOR UPDATE.
      const lockedHolds = await repository.lockHoldRowsForUpdate(trx, holdId);
      if (lockedHolds.length === 0) {
        throw new AppError('NOT_FOUND', 404, 'Không tìm thấy lần giữ ghế.');
      }
      // Kiểm tra quyền sở hữu trước mọi kiểm tra trạng thái/hạn.
      if (!lockedHolds.every((row) => isOwnedByActor(row, actor))) {
        throw new AppError('NOT_FOUND', 404, 'Không tìm thấy lần giữ ghế.');
      }

      // Idempotent: gọi lại cùng holdId đã gắn booking -> trả booking cũ (200).
      const bookingIds = new Set(lockedHolds.map((row) => row.bookingId));
      if (bookingIds.size > 1) {
        throw new AppError('INVALID_STATE', 409, 'Trạng thái lần giữ ghế không nhất quán.');
      }
      const existingBookingId = lockedHolds[0].bookingId;
      if (existingBookingId) {
        const existingDto = await loadBookingDto(trx, existingBookingId);
        if (!existingDto) {
          throw new AppError('NOT_FOUND', 404, 'Không tìm thấy đặt chỗ.');
        }
        return { booking: existingDto, created: false };
      }

      const currentTime = now();
      const expiresAt = new Date(lockedHolds[0].expiresAt);
      if (expiresAt.getTime() <= currentTime.getTime()) {
        throw new AppError('HOLD_EXPIRED', 409, 'Lần giữ ghế đã hết hạn. Vui lòng chọn lại ghế.');
      }

      if (
        showtime.status !== 'on_sale' ||
        new Date(showtime.startsAt).getTime() <= currentTime.getTime()
      ) {
        throw new AppError('INVALID_STATE', 409, 'Suất chiếu hiện không mở bán.');
      }

      const lockedSeatIds = [...new Set(lockedHolds.map((row) => row.seatId))].sort();
      if (
        lockedHolds[0].showtimeId !== showtimeId ||
        lockedSeatIds.length !== sortedSeatIds.length ||
        lockedSeatIds.some((id, index) => id !== sortedSeatIds[index])
      ) {
        throw new AppError('INVALID_STATE', 409, 'Lần giữ ghế đã thay đổi, vui lòng thử lại.');
      }

      const priceMap = await getPriceMap({
        cinemaId: showtime.cinemaId,
        format: showtime.format,
        startsAt: showtime.startsAt,
        trx,
      });

      const activeCombos = await repository.findActiveCombosByIds(trx, comboIds);
      const comboById = new Map(activeCombos.map((combo) => [combo.id, combo]));
      const missingDetails = [];
      const comboInputs = [];

      for (let i = 0; i < combos.length; i += 1) {
        const requested = combos[i];
        const combo = comboById.get(requested.comboId);
        if (!combo) {
          missingDetails.push({
            field: `combos.${i}.comboId`,
            message: 'Combo không tồn tại hoặc đã ngừng bán',
          });
        } else {
          comboInputs.push({
            comboId: combo.id,
            name: combo.name,
            unitPrice: Number(combo.price),
            quantity: requested.quantity,
          });
        }
      }

      if (missingDetails.length > 0) {
        throw new AppError(
          'VALIDATION_ERROR',
          422,
          'Một số combo không tồn tại hoặc đã ngừng bán',
          missingDetails,
        );
      }

      const orderedSeats = [...lockedSeats].sort(compareSeatOrder).map((seat) => ({
        id: seat.id,
        row: seat.rowLabel,
        number: Number(seat.seatNumber),
        type: seat.type,
      }));

      const totals = calculateTotals({
        seats: orderedSeats,
        combos: comboInputs,
        priceMap,
      });

      const bookingRow = await insertBookingWithUniqueCode(trx, {
        userId: actor.type === 'user' ? actor.userId : null,
        guestTokenHash: actor.type === 'guest' ? actor.guestTokenHash : null,
        contactName: contact.fullName,
        contactEmail: contact.email,
        contactPhone: contact.phone,
        showtimeId,
        status: 'pending_payment',
        seatAmount: totals.seatAmount,
        comboAmount: totals.comboAmount,
        totalAmount: totals.totalAmount,
        refundAmount: 0,
        expiresAt,
      });

      await repository.insertBookingSeats(
        trx,
        totals.seats.map((seat) => ({
          bookingId: bookingRow.id,
          seatId: seat.seatId,
          seatLabel: seat.label,
          seatType: seat.type,
          price: seat.price,
        })),
      );

      await repository.insertBookingCombos(
        trx,
        totals.combos.map((combo) => ({
          bookingId: bookingRow.id,
          comboId: combo.comboId,
          name: combo.name,
          quantity: combo.quantity,
          unitPrice: combo.unitPrice,
        })),
      );

      const attachedCount = await repository.attachBookingToHold(trx, holdId, bookingRow.id);
      if (attachedCount !== lockedHolds.length) {
        throw new AppError('INVALID_STATE', 409, 'Không thể gắn đặt chỗ vào lần giữ ghế.');
      }

      const dto = toBookingDto(
        {
          id: bookingRow.id,
          code: bookingRow.code,
          status: bookingRow.status,
          expiresAt: bookingRow.expiresAt,
          showtimeId: showtime.id,
          movieTitle: showtime.movieTitle,
          cinemaName: showtime.cinemaName,
          roomName: showtime.roomName,
          showtimeStartsAt: showtime.startsAt,
          showtimeFormat: showtime.format,
          seatAmount: totals.seatAmount,
          comboAmount: totals.comboAmount,
          totalAmount: totals.totalAmount,
        },
        totals.seats.map((seat) => ({
          seatLabel: seat.label,
          seatType: seat.type,
          price: seat.price,
        })),
        totals.combos.map((combo) => ({
          name: combo.name,
          quantity: combo.quantity,
          unitPrice: combo.unitPrice,
        })),
        [],
      );

      return { booking: dto, created: true };
    });
  }

  /**
   * Lấy chi tiết đặt chỗ theo quyền: chủ đặt chỗ (`userId` hoặc `guestTokenHash`),
   * `manager` (chỉ cụm rạp mình), hoặc `admin`. Ngoài phạm vi trả 404.
   */
  async function getBookingById({ bookingId, actor = null, cinemaScope = null }) {
    if (!actor) {
      throw new AppError('UNAUTHENTICATED', 401, 'Vui lòng đăng nhập hoặc cung cấp X-Guest-Token.');
    }

    const isAdmin = actor.type === 'user' && actor.role === 'admin';
    const isManager = actor.type === 'user' && actor.role === 'manager';
    if (!isAdmin && !isManager && !isValidCustomerOrGuestActor(actor)) {
      throw new AppError('UNAUTHENTICATED', 401, 'Vui lòng đăng nhập hoặc cung cấp X-Guest-Token.');
    }

    const header = await repository.findBookingHeaderById(db, bookingId);
    if (!header) {
      throw new AppError('NOT_FOUND', 404, 'Không tìm thấy đặt chỗ.');
    }

    if (isAdmin) {
      // admin xem được mọi đặt chỗ
    } else if (isManager) {
      const scopeCinemaId = cinemaScope ?? actor.cinemaId ?? null;
      if (!scopeCinemaId || header.cinemaId !== scopeCinemaId) {
        throw new AppError('NOT_FOUND', 404, 'Không tìm thấy đặt chỗ.');
      }
    } else if (!isOwnedByActor(header, actor)) {
      throw new AppError('NOT_FOUND', 404, 'Không tìm thấy đặt chỗ.');
    }

    const seats = await repository.findBookingSeats(db, bookingId);
    const combos = await repository.findBookingCombos(db, bookingId);
    const tickets =
      header.status === 'confirmed' ? await repository.findBookingTickets(db, bookingId) : [];

    return toBookingDto(header, seats, combos, tickets);
  }

  function assertPaymentClientMethod(method) {
    if (!paymentClient || typeof paymentClient[method] !== 'function') {
      throw new AppError('INTERNAL_ERROR', 500, 'Dịch vụ thanh toán chưa được cấu hình.');
    }
  }

  /**
   * Khởi tạo giao dịch thanh toán theo 3 pha, KHÔNG gọi HTTP trong transaction
   * và KHÔNG tự động retry `paymentClient.createPayment`.
   * Trả `{ payment: { paymentId, status }, created }`: `created = true` (201), `created = false` (200).
   */
  async function createPayment({ bookingId, actor = null }) {
    if (!isValidCustomerOrGuestActor(actor)) {
      throw new AppError(
        'UNAUTHENTICATED',
        401,
        'Bạn cần đăng nhập hoặc cung cấp X-Guest-Token để thanh toán.',
      );
    }
    assertPaymentClientMethod('createPayment');

    // Pha 1: Đọc nhanh ngoài transaction để kiểm tra quyền, trạng thái, hạn và tái dùng payment đang pending.
    const booking = await repository.findBookingForPayment(db, bookingId);
    if (!booking || !isOwnedByActor(booking, actor)) {
      throw new AppError('NOT_FOUND', 404, 'Không tìm thấy đặt chỗ.');
    }
    if (booking.status !== 'pending_payment') {
      throw new AppError('INVALID_STATE', 409, 'Đặt chỗ không còn ở trạng thái chờ thanh toán.');
    }
    if (new Date(booking.expiresAt).getTime() <= now().getTime()) {
      throw new AppError('HOLD_EXPIRED', 409, 'Đặt chỗ đã hết hạn thanh toán.');
    }

    const existingPending = await repository.findPendingPaymentByBookingId(db, bookingId);
    if (existingPending) {
      return {
        payment: { paymentId: existingPending.paymentId, status: existingPending.status },
        created: false,
      };
    }

    // Pha 2: Gọi Payment service bên ngoài transaction, không retry để tránh tạo payment trùng.
    let paymentResponse;
    try {
      paymentResponse = await paymentClient.createPayment({
        bookingId,
        amount: Number(booking.totalAmount),
        currency: 'VND',
      });
    } catch {
      throw new AppError(
        'INTERNAL_ERROR',
        502,
        'Không thể khởi tạo thanh toán. Vui lòng thử lại sau.',
      );
    }

    const payload = paymentResponse?.data ?? paymentResponse;
    const paymentId = payload?.paymentId;
    if (typeof paymentId !== 'string' || paymentId.length === 0) {
      throw new AppError(
        'INTERNAL_ERROR',
        502,
        'Không thể khởi tạo thanh toán. Vui lòng thử lại sau.',
      );
    }

    // Pha 3: Ghi ngắn vào booking_payments (ON CONFLICT payment_id DO NOTHING).
    await repository.insertBookingPayment(db, {
      bookingId,
      paymentId,
      amount: Number(booking.totalAmount),
      status: 'pending',
    });

    return {
      payment: { paymentId, status: 'pending' },
      created: true,
    };
  }

  /**
   * Mô phỏng kết quả thanh toán (success/failed) bên ngoài transaction.
   * Luôn giữ `status: 'pending'` vì kết quả chính thức chỉ được xác nhận qua webhook.
   */
  async function simulatePayment({ bookingId, paymentId, outcome, actor = null }) {
    if (!isValidCustomerOrGuestActor(actor)) {
      throw new AppError(
        'UNAUTHENTICATED',
        401,
        'Bạn cần đăng nhập hoặc cung cấp X-Guest-Token để thanh toán.',
      );
    }
    assertPaymentClientMethod('simulatePayment');

    const booking = await repository.findBookingForPayment(db, bookingId);
    if (!booking || !isOwnedByActor(booking, actor)) {
      throw new AppError('NOT_FOUND', 404, 'Không tìm thấy đặt chỗ.');
    }

    const payment = await repository.findBookingPaymentById(db, bookingId, paymentId);
    if (!payment) {
      throw new AppError('NOT_FOUND', 404, 'Không tìm thấy giao dịch thanh toán.');
    }

    if (booking.status !== 'pending_payment') {
      throw new AppError('INVALID_STATE', 409, 'Đặt chỗ không còn ở trạng thái chờ thanh toán.');
    }
    if (new Date(booking.expiresAt).getTime() <= now().getTime()) {
      throw new AppError('HOLD_EXPIRED', 409, 'Đặt chỗ đã hết hạn thanh toán.');
    }

    try {
      await paymentClient.simulatePayment(paymentId, { outcome });
    } catch (error) {
      if (error?.status === 409) {
        throw new AppError(
          'INVALID_STATE',
          409,
          'Giao dịch thanh toán không còn ở trạng thái chờ.',
        );
      }
      throw new AppError(
        'INTERNAL_ERROR',
        502,
        'Không thể mô phỏng thanh toán. Vui lòng thử lại sau.',
      );
    }

    return { paymentId, status: 'pending' };
  }

  return { createBooking, getBookingById, createPayment, simulatePayment };
}
