import { AppError } from '../../utils/app-error.js';
import { createCheckInRepository } from './check-in.repository.js';

const CHECK_IN_OPEN_BEFORE_MS = 60 * 60 * 1000;

export function maskContactName(fullName) {
  const trimmed = String(fullName ?? '').trim();
  if (!trimmed) return '***';

  const parts = trimmed.split(/\s+/);
  if (parts.length === 1) {
    return `${parts[0][0]}***`;
  }
  const lastWord = parts[parts.length - 1];
  const maskedParts = parts.slice(0, -1).map((p) => `${p[0]}***`);
  return [...maskedParts, lastWord].join(' ');
}

export function maskEmail(email) {
  const str = String(email ?? '').trim();
  const atIdx = str.indexOf('@');
  if (atIdx <= 0) return '***';
  return `${str[0]}***${str.slice(atIdx)}`;
}

export function maskPhone(phone) {
  const str = String(phone ?? '').trim();
  if (str.length <= 3) return '***';
  return `${'*'.repeat(Math.max(3, str.length - 3))}${str.slice(-3)}`;
}

export function createCheckInService({
  repository = createCheckInRepository(),
  now = () => new Date(),
} = {}) {
  return {
    async checkIn({ ticketCode, staffUserId, cinemaScope }) {
      const ticket = await repository.findTicketByCodeWithContext(ticketCode);
      if (!ticket) {
        throw new AppError('NOT_FOUND', 404, 'Không tìm thấy vé');
      }

      const ticketCinemaId = ticket.cinemaId?.toLowerCase() ?? null;
      if (cinemaScope !== null && ticketCinemaId !== cinemaScope?.toLowerCase()) {
        throw new AppError('NOT_FOUND', 404, 'Không tìm thấy vé');
      }

      if (ticket.showtimeStatus === 'cancelled') {
        throw new AppError('INVALID_STATE', 409, 'Suất chiếu đã bị hủy');
      }

      if (ticket.bookingStatus !== 'confirmed') {
        throw new AppError('INVALID_STATE', 409, 'Đặt chỗ của vé chưa ở trạng thái xác nhận');
      }

      if (ticket.status === 'checked_in') {
        const checkedInAtIso = ticket.checkedInAt ? new Date(ticket.checkedInAt).toISOString() : '';
        throw new AppError(
          'TICKET_ALREADY_USED',
          409,
          checkedInAtIso
            ? `Vé đã được soát trước đó lúc ${checkedInAtIso}`
            : 'Vé đã được soát trước đó',
        );
      }

      if (ticket.status === 'cancelled') {
        throw new AppError('INVALID_STATE', 409, 'Vé đã bị hủy, không thể soát vé');
      }

      const currentTime = now();
      const startsAtMs = new Date(ticket.startsAt).getTime();
      const endsAtMs = new Date(ticket.endsAt).getTime();
      const openAtMs = startsAtMs - CHECK_IN_OPEN_BEFORE_MS;
      const nowMs = currentTime.getTime();

      if (nowMs < openAtMs || nowMs > endsAtMs) {
        throw new AppError(
          'INVALID_STATE',
          409,
          'Chỉ được soát vé từ 60 phút trước giờ chiếu đến hết suất',
        );
      }

      const updated = await repository.markCheckedInIfValid({
        ticketId: ticket.id,
        staffUserId,
        checkedInAt: currentTime,
      });

      if (!updated) {
        const latest = await repository.findTicketByCodeWithContext(ticketCode);
        if (latest?.status === 'checked_in') {
          throw new AppError('TICKET_ALREADY_USED', 409, 'Vé đã được soát trước đó');
        }
        throw new AppError('INVALID_STATE', 409, 'Trạng thái vé không hợp lệ để soát vé');
      }

      return {
        ticketCode: updated.ticketCode,
        seatLabel: updated.seatLabel,
        movieTitle: ticket.movieTitle,
        roomName: ticket.roomName,
        startsAt: new Date(ticket.startsAt).toISOString(),
        checkedInAt: new Date(updated.checkedInAt).toISOString(),
      };
    },

    async listAttendees({ showtimeId, cinemaScope, page, pageSize, status }) {
      const showtime = await repository.findShowtimeWithCinema(showtimeId);
      if (!showtime) {
        throw new AppError('NOT_FOUND', 404, 'Không tìm thấy suất chiếu');
      }

      const showtimeCinemaId = showtime.cinemaId?.toLowerCase() ?? null;
      if (cinemaScope !== null && showtimeCinemaId !== cinemaScope?.toLowerCase()) {
        throw new AppError('NOT_FOUND', 404, 'Không tìm thấy suất chiếu');
      }

      const { rows, total } = await repository.listAttendeesByShowtime({
        showtimeId,
        status,
        page,
        pageSize,
      });

      const data = rows.map((row) => ({
        ticketCode: row.ticketCode,
        bookingCode: row.bookingCode,
        seatLabel: row.seatLabel,
        contactName: maskContactName(row.contactName),
        contactEmail: maskEmail(row.contactEmail),
        contactPhone: maskPhone(row.contactPhone),
        status: row.status,
        checkedInAt: row.checkedInAt ? new Date(row.checkedInAt).toISOString() : null,
      }));

      return {
        data,
        meta: {
          page,
          pageSize,
          total,
          totalPages: total === 0 ? 0 : Math.ceil(total / pageSize),
        },
      };
    },
  };
}
