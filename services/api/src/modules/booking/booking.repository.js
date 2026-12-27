const MY_BOOKING_SORT_COLUMNS = Object.freeze({
  createdAt: 'b.created_at',
});

const ADMIN_BOOKING_SORT_COLUMNS = Object.freeze({
  createdAt: 'b.created_at',
  totalAmount: 'b.total_amount',
});

function parseSortSpec(sort, allowedColumns) {
  const [columnKey = 'createdAt', rawDirection = 'desc'] = String(sort ?? '').split(':');
  if (!Object.hasOwn(allowedColumns, columnKey)) {
    return { column: allowedColumns.createdAt, direction: 'desc' };
  }
  const direction = rawDirection === 'asc' ? 'asc' : 'desc';
  return { column: allowedColumns[columnKey], direction };
}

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
          'b.contact_email',
          'b.contact_phone',
          'b.showtime_id',
          'b.status',
          'b.seat_amount',
          'b.combo_amount',
          'b.total_amount',
          'b.refund_amount',
          'b.refund_due_amount',
          'b.confirmed_payment_id',
          'b.expires_at',
          'b.cancelled_at',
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

    findBookingByCodeAndEmail(conn, { code, email }) {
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
          'b.contact_email',
          'b.contact_phone',
          'b.showtime_id',
          'b.status',
          'b.seat_amount',
          'b.combo_amount',
          'b.total_amount',
          'b.refund_amount',
          'b.refund_due_amount',
          'b.confirmed_payment_id',
          'b.expires_at',
          'b.cancelled_at',
          'st.format as showtime_format',
          'st.starts_at as showtime_starts_at',
          'm.title as movie_title',
          'c.name as cinema_name',
          'r.name as room_name',
          'r.cinema_id',
        )
        .where('b.code', code)
        .andWhere('b.contact_email', email)
        .first();
    },

    async listBookingsByUserId(conn, { userId, page = 1, pageSize = 20, sort = 'createdAt:desc' }) {
      const { column, direction } = parseSortSpec(sort, MY_BOOKING_SORT_COLUMNS);
      const baseQuery = conn('bookings as b').where('b.user_id', userId);
      const countRow = await baseQuery.clone().count({ total: 'b.id' }).first();
      const total = Number.parseInt(countRow?.total ?? '0', 10);

      const rows = await baseQuery
        .clone()
        .select('b.id', 'b.code', 'b.status', 'b.total_amount', 'b.created_at')
        .orderBy(column, direction)
        .orderBy('b.id', direction)
        .limit(pageSize)
        .offset((page - 1) * pageSize);

      return { rows, total };
    },

    async listAdminBookings(
      conn,
      {
        cinemaScope = null,
        cinemaId = null,
        showtimeId = null,
        status = null,
        code = null,
        from = null,
        to = null,
        page = 1,
        pageSize = 20,
        sort = 'createdAt:desc',
      },
    ) {
      const { column, direction } = parseSortSpec(sort, ADMIN_BOOKING_SORT_COLUMNS);
      const baseQuery = conn('bookings as b')
        .join('showtimes as st', 'st.id', 'b.showtime_id')
        .join('rooms as r', 'r.id', 'st.room_id');

      if (cinemaScope !== null) {
        baseQuery.where('r.cinema_id', cinemaScope);
      }
      if (cinemaId) {
        baseQuery.andWhere('r.cinema_id', cinemaId);
      }
      if (showtimeId) {
        baseQuery.andWhere('b.showtime_id', showtimeId);
      }
      if (status) {
        baseQuery.andWhere('b.status', status);
      }
      if (code) {
        baseQuery.andWhere('b.code', code);
      }
      if (from) {
        baseQuery.andWhere('st.starts_at', '>=', from);
      }
      if (to) {
        baseQuery.andWhere('st.starts_at', '<=', to);
      }

      const countRow = await baseQuery.clone().count({ total: 'b.id' }).first();
      const total = Number.parseInt(countRow?.total ?? '0', 10);

      const rows = await baseQuery
        .clone()
        .select(
          'b.id',
          'b.code',
          'b.status',
          'b.total_amount',
          'b.refund_amount',
          'b.contact_name',
          'b.contact_email',
          'b.contact_phone',
          'b.showtime_id',
          'r.cinema_id',
          'b.created_at',
          'b.cancelled_at',
        )
        .orderBy(column, direction)
        .orderBy('b.id', direction)
        .limit(pageSize)
        .offset((page - 1) * pageSize);

      return { rows, total };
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

    findOpenPaymentByBookingId(trx, bookingId) {
      return trx('booking_payments')
        .select('id', 'booking_id', 'payment_id', 'amount', 'status', 'created_at', 'updated_at')
        .where({ bookingId })
        .whereIn('status', ['initiating', 'pending'])
        .forUpdate()
        .first();
    },

    findBookingPaymentByRowIdForUpdate(trx, id) {
      return trx('booking_payments').select('*').where({ id }).forUpdate().first();
    },

    findBookingPaymentById(conn, bookingId, paymentId) {
      if (!paymentId) {
        return Promise.resolve(undefined);
      }
      return conn('booking_payments')
        .select('id', 'booking_id', 'payment_id', 'amount', 'status')
        .where({ bookingId, paymentId })
        .first();
    },

    async insertInitiatingPayment(trx, { bookingId, amount, createdAt = null }) {
      const [row] = await trx('booking_payments')
        .insert({
          bookingId,
          paymentId: null,
          amount,
          status: 'initiating',
          ...(createdAt ? { createdAt, updatedAt: createdAt } : {}),
        })
        .returning('*');
      return row;
    },

    finalizeInitiatingPayment(trx, id, paymentId, status = 'pending') {
      return trx('booking_payments').where({ id, status: 'initiating' }).update({
        paymentId,
        status,
        updatedAt: trx.fn.now(),
      });
    },

    markInitiatingPaymentFailed(conn, id, paymentId = null) {
      const patch = {
        status: 'failed',
        updatedAt: conn.fn.now(),
      };
      if (paymentId !== null && paymentId !== undefined) {
        patch.paymentId = paymentId;
      }
      return conn('booking_payments').where({ id, status: 'initiating' }).update(patch);
    },

    attachPaymentIdToFailedAttempt(trx, id, paymentId) {
      return trx('booking_payments')
        .where({ id, status: 'failed' })
        .whereNull('payment_id')
        .update({
          paymentId,
          updatedAt: trx.fn.now(),
        });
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

    lockBookingForUpdate(trx, bookingId) {
      return trx('bookings').select('*').where({ id: bookingId }).forUpdate().first();
    },

    findBookingSeatsWithIds(trx, bookingId) {
      return trx('booking_seats')
        .select('id', 'seat_id', 'seat_label', 'seat_type', 'price')
        .where({ bookingId })
        .orderBy('seat_id', 'asc');
    },

    async lockSeatsForUpdate(trx, seatIds) {
      if (seatIds.length === 0) {
        return [];
      }
      const result = await trx.raw(
        `SELECT id, row_label AS "rowLabel", seat_number AS "seatNumber", type, col_span AS "colSpan"
         FROM seats
         WHERE id = ANY(?::uuid[])
         ORDER BY id ASC
         FOR UPDATE`,
        [seatIds],
      );
      return result.rows;
    },

    async lockHoldsForShowtimeSeats(trx, showtimeId, seatIds) {
      if (seatIds.length === 0) {
        return [];
      }
      const result = await trx.raw(
        `SELECT id, hold_id AS "holdId", showtime_id AS "showtimeId", seat_id AS "seatId",
                booking_id AS "bookingId", expires_at AS "expiresAt"
         FROM seat_holds
         WHERE showtime_id = ? AND seat_id = ANY(?::uuid[])
         ORDER BY id ASC
         FOR UPDATE`,
        [showtimeId, seatIds],
      );
      return result.rows;
    },

    async findActiveTicketsForSeats(trx, showtimeId, seatIds) {
      if (seatIds.length === 0) {
        return [];
      }
      return trx('tickets')
        .select('id', 'seat_id', 'status')
        .where({ showtimeId })
        .whereIn('seat_id', seatIds)
        .whereNot('status', 'cancelled');
    },

    findPaymentByPaymentIdForUpdate(trx, paymentId) {
      if (!paymentId) {
        return Promise.resolve(undefined);
      }
      return trx('booking_payments').select('*').where({ paymentId }).forUpdate().first();
    },

    updatePaymentStatus(trx, paymentId, status) {
      return trx('booking_payments').where({ paymentId }).update({
        status,
        updatedAt: trx.fn.now(),
      });
    },

    markPaymentFailedIfPending(conn, bookingId, paymentId) {
      return conn('booking_payments').where({ bookingId, paymentId, status: 'pending' }).update({
        status: 'failed',
        updatedAt: conn.fn.now(),
      });
    },

    updateBookingStatus(trx, bookingId, patch) {
      return trx('bookings')
        .where({ id: bookingId })
        .update({
          ...patch,
          updatedAt: trx.fn.now(),
        });
    },

    insertTickets(trx, rows) {
      return trx('tickets').insert(rows).returning('*');
    },

    deleteHoldsByBookingId(trx, bookingId) {
      return trx('seat_holds').where({ bookingId }).del();
    },

    lockTicketsForBookingForUpdate(trx, bookingId) {
      return trx('tickets')
        .select(
          'id',
          'booking_id',
          'showtime_id',
          'seat_id',
          'ticket_code',
          'seat_label',
          'status',
          'checked_in_at',
        )
        .where({ bookingId })
        .orderBy('id', 'asc')
        .forUpdate();
    },

    cancelTicketsByBookingId(trx, bookingId) {
      return trx('tickets').where({ bookingId, status: 'valid' }).update({
        status: 'cancelled',
        updatedAt: trx.fn.now(),
      });
    },

    async findPendingRefundPayments(conn) {
      const result = await conn.raw(
        `SELECT
           bp.booking_id AS "bookingId",
           bp.payment_id AS "paymentId",
           CASE
             WHEN b.status = 'cancelled'
               AND b.confirmed_payment_id IS NOT NULL
               AND bp.payment_id = b.confirmed_payment_id
               AND b.refund_due_amount > 0
             THEN b.refund_due_amount
             ELSE bp.amount
           END AS "amount",
           b.status AS "bookingStatus"
         FROM booking_payments bp
         JOIN bookings b ON b.id = bp.booking_id
         WHERE bp.status = 'succeeded'
           AND bp.payment_id IS NOT NULL
           AND (
             (b.confirmed_at IS NULL AND b.status <> 'confirmed')
             OR (b.confirmed_payment_id IS NOT NULL AND bp.payment_id <> b.confirmed_payment_id)
             OR (
               b.status = 'cancelled'
               AND b.confirmed_payment_id IS NOT NULL
               AND bp.payment_id = b.confirmed_payment_id
               AND b.refund_due_amount > b.refund_amount
             )
           )
         ORDER BY bp.booking_id ASC, bp.payment_id ASC`,
      );
      return result.rows;
    },

    async expirePendingBookings(conn, currentTime) {
      const result = await conn.raw(
        `WITH candidates AS (
           SELECT id
           FROM bookings
           WHERE status = 'pending_payment' AND expires_at <= ?
           ORDER BY id ASC
           FOR UPDATE SKIP LOCKED
         )
         UPDATE bookings b
         SET status = 'expired', updated_at = now()
         FROM candidates c
         WHERE b.id = c.id`,
        [currentTime],
      );
      return result.rowCount ?? 0;
    },

    async deleteExpiredSeatHolds(conn, currentTime) {
      const result = await conn.raw(
        `WITH candidates AS (
           SELECT id
           FROM seat_holds
           WHERE expires_at <= ?
           ORDER BY id ASC
           FOR UPDATE SKIP LOCKED
         )
         DELETE FROM seat_holds sh
         USING candidates c
         WHERE sh.id = c.id`,
        [currentTime],
      );
      return result.rowCount ?? 0;
    },
  };
}
