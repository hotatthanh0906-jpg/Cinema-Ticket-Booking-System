import { randomUUID } from 'node:crypto';
import { HOLD_TTL_SECONDS, validateSelection } from '@cinema/shared/seat-rules';
import { calculateTotals } from '@cinema/shared/totals';
import { AppError } from '../../utils/app-error.js';
import { generateOpaqueToken, hashOpaqueToken } from '../../utils/opaque-token.js';
import { createSeatHoldRepository } from './seat-hold.repository.js';

const UNIQUE_VIOLATION = '23505';

function resolveOwner(actor) {
  if (actor?.type === 'user' && typeof actor.userId === 'string' && actor.userId.length > 0) {
    return {
      owner: { type: 'user', userId: actor.userId, guestTokenHash: null },
      ownerKey: `user:${actor.userId}`,
      generatedGuestToken: null,
    };
  }

  if (
    actor?.type === 'guest' &&
    typeof actor.guestTokenHash === 'string' &&
    actor.guestTokenHash.length > 0
  ) {
    return {
      owner: { type: 'guest', userId: null, guestTokenHash: actor.guestTokenHash },
      ownerKey: `guest:${actor.guestTokenHash}`,
      generatedGuestToken: null,
    };
  }

  const generatedGuestToken = generateOpaqueToken();
  const guestTokenHash = hashOpaqueToken(generatedGuestToken);
  return {
    owner: { type: 'guest', userId: null, guestTokenHash },
    ownerKey: `guest:${guestTokenHash}`,
    generatedGuestToken,
  };
}

function isOwnedBy(hold, owner) {
  if (owner.type === 'user') {
    return hold.userId === owner.userId;
  }
  return hold.guestTokenHash === owner.guestTokenHash;
}

function validationErrorToAppError(result) {
  if (result.code === 'SEAT_UNAVAILABLE') {
    return new AppError(result.code, 409, result.message, result.details);
  }
  return new AppError(result.code, 422, result.message, result.details);
}

/**
 * Tạo service giữ ghế trong một transaction duy nhất.
 *
 * Thứ tự khóa:
 * 1. `pg_advisory_xact_lock(showtimeId, owner)` để tuần tự hóa các lần giữ ghế của cùng người.
 * 2. `showtimes` (`FOR SHARE`) để chặn hủy suất đồng thời.
 * 3. `seats` (`ORDER BY id FOR UPDATE`) để hai người chọn tập ghế giao nhau không deadlock.
 *
 * @param {Object} deps
 * @param {import('knex').Knex} deps.db
 * @param {(showtimeId: string) => Promise<Object>} deps.getShowtimeForSale
 * @param {(params: { cinemaId: string, format: string, startsAt: Date | string }) => Promise<Record<string, number>>} deps.getPriceMap
 * @param {() => Date} [deps.now]
 */
export function createSeatHoldService({
  db,
  getShowtimeForSale,
  getPriceMap,
  now = () => new Date(),
}) {
  const repository = createSeatHoldRepository();

  async function createHold({ showtimeId, seatIds, actor = null }) {
    if (!Array.isArray(seatIds) || seatIds.length === 0) {
      throw new AppError('INVALID_SEAT_SELECTION', 422, 'Vui lòng chọn ít nhất 1 ghế', [
        { field: 'seatIds', message: 'Vui lòng chọn ít nhất 1 ghế' },
      ]);
    }

    const showtime = await getShowtimeForSale(showtimeId);
    const { owner, ownerKey, generatedGuestToken } = resolveOwner(actor);

    const uniqueSeatIds = [...new Set(seatIds)];
    if (uniqueSeatIds.length !== seatIds.length) {
      throw new AppError('VALIDATION_ERROR', 422, 'Danh sách ghế chứa mã ghế trùng lặp', [
        { field: 'seatIds', message: 'Danh sách ghế không được trùng lặp' },
      ]);
    }

    const priceMap = await getPriceMap({
      cinemaId: showtime.cinemaId,
      format: showtime.format,
      startsAt: showtime.startsAt,
    });

    const sortedSeatIds = [...uniqueSeatIds].sort();

    try {
      return await db.transaction(async (trx) => {
        // 1. Khóa theo (suất, chủ sở hữu)
        await repository.acquireOwnerLock(trx, showtimeId, ownerKey);

        // 2. Khóa suất chiếu FOR SHARE để không lọt hủy suất đồng thời
        const lockedShowtime = await repository.lockShowtime(trx, showtimeId);
        if (!lockedShowtime) {
          throw new AppError('NOT_FOUND', 404, 'Không tìm thấy suất chiếu.');
        }
        const currentTime = now();
        if (
          lockedShowtime.status !== 'on_sale' ||
          new Date(lockedShowtime.startsAt).getTime() <= currentTime.getTime()
        ) {
          throw new AppError('INVALID_STATE', 409, 'Suất chiếu hiện không mở bán.');
        }

        // 3. Khóa toàn bộ ghế trong các hàng có ghế được chọn (một câu, ORDER BY id)
        // để hai transaction song song không thể cùng tạo khoảng trống ghế lẻ.
        await repository.lockSeatsInRequestedRows(trx, lockedShowtime.roomId, sortedSeatIds);

        // Chạy tuần tự trên cùng một connection transaction (không dùng Promise.all).
        const roomSeats = await repository.findRoomSeats(trx, lockedShowtime.roomId);
        const activeTickets = await repository.findActiveTicketSeatIds(trx, showtimeId);
        const activeHolds = await repository.findActiveHolds(trx, showtimeId, currentTime);

        const soldSeatIds = new Set(activeTickets.map((ticket) => ticket.seatId));
        const holdBySeatId = new Map(activeHolds.map((hold) => [hold.seatId, hold]));

        const seatsWithStatus = roomSeats.map((seat) => {
          let status = 'available';
          if (soldSeatIds.has(seat.id)) {
            status = 'sold';
          } else {
            const hold = holdBySeatId.get(seat.id);
            // Hold đã gắn booking_id (kể cả của chính mình) vẫn tính là 'held';
            // chỉ hold chưa gắn booking của chính mình mới coi là trống vì sẽ bị thay.
            if (hold && (hold.bookingId !== null || !isOwnedBy(hold, owner))) {
              status = 'held';
            }
          }

          return {
            id: seat.id,
            row: seat.rowLabel,
            number: Number(seat.seatNumber),
            colSpan: Number(seat.colSpan),
            type: seat.type,
            status,
          };
        });

        const validation = validateSelection(seatsWithStatus, seatIds);
        if (!validation.valid) {
          throw validationErrorToAppError(validation);
        }

        const seatById = new Map(seatsWithStatus.map((seat) => [seat.id, seat]));
        const selectedSeats = seatIds.map((id) => seatById.get(id));
        const totals = calculateTotals({ seats: selectedSeats, priceMap });

        // Chỉ xóa hold hết hạn của đúng các ghế đang xin giữ.
        await repository.deleteExpiredHoldsForSeats(trx, showtimeId, sortedSeatIds, currentTime);

        // Thay hold cũ của cùng chủ sở hữu (nếu lỗi ở bước chèn sau, transaction tự rollback).
        await repository.deleteOwnerHoldsForShowtime(trx, showtimeId, owner);

        const holdId = randomUUID();
        const expiresAt = new Date(currentTime.getTime() + HOLD_TTL_SECONDS * 1000);

        const rows = sortedSeatIds.map((seatId) => ({
          holdId,
          showtimeId,
          seatId,
          userId: owner.userId,
          guestTokenHash: owner.guestTokenHash,
          expiresAt,
        }));

        await repository.insertHolds(trx, rows);

        return {
          holdId,
          seatIds: [...seatIds],
          seatAmount: totals.seatAmount,
          expiresAt: expiresAt.toISOString(),
          ...(generatedGuestToken ? { guestToken: generatedGuestToken } : {}),
        };
      });
    } catch (error) {
      if (error instanceof AppError) {
        throw error;
      }
      if (error?.code === UNIQUE_VIOLATION) {
        throw new AppError(
          'SEAT_UNAVAILABLE',
          409,
          'Một số ghế vừa được người khác giữ hoặc đã bán',
          seatIds.map((seatId) => ({
            field: 'seatIds',
            seatId,
            message: 'Ghế không còn trống',
          })),
        );
      }
      throw error;
    }
  }

  async function releaseHold({ holdId, actor = null }) {
    if (
      !actor ||
      (actor.type === 'user' && (typeof actor.userId !== 'string' || actor.userId.length === 0)) ||
      (actor.type === 'guest' &&
        (typeof actor.guestTokenHash !== 'string' || actor.guestTokenHash.length === 0)) ||
      (actor.type !== 'user' && actor.type !== 'guest')
    ) {
      throw new AppError(
        'UNAUTHENTICATED',
        401,
        'Bạn cần đăng nhập hoặc cung cấp X-Guest-Token để nhả ghế.',
      );
    }

    const deleted = await repository.deleteHoldByOwner(db, { holdId, owner: actor });
    if (deleted === 0) {
      throw new AppError('NOT_FOUND', 404, 'Không tìm thấy lần giữ ghế.');
    }
  }

  return { createHold, releaseHold };
}
