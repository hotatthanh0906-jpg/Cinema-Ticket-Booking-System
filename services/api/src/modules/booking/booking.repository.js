/**
 * Repository cho đặt chỗ (`bookings`, `booking_seats`, `booking_combos`, `tickets`)
 * và các bước khóa phối hợp với `seat_holds`.
 *
 * Thứ tự khóa trong `createBooking`:
 * 1. `showtimes` (`FOR SHARE`)
 * 2. `seats` của hold (`ORDER BY id FOR KEY SHARE`)
 * 3. `seat_holds` (`ORDER BY id FOR UPDATE`)
 */
export function createBookingRepository() {
  return {
    findHoldRefsByHoldId(trx, holdId) {
      return trx('seat_holds')
        .select('id', 'showtime_id', 'seat_id', 'user_id', 'guest_token_hash', 'booking_id')
        .where({ holdId })
        .orderBy('id', 'asc');
    },

    lockShowtimeForShare(trx, showtimeId) {
      return trx('showtimes as st')
        .join('movies as m', 'm.id', 'st.movie_id')
        .join('rooms as r', 'r.id', 'st.room_id')
        .join('cinemas as c', 'c.id', 'r.cinema_id')
        .select(
          'st.id',
          'st.room_id',
          'st.starts_at',
          'st.ends_at',
          'st.format',
          'st.status',
          'r.cinema_id',
          'r.name as room_name',
          'c.name as cinema_name',
          'm.title as movie_title',
        )
        .where('st.id', showtimeId)
        .forShare('st')
        .first();
    },

    async lockSeatsForKeyShare(trx, seatIds) {
      const result = await trx.raw(
        `SELECT id, row_label AS "rowLabel", seat_number AS "seatNumber", type, col_span AS "colSpan"
         FROM seats
         WHERE id = ANY(?::uuid[])
         ORDER BY id ASC
         FOR KEY SHARE`,
        [seatIds],
      );
      return result.rows;
    },

    lockHoldRowsForUpdate(trx, holdId) {
      return trx('seat_holds')
        .select(
          'id',
          'hold_id',
          'showtime_id',
          'seat_id',
          'user_id',
          'guest_token_hash',
          'booking_id',
          'expires_at',
        )
        .where({ holdId })
        .orderBy('id', 'asc')
        .forUpdate();
    },

    findActiveCombosByIds(trx, comboIds) {
      if (comboIds.length === 0) {
        return Promise.resolve([]);
      }
      return trx('combos').select('id', 'name', 'price').whereIn('id', comboIds).where({
        isActive: true,
      });
    },

    async insertBooking(trx, values) {
      const [row] = await trx('bookings').insert(values).returning('*');
      return row;
    },

    insertBookingSeats(trx, rows) {
      return trx('booking_seats').insert(rows);
    },

    insertBookingCombos(trx, rows) {
      if (rows.length === 0) {
        return Promise.resolve([]);
      }
      return trx('booking_combos').insert(rows);
    },

    attachBookingToHold(trx, holdId, bookingId) {
      return trx('seat_holds').where({ holdId }).whereNull('booking_id').update({
        bookingId,
        updatedAt: trx.fn.now(),
      });
    },

    findBookingHeaderById(conn, bookingId) {
      return conn('bookings as b')
        .join('showtimes as st', 'st.id', 'b.showtime_id')
        .join('movies as m', 'm.id', 'st.movie_id')
        .join('rooms as r', 'r.id', 'st.room_id')
        .join('cinemas as c', 'c.id', 'r.cinema_id')
        .select(
          'b.id',
          'b.code',
          'b.user_id',
          'b.guest_token_hash',
          'b.showtime_id',
          'b.status',
          'b.seat_amount',
          'b.combo_amount',
          'b.total_amount',
          'b.expires_at',
          'st.format as showtime_format',
          'st.starts_at as showtime_starts_at',
          'm.title as movie_title',
          'c.name as cinema_name',
          'r.name as room_name',
          'r.cinema_id',
        )
        .where('b.id', bookingId)
        .first();
    },

    findBookingSeats(conn, bookingId) {
      return conn('booking_seats')
        .select('seat_label', 'seat_type', 'price')
        .where({ bookingId })
        .orderBy('seat_label', 'asc');
    },

    findBookingCombos(conn, bookingId) {
      return conn('booking_combos')
        .select('name', 'quantity', 'unit_price')
        .where({ bookingId })
        .orderBy('name', 'asc');
    },

    findBookingTickets(conn, bookingId) {
      return conn('tickets')
        .select('ticket_code', 'seat_label', 'status')
        .where({ bookingId })
        .orderBy('seat_label', 'asc');
    },

    findBookingForPayment(conn, bookingId) {
      return conn('bookings')
        .select('id', 'user_id', 'guest_token_hash', 'status', 'total_amount', 'expires_at')
        .where({ id: bookingId })
        .first();
    },

    findPendingPaymentByBookingId(conn, bookingId) {
      return conn('booking_payments')
        .select('id', 'booking_id', 'payment_id', 'amount', 'status', 'created_at')
        .where({ bookingId, status: 'pending' })
        .orderBy('created_at', 'desc')
        .first();
    },

    findBookingPaymentById(conn, bookingId, paymentId) {
      return conn('booking_payments')
        .select('id', 'booking_id', 'payment_id', 'amount', 'status')
        .where({ bookingId, paymentId })
        .first();
    },

    async insertBookingPayment(conn, { bookingId, paymentId, amount, status = 'pending' }) {
      const [row] = await conn('booking_payments')
        .insert({
          bookingId,
          paymentId,
          amount,
          status,
        })
        .onConflict('payment_id')
        .ignore()
        .returning('*');
      return row ?? null;
    },
  };
}
