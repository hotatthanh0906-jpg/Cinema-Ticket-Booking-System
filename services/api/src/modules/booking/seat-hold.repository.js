/**
 * Repository thao tác bảng `seat_holds` và khóa hàng theo đúng thứ tự:
 * `pg_advisory_xact_lock(showtime, owner)` -> `showtimes (FOR SHARE)` -> `seats ORDER BY id (FOR UPDATE)`.
 * Không khóa ngược với luồng sửa sơ đồ ghế / suất chiếu của Catalog (rooms -> showtimes -> seats).
 */
export function createSeatHoldRepository() {
  return {
    async acquireOwnerLock(trx, showtimeId, ownerKey) {
      const lockKey = `seat-hold:${showtimeId}:${ownerKey}`;
      await trx.raw('SELECT pg_advisory_xact_lock(hashtextextended(?, 0))', [lockKey]);
    },

    lockShowtime(trx, showtimeId) {
      return trx('showtimes')
        .select('id', 'room_id', 'starts_at', 'ends_at', 'status')
        .where({ id: showtimeId })
        .forShare()
        .first();
    },

    lockSeatsInRequestedRows(trx, roomId, seatIds) {
      return trx('seats')
        .select('id', 'row_label', 'seat_number', 'type', 'col_span')
        .where({ roomId })
        .whereIn('row_label', function selectRequestedRows() {
          this.select('row_label').from('seats').where({ roomId }).whereIn('id', seatIds);
        })
        .orderBy('id', 'asc')
        .forUpdate();
    },

    findRoomSeats(trx, roomId) {
      return trx('seats')
        .select('id', 'row_label', 'seat_number', 'type', 'col_span')
        .where({ roomId })
        .orderBy([
          { column: 'row_label', order: 'asc' },
          { column: 'seat_number', order: 'asc' },
        ]);
    },

    findActiveTicketSeatIds(trx, showtimeId) {
      return trx('tickets')
        .select('seat_id')
        .where({ showtimeId })
        .whereNot({ status: 'cancelled' });
    },

    findActiveHolds(trx, showtimeId, nowDate) {
      return trx('seat_holds')
        .select('seat_id', 'user_id', 'guest_token_hash', 'booking_id')
        .where({ showtimeId })
        .andWhere('expires_at', '>', nowDate);
    },

    deleteExpiredHoldsForSeats(trx, showtimeId, seatIds, nowDate) {
      return trx('seat_holds')
        .where({ showtimeId })
        .whereIn('seat_id', seatIds)
        .andWhere('expires_at', '<=', nowDate)
        .del();
    },

    deleteOwnerHoldsForShowtime(trx, showtimeId, owner) {
      const query = trx('seat_holds').where({ showtimeId }).whereNull('booking_id');
      if (owner.type === 'user') {
        return query.andWhere({ userId: owner.userId }).del();
      }
      return query.andWhere({ guestTokenHash: owner.guestTokenHash }).del();
    },

    insertHolds(trx, rows) {
      return trx('seat_holds').insert(rows);
    },

    deleteHoldByOwner(db, { holdId, owner }) {
      const query = db('seat_holds').where({ holdId }).whereNull('booking_id');
      if (owner.type === 'user') {
        return query.andWhere({ userId: owner.userId }).del();
      }
      return query.andWhere({ guestTokenHash: owner.guestTokenHash }).del();
    },
  };
}
