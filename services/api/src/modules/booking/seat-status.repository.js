/**
 * Repository đọc dữ liệu sơ đồ ghế, vé chưa hủy và giữ ghế còn hiệu lực.
 * Không xóa dòng giữ ghế hết hạn trong luồng đọc (chỉ lọc bằng `expires_at > now`).
 */
export function createSeatStatusRepository(db) {
  return {
    findSeatsByRoomId(roomId) {
      return db('seats')
        .select('id', 'row_label', 'seat_number', 'type', 'col_span')
        .where({ roomId })
        .orderBy([
          { column: 'row_label', order: 'asc' },
          { column: 'seat_number', order: 'asc' },
        ]);
    },

    findActiveTicketSeatIds(showtimeId) {
      return db('tickets')
        .select('seat_id')
        .where({ showtimeId })
        .whereNot({ status: 'cancelled' });
    },

    findActiveHolds(showtimeId, nowDate) {
      return db('seat_holds')
        .select('seat_id', 'user_id', 'guest_token_hash', 'booking_id')
        .where({ showtimeId })
        .andWhere('expires_at', '>', nowDate);
    },
  };
}
