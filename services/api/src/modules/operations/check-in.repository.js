import { db as defaultDb } from '../../db.js';

export function createCheckInRepository(db = defaultDb) {
  return {
    async findTicketByCodeWithContext(ticketCode) {
      return db('tickets as t')
        .join('bookings as b', 'b.id', 't.booking_id')
        .join('showtimes as st', 'st.id', 't.showtime_id')
        .join('rooms as r', 'r.id', 'st.room_id')
        .join('movies as m', 'm.id', 'st.movie_id')
        .select(
          't.id',
          't.ticket_code',
          't.seat_label',
          't.status',
          't.checked_in_at',
          'b.status as booking_status',
          'st.id as showtime_id',
          'st.starts_at',
          'st.ends_at',
          'st.status as showtime_status',
          'r.cinema_id',
          'r.name as room_name',
          'm.title as movie_title',
        )
        .where('t.ticket_code', ticketCode)
        .first();
    },

    /**
     * Cập nhật có điều kiện 1 câu lệnh SQL duy nhất (chống hai máy quét soát đôi cùng lúc).
     */
    async markCheckedInIfValid({ ticketId, staffUserId, checkedInAt }) {
      const [updated] = await db('tickets')
        .where({ id: ticketId, status: 'valid' })
        .update({
          status: 'checked_in',
          checkedInAt,
          checkedInBy: staffUserId,
          updatedAt: checkedInAt,
        })
        .returning(['id', 'ticket_code', 'seat_label', 'status', 'checked_in_at']);

      return updated ?? null;
    },

    async findShowtimeWithCinema(showtimeId) {
      return db('showtimes as st')
        .join('rooms as r', 'r.id', 'st.room_id')
        .select(
          'st.id',
          'st.starts_at',
          'st.ends_at',
          'st.status',
          'r.cinema_id',
          'r.name as room_name',
        )
        .where('st.id', showtimeId)
        .first();
    },

    async listAttendeesByShowtime({ showtimeId, status, page, pageSize }) {
      const baseQuery = db('tickets as t')
        .join('bookings as b', 'b.id', 't.booking_id')
        .where('t.showtime_id', showtimeId)
        .whereNot('t.status', 'cancelled');

      if (status) {
        baseQuery.andWhere('t.status', status);
      }

      const countRow = await baseQuery.clone().count({ total: 't.id' }).first();
      const total = Number.parseInt(countRow?.total ?? '0', 10);

      const offset = (page - 1) * pageSize;
      const rows = await baseQuery
        .clone()
        .select(
          't.ticket_code',
          't.seat_label',
          't.status',
          't.checked_in_at',
          'b.code as booking_code',
          'b.contact_name',
          'b.contact_email',
          'b.contact_phone',
        )
        .orderBy('t.seat_label', 'asc')
        .limit(pageSize)
        .offset(offset);

      return { rows, total };
    },
  };
}
