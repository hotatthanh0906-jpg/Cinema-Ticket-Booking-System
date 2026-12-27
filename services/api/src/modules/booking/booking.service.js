import { calculateTotals } from '@cinema/shared/totals';
import { AppError } from '../../utils/app-error.js';
import { generateBookingCode, generateTicketCode } from './booking-codes.js';
import { createBookingRepository } from './booking.repository.js';

const UNIQUE_VIOLATION = '23505';
const MAX_CODE_ATTEMPTS = 5;
const DEFAULT_INITIATING_TIMEOUT_MS = 15_000;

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

function toBookingConfirmationNotification(to, bookingDto, tickets) {
  return {
    to,
    booking: {
      code: bookingDto.code,
      movieTitle: bookingDto.showtime.movieTitle,
      cinemaName: bookingDto.showtime.cinemaName,
      roomName: bookingDto.showtime.roomName,
      startsAt: bookingDto.showtime.startsAt,
      totalAmount: bookingDto.totalAmount,
    },
    tickets: tickets.map((ticket) => ({
      ticketCode: ticket.ticketCode,
      seatLabel: ticket.seatLabel,
    })),
  };
}

function compareSeatOrder(a, b) {
  if (a.rowLabel !== b.rowLabel) {
    return a.rowLabel.localeCompare(b.rowLabel);
  }
  return Number(a.seatNumber) - Number(b.seatNumber);
}

function describeError(error) {
  return {
    errorName: error instanceof Error ? error.name : 'UnknownError',
    errorCode: error?.code ?? null,
    errorStatus: error?.status ?? null,
  };
}

/**
 * Tạo booking service (3.5a+b+c+d: `createBooking`, `getBookingById`, `createPayment`,
 * `simulatePayment`, `confirmPayment`, `markPaymentFailed`, `markRefunded`, `retryPendingRefunds`).
 *
 * Thứ tự khóa trong `createBooking`:
 * `showtimes (FOR SHARE)` -> `seats của hold (ORDER BY id, FOR KEY SHARE)` -> `seat_holds (FOR UPDATE)`.
 *
 * Thứ tự khóa trong `confirmPayment`:
 * `bookings (FOR UPDATE)` -> `showtimes (FOR SHARE)` -> `seats (ORDER BY id, FOR UPDATE)` -> `seat_holds (FOR UPDATE)`.
 *
 * @param {Object} deps
 * @param {import('knex').Knex} deps.db
 * @param {(params: { cinemaId: string, format: string, startsAt: Date | string, trx?: import('knex').Knex.Transaction }) => Promise<Record<string, number>>} deps.getPriceMap
 * @param {{ createPayment?: Function, simulatePayment?: Function, refundPayment?: Function } | null} [deps.paymentClient]
 * @param {{ sendBookingConfirmation?: Function } | null} [deps.notificationClient]
 * @param {{ info?: Function, warn?: Function, error?: Function } | null} [deps.logger]
 * @param {() => Date} [deps.now]
 * @param {() => string} [deps.codeGenerator]
 * @param {() => string} [deps.ticketCodeGenerator]
 * @param {number} [deps.initiatingTimeoutMs] Thời gian tối đa trước khi dòng `initiating` được coi là kẹt (mặc định 15s = timeout client 5s + dư 10s).
 */
export function createBookingService({
  db,
  getPriceMap,
  paymentClient = null,
  notificationClient = null,
  logger = null,
  now = () => new Date(),
  codeGenerator = generateBookingCode,
  ticketCodeGenerator = generateTicketCode,
  initiatingTimeoutMs = DEFAULT_INITIATING_TIMEOUT_MS,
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
   *
   * - Pha 1 (tx ngắn, khóa `bookings FOR UPDATE`): kiểm tra quyền, trạng thái, hạn;
   *   tái dùng dòng `pending`, chặn 409 nếu đang có dòng `initiating` còn hạn,
   *   đánh dấu `failed` nếu dòng `initiating` đã kẹt quá `initiatingTimeoutMs`,
   *   rồi chèn placeholder `status = 'initiating'`, `payment_id = NULL`.
   * - Pha 2 (ngoài tx): gọi `paymentClient.createPayment`. Nếu lỗi/timeout thì
   *   chuyển đúng dòng `initiating` đó sang `failed`.
   * - Pha 3 (tx ngắn, khóa `bookings FOR UPDATE`): kiểm tra lại dòng attempt của mình
   *   (không ghi đè lần khởi tạo mới nếu request cũ trả về muộn) và trạng thái/hạn booking.
   *   Nếu booking đã hết hạn hoặc không còn `pending_payment`, VẪN lưu `paymentId`
   *   với `status = 'failed'` rồi trả 409 để `confirmPayment` có thể hoàn tiền nếu
   *   webhook `succeeded` đến sau.
   *
   * Trả `{ payment: { paymentId, status }, created }`: `created = true` (201), `created = false` (200).
   */
  async function createPayment({ bookingId, actor = null, requestId = undefined }) {
    if (!isValidCustomerOrGuestActor(actor)) {
      throw new AppError(
        'UNAUTHENTICATED',
        401,
        'Bạn cần đăng nhập hoặc cung cấp X-Guest-Token để thanh toán.',
      );
    }
    assertPaymentClientMethod('createPayment');

    // Pha 1: Tx ngắn, khóa booking và giữ slot `initiating`.
    const phase1 = await db.transaction(async (trx) => {
      const booking = await repository.lockBookingForUpdate(trx, bookingId);
      if (!booking || !isOwnedByActor(booking, actor)) {
        throw new AppError('NOT_FOUND', 404, 'Không tìm thấy đặt chỗ.');
      }
      if (booking.status !== 'pending_payment') {
        throw new AppError('INVALID_STATE', 409, 'Đặt chỗ không còn ở trạng thái chờ thanh toán.');
      }

      const currentTime = now();
      if (new Date(booking.expiresAt).getTime() <= currentTime.getTime()) {
        throw new AppError('HOLD_EXPIRED', 409, 'Đặt chỗ đã hết hạn thanh toán.');
      }

      const openPayment = await repository.findOpenPaymentByBookingId(trx, bookingId);
      if (openPayment) {
        if (openPayment.status === 'pending') {
          return {
            action: 'reuse',
            payment: { paymentId: openPayment.paymentId, status: openPayment.status },
          };
        }

        const ageMs = currentTime.getTime() - new Date(openPayment.createdAt).getTime();
        if (ageMs <= initiatingTimeoutMs) {
          throw new AppError(
            'INVALID_STATE',
            409,
            'Giao dịch thanh toán đang được khởi tạo. Vui lòng thử lại sau.',
          );
        }

        // Dòng `initiating` đã kẹt quá thời gian chờ -> đánh dấu failed để cho phép thử lại.
        await repository.markInitiatingPaymentFailed(trx, openPayment.id);
        logger?.warn?.(
          { bookingId, attemptId: openPayment.id, ageMs },
          'Marked stale initiating payment as failed to allow retry',
        );
      }

      const amount = Number(booking.totalAmount);
      const attempt = await repository.insertInitiatingPayment(trx, {
        bookingId,
        amount,
        createdAt: currentTime,
      });
      return { action: 'initiate', attemptId: attempt.id, amount };
    });

    if (phase1.action === 'reuse') {
      return { payment: phase1.payment, created: false };
    }

    const { attemptId, amount } = phase1;

    // Pha 2: Gọi Payment service bên ngoài transaction, không retry để tránh tạo payment trùng.
    let paymentResponse;
    try {
      paymentResponse = await paymentClient.createPayment({
        bookingId,
        amount,
        ...(requestId ? { requestId } : {}),
      });
    } catch (error) {
      logger?.error(
        { bookingId, attemptId, ...describeError(error) },
        'Failed to create payment via payment service',
      );
      try {
        await repository.markInitiatingPaymentFailed(db, attemptId);
      } catch (cleanupError) {
        logger?.error(
          { bookingId, attemptId, ...describeError(cleanupError) },
          'Failed to mark initiating payment as failed after payment service error',
        );
      }
      throw new AppError(
        'INTERNAL_ERROR',
        502,
        'Không thể khởi tạo thanh toán. Vui lòng thử lại sau.',
      );
    }

    const payload = paymentResponse?.data ?? paymentResponse;
    const paymentId = payload?.paymentId;
    if (typeof paymentId !== 'string' || paymentId.length === 0) {
      try {
        await repository.markInitiatingPaymentFailed(db, attemptId);
      } catch (cleanupError) {
        logger?.error(
          { bookingId, attemptId, ...describeError(cleanupError) },
          'Failed to mark initiating payment as failed after invalid response payload',
        );
      }
      throw new AppError(
        'INTERNAL_ERROR',
        502,
        'Không thể khởi tạo thanh toán. Vui lòng thử lại sau.',
      );
    }

    // Pha 3: Tx ngắn, khóa booking rồi cập nhật đúng dòng attempt của mình.
    // Trả `error` ra ngoài thay vì throw trong transaction để PostgreSQL COMMIT việc lưu paymentId/failed.
    const phase3 = await db.transaction(async (trx) => {
      const booking = await repository.lockBookingForUpdate(trx, bookingId);
      const attempt = await repository.findBookingPaymentByRowIdForUpdate(trx, attemptId);
      const currentTime = now();

      if (!attempt || attempt.status !== 'initiating') {
        // Request cũ trả về muộn sau khi dòng `initiating` đã bị đánh dấu failed/ghi đè:
        // tuyệt đối không đụng vào dòng mới. Nếu dòng cũ đang `failed` và chưa có `payment_id`,
        // gắn `paymentId` để đối soát/hoàn tiền nếu webhook `succeeded` đến sau.
        if (attempt && attempt.status === 'failed' && !attempt.paymentId) {
          await repository.attachPaymentIdToFailedAttempt(trx, attemptId, paymentId);
        }
        logger?.warn?.(
          { bookingId, attemptId, paymentId, attemptStatus: attempt?.status ?? null },
          'Late createPayment response ignored because attempt is no longer initiating',
        );
        if (booking && booking.status !== 'pending_payment') {
          return {
            error: new AppError(
              'INVALID_STATE',
              409,
              'Đặt chỗ không còn ở trạng thái chờ thanh toán.',
            ),
          };
        }
        if (!booking || new Date(booking.expiresAt).getTime() <= currentTime.getTime()) {
          return {
            error: new AppError('HOLD_EXPIRED', 409, 'Đặt chỗ đã hết hạn thanh toán.'),
          };
        }
        return {
          error: new AppError(
            'INVALID_STATE',
            409,
            'Giao dịch thanh toán trước đó đã hết hạn khởi tạo. Vui lòng thử lại.',
          ),
        };
      }

      if (!booking || booking.status !== 'pending_payment') {
        // Vẫn lưu paymentId với status `failed` (không chiếm unique index mở) để confirmPayment hoàn tiền được.
        await repository.markInitiatingPaymentFailed(trx, attemptId, paymentId);
        logger?.warn?.(
          { bookingId, attemptId, paymentId, bookingStatus: booking?.status ?? null },
          'Stored paymentId on failed row because booking is no longer pending_payment',
        );
        return {
          error: new AppError(
            'INVALID_STATE',
            409,
            'Đặt chỗ không còn ở trạng thái chờ thanh toán.',
          ),
        };
      }

      if (new Date(booking.expiresAt).getTime() <= currentTime.getTime()) {
        // Vẫn lưu paymentId với status `failed` để confirmPayment hoàn tiền nếu succeeded đến sau.
        await repository.markInitiatingPaymentFailed(trx, attemptId, paymentId);
        logger?.warn?.(
          { bookingId, attemptId, paymentId },
          'Stored paymentId on failed row because booking expired before payment response',
        );
        return {
          error: new AppError('HOLD_EXPIRED', 409, 'Đặt chỗ đã hết hạn thanh toán.'),
        };
      }

      await repository.finalizeInitiatingPayment(trx, attemptId, paymentId, 'pending');
      return {
        payment: { paymentId, status: 'pending' },
        created: true,
      };
    });

    if (phase3.error) {
      throw phase3.error;
    }

    return phase3;
  }

  /**
   * Mô phỏng kết quả thanh toán (success/failed) bên ngoài transaction.
   * Luôn giữ `status: 'pending'` vì kết quả chính thức chỉ được xác nhận qua webhook.
   */
  async function simulatePayment({ bookingId, paymentId, outcome, actor = null, requestId }) {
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
      await paymentClient.simulatePayment(paymentId, {
        outcome,
        ...(requestId ? { requestId } : {}),
      });
    } catch (error) {
      logger?.error(
        { bookingId, paymentId, outcome, ...describeError(error) },
        'Failed to simulate payment via payment service',
      );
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

  async function triggerRefund({ bookingId, paymentId, amount, requestId }) {
    if (!paymentClient || typeof paymentClient.refundPayment !== 'function') {
      logger?.error(
        { bookingId, paymentId },
        'Cannot refund payment: paymentClient.refundPayment is not configured',
      );
      return false;
    }

    try {
      await paymentClient.refundPayment(paymentId, {
        amount: Number(amount),
        ...(requestId ? { requestId } : {}),
      });
      return true;
    } catch (error) {
      logger?.error(
        { bookingId, paymentId, ...describeError(error) },
        'Failed to refund payment via payment service',
      );
      return false;
    }
  }

  async function insertTicketsWithUniqueCodes(trx, booking, bookingSeats) {
    for (let attempt = 1; attempt <= MAX_CODE_ATTEMPTS; attempt += 1) {
      const savepoint = `sp_confirm_tickets_${attempt}`;
      await trx.raw(`SAVEPOINT ${savepoint}`);
      try {
        const rows = bookingSeats.map((seat) => ({
          bookingId: booking.id,
          showtimeId: booking.showtimeId,
          seatId: seat.seatId,
          ticketCode: ticketCodeGenerator(),
          seatLabel: seat.seatLabel,
          price: Number(seat.price),
          status: 'valid',
        }));
        const inserted = await repository.insertTickets(trx, rows);
        await trx.raw(`RELEASE SAVEPOINT ${savepoint}`);
        return { outcome: 'inserted', tickets: inserted };
      } catch (error) {
        await trx.raw(`ROLLBACK TO SAVEPOINT ${savepoint}`);
        await trx.raw(`RELEASE SAVEPOINT ${savepoint}`);
        if (error?.code === UNIQUE_VIOLATION) {
          if (error?.constraint === 'uq_tickets_active_seat') {
            return { outcome: 'seat_lost' };
          }
          if (attempt < MAX_CODE_ATTEMPTS) {
            continue;
          }
        }
        throw error;
      }
    }
    throw new AppError('INTERNAL_ERROR', 500, 'Không thể sinh mã vé duy nhất');
  }

  /**
   * Xử lý webhook `payment.succeeded` (idempotent).
   * Thứ tự khóa: `bookings (FOR UPDATE)` -> `showtimes (FOR SHARE)` -> `seats (FOR UPDATE)` -> `seat_holds (FOR UPDATE)`.
   * Mọi lời gọi `paymentClient.refundPayment` và `notificationClient.sendBookingConfirmation` đều chạy sau khi commit.
   */
  async function confirmPayment({ bookingId, paymentId, amount, requestId }) {
    const result = await db.transaction(async (trx) => {
      // 1. Khóa bookings FOR UPDATE.
      const booking = await repository.lockBookingForUpdate(trx, bookingId);
      if (!booking) {
        logger?.warn({ bookingId, paymentId }, 'Booking not found for payment confirmation');
        return { status: 'booking_not_found' };
      }

      // 2. Khóa showtimes FOR SHARE.
      const showtime = await repository.lockShowtimeForShare(trx, booking.showtimeId);
      if (!showtime) {
        logger?.warn(
          { bookingId, paymentId, showtimeId: booking.showtimeId },
          'Showtime not found for payment confirmation',
        );
        return { status: 'showtime_not_found' };
      }

      // 3. Khóa seats (ORDER BY id FOR UPDATE).
      const bookingSeats = await repository.findBookingSeatsWithIds(trx, bookingId);
      const sortedSeatIds = [...new Set(bookingSeats.map((seat) => seat.seatId))].sort();
      await repository.lockSeatsForUpdate(trx, sortedSeatIds);

      // 4. Khóa seat_holds liên quan (ORDER BY id FOR UPDATE).
      const lockedHolds = await repository.lockHoldsForShowtimeSeats(
        trx,
        booking.showtimeId,
        sortedSeatIds,
      );

      // Kiểm tra hoặc tạo dòng booking_payments (phòng Pha 3 của createPayment bị lỗi sau khi Payment đã tạo).
      // Chèn với `status = 'failed'` để không va vào partial unique index mở nếu có attempt khác đang chạy;
      // các nhánh bên dưới sẽ chuyển sang `succeeded` khi hợp lệ.
      let payment = await repository.findPaymentByPaymentIdForUpdate(trx, paymentId);
      if (!payment) {
        await repository.insertBookingPayment(trx, {
          bookingId,
          paymentId,
          amount: Number(amount),
          status: 'failed',
        });
        payment = await repository.findPaymentByPaymentIdForUpdate(trx, paymentId);
      }

      if (!payment || payment.bookingId !== bookingId) {
        logger?.error({ bookingId, paymentId }, 'Payment does not belong to booking');
        return { status: 'payment_booking_mismatch' };
      }

      if (payment.status === 'succeeded' || payment.status === 'refunded') {
        return { status: 'already_processed' };
      }

      if (Number(amount) !== Number(booking.totalAmount)) {
        logger?.error(
          {
            bookingId,
            paymentId,
            expectedAmount: Number(booking.totalAmount),
            receivedAmount: Number(amount),
          },
          'Payment amount mismatch; booking will not be confirmed',
        );
        return { status: 'amount_mismatch' };
      }

      // Nhánh A: booking đã confirmed bởi thanh toán khác -> ghi succeeded và hoàn tiền payment thừa.
      if (booking.status === 'confirmed') {
        await repository.updatePaymentStatus(trx, paymentId, 'succeeded');
        return {
          status: 'already_confirmed',
          refundNeeded: { bookingId, paymentId, amount: Number(amount) },
        };
      }

      // Nhánh B: booking đã cancelled -> ghi succeeded, không tạo vé, hoàn tiền.
      if (booking.status === 'cancelled') {
        await repository.updatePaymentStatus(trx, paymentId, 'succeeded');
        return {
          status: 'booking_cancelled',
          refundNeeded: { bookingId, paymentId, amount: Number(amount) },
        };
      }

      // Nhánh C: pending_payment hoặc expired.
      if (showtime.status === 'cancelled') {
        await repository.updatePaymentStatus(trx, paymentId, 'succeeded');
        if (booking.status === 'pending_payment') {
          await repository.updateBookingStatus(trx, bookingId, { status: 'expired' });
        }
        return {
          status: 'showtime_cancelled',
          refundNeeded: { bookingId, paymentId, amount: Number(amount) },
        };
      }

      const currentTime = now();
      const activeTickets = await repository.findActiveTicketsForSeats(
        trx,
        booking.showtimeId,
        sortedSeatIds,
      );
      const hasConflictingHold = lockedHolds.some(
        (hold) =>
          hold.bookingId !== bookingId &&
          new Date(hold.expiresAt).getTime() > currentTime.getTime(),
      );

      if (activeTickets.length > 0 || hasConflictingHold) {
        await repository.updatePaymentStatus(trx, paymentId, 'succeeded');
        if (booking.status === 'pending_payment') {
          await repository.updateBookingStatus(trx, bookingId, { status: 'expired' });
        }
        return {
          status: 'seat_lost',
          refundNeeded: { bookingId, paymentId, amount: Number(amount) },
        };
      }

      const ticketInsert = await insertTicketsWithUniqueCodes(trx, booking, bookingSeats);
      if (ticketInsert.outcome === 'seat_lost') {
        await repository.updatePaymentStatus(trx, paymentId, 'succeeded');
        if (booking.status === 'pending_payment') {
          await repository.updateBookingStatus(trx, bookingId, { status: 'expired' });
        }
        return {
          status: 'seat_lost',
          refundNeeded: { bookingId, paymentId, amount: Number(amount) },
        };
      }

      await repository.updateBookingStatus(trx, bookingId, {
        status: 'confirmed',
        confirmedAt: trx.fn.now(),
        confirmedPaymentId: paymentId,
      });
      await repository.updatePaymentStatus(trx, paymentId, 'succeeded');
      await repository.deleteHoldsByBookingId(trx, bookingId);

      const bookingDto = await loadBookingDto(trx, bookingId);
      return {
        status: 'confirmed',
        booking: bookingDto,
        notificationPayload: toBookingConfirmationNotification(
          booking.contactEmail,
          bookingDto,
          ticketInsert.tickets,
        ),
      };
    });

    // Gọi service bên ngoài sau khi transaction đã commit.
    if (result.refundNeeded) {
      await triggerRefund({ ...result.refundNeeded, requestId });
    }

    if (
      result.notificationPayload &&
      notificationClient &&
      typeof notificationClient.sendBookingConfirmation === 'function'
    ) {
      try {
        await notificationClient.sendBookingConfirmation({
          ...result.notificationPayload,
          ...(requestId ? { requestId } : {}),
        });
      } catch (error) {
        logger?.error(
          { bookingId, paymentId, ...describeError(error) },
          'Failed to send booking confirmation email',
        );
      }
    }

    return {
      status: result.status,
      ...(result.booking ? { booking: result.booking } : {}),
    };
  }

  /**
   * Xử lý webhook `payment.failed`.
   * Chỉ cập nhật khi payment còn `pending`; không ghi đè `succeeded`/`refunded`
   * và giữ booking ở `pending_payment` để khách thử lại trước khi hết hạn.
   */
  async function markPaymentFailed({ bookingId, paymentId }) {
    const updatedCount = await repository.markPaymentFailedIfPending(db, bookingId, paymentId);
    return { updated: updatedCount > 0 };
  }

  /**
   * Xử lý webhook `payment.refunded` (idempotent).
   * Không cộng `refund_amount` nếu booking đang `confirmed` (hoàn payment thừa).
   * Gọi trùng không cộng hai lần.
   */
  async function markRefunded({ bookingId, paymentId, amount }) {
    return db.transaction(async (trx) => {
      const booking = await repository.lockBookingForUpdate(trx, bookingId);
      if (!booking) {
        logger?.warn({ bookingId, paymentId }, 'Booking not found for refund confirmation');
        return { status: 'booking_not_found', refundAdded: 0 };
      }

      const payment = await repository.findPaymentByPaymentIdForUpdate(trx, paymentId);
      if (!payment || payment.bookingId !== bookingId) {
        logger?.warn({ bookingId, paymentId }, 'Payment not found for refund confirmation');
        return { status: 'payment_not_found', refundAdded: 0 };
      }

      if (payment.status === 'refunded') {
        return { status: 'already_refunded', refundAdded: 0 };
      }

      await repository.updatePaymentStatus(trx, paymentId, 'refunded');

      const isExcessRefund =
        booking.status === 'confirmed' ||
        (booking.confirmedPaymentId != null && booking.confirmedPaymentId !== paymentId);
      if (isExcessRefund) {
        return { status: 'refunded', refundAdded: 0 };
      }

      const refundToAdd =
        amount !== undefined && amount !== null ? Number(amount) : Number(payment.amount);
      const currentRefund = Number(booking.refundAmount);
      const nextRefund = Math.min(Number(booking.totalAmount), currentRefund + refundToAdd);

      await repository.updateBookingStatus(trx, bookingId, {
        refundAmount: nextRefund,
      });

      return { status: 'refunded', refundAdded: nextRefund - currentRefund };
    });
  }

  /**
   * Thử hoàn tiền lại cho mọi payment `succeeded` của booking không `confirmed`
   * và mọi payment thừa của booking `confirmed` (giữ bản `succeeded` sớm nhất theo `updated_at`).
   * Một lỗi không chặn các dòng còn lại. Chưa gắn timer.
   */
  async function retryPendingRefunds() {
    const pendingRefunds = await repository.findPendingRefundPayments(db);
    let succeeded = 0;
    let failed = 0;

    for (const row of pendingRefunds) {
      const ok = await triggerRefund({
        bookingId: row.bookingId,
        paymentId: row.paymentId,
        amount: row.amount,
      });
      if (ok) {
        succeeded += 1;
      } else {
        failed += 1;
      }
    }

    return {
      attempted: pendingRefunds.length,
      succeeded,
      failed,
    };
  }

  return {
    createBooking,
    getBookingById,
    createPayment,
    simulatePayment,
    confirmPayment,
    markPaymentFailed,
    markRefunded,
    retryPendingRefunds,
  };
}
