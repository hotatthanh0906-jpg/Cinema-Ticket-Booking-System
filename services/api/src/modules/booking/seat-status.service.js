import { createSeatStatusRepository } from './seat-status.repository.js';

function isOwnedByActor(hold, actor) {
  if (!actor) {
    return false;
  }
  if (actor.type === 'user') {
    return typeof actor.userId === 'string' && hold.userId === actor.userId;
  }
  if (actor.type === 'guest') {
    return typeof actor.guestTokenHash === 'string' && hold.guestTokenHash === actor.guestTokenHash;
  }
  return false;
}

function compareSeats(a, b) {
  if (a.rowLabel !== b.rowLabel) {
    return a.rowLabel.localeCompare(b.rowLabel);
  }
  return Number(a.seatNumber) - Number(b.seatNumber);
}

/**
 * Tạo service đọc trạng thái ghế của một suất chiếu.
 *
 * @param {Object} deps
 * @param {import('knex').Knex} deps.db
 * @param {(showtimeId: string) => Promise<Object>} deps.getShowtimeForSale
 * @param {(params: { cinemaId: string, format: string, startsAt: Date | string }) => Promise<Record<string, number>>} deps.getPriceMap
 * @param {() => Date} [deps.now]
 */
export function createSeatStatusService({
  db,
  getShowtimeForSale,
  getPriceMap,
  now = () => new Date(),
}) {
  const repository = createSeatStatusRepository(db);

  /**
   * Trả dữ liệu sơ đồ ghế và trạng thái từng ghế theo đúng hợp đồng `GET /showtimes/:id/seats`.
   * Mong đợi `getShowtimeForSale` trả `{ id, movieId, roomId, cinemaId, startsAt, endsAt, format, languageMode, status, room: { id, name } }`.
   */
  async function getSeatStatus({ showtimeId, actor = null }) {
    const showtime = await getShowtimeForSale(showtimeId);
    const roomName = showtime?.room?.name;
    if (typeof roomName !== 'string' || roomName.length === 0) {
      throw new Error('Thiếu showtime.room.name hợp lệ từ getShowtimeForSale');
    }
    const currentTime = now();

    const [priceMap, roomSeats, activeTickets, activeHolds] = await Promise.all([
      getPriceMap({
        cinemaId: showtime.cinemaId,
        format: showtime.format,
        startsAt: showtime.startsAt,
      }),
      repository.findSeatsByRoomId(showtime.roomId),
      repository.findActiveTicketSeatIds(showtimeId),
      repository.findActiveHolds(showtimeId, currentTime),
    ]);

    const soldSeatIds = new Set(activeTickets.map((ticket) => ticket.seatId));
    const holdBySeatId = new Map(activeHolds.map((hold) => [hold.seatId, hold]));

    const sortedSeats = [...roomSeats].sort(compareSeats);
    const rows = [];
    const seenRows = new Set();

    const seats = sortedSeats.map((seat) => {
      if (!seenRows.has(seat.rowLabel)) {
        seenRows.add(seat.rowLabel);
        rows.push(seat.rowLabel);
      }

      const price = priceMap?.[seat.type];
      if (!Number.isSafeInteger(price) || price < 0) {
        throw new Error(`Thiếu hoặc sai giá vé cho loại ghế "${seat.type}"`);
      }

      let status = 'available';
      if (soldSeatIds.has(seat.id)) {
        status = 'sold';
      } else {
        const hold = holdBySeatId.get(seat.id);
        if (hold) {
          // Hold đã gắn booking_id không thể thay thế/nhả qua luồng giữ ghế nên luôn hiển thị 'held'.
          status = hold.bookingId === null && isOwnedByActor(hold, actor) ? 'heldByMe' : 'held';
        }
      }

      return {
        id: seat.id,
        row: seat.rowLabel,
        number: Number(seat.seatNumber),
        colSpan: Number(seat.colSpan),
        type: seat.type,
        status,
        price,
      };
    });

    return {
      data: {
        showtimeId,
        roomName,
        rows,
        seats,
      },
      serverTime: currentTime.toISOString(),
    };
  }

  return { getSeatStatus };
}
