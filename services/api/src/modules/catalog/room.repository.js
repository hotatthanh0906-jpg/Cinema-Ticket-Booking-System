const ROOM_FIELDS = ['id', 'cinema_id', 'name', 'status'];

function roomSeats(db, roomId) {
  return db('seats')
    .where('room_id', roomId)
    .select('id', 'row_label as row', 'seat_number as number', 'type', 'col_span')
    .orderBy(['row_label', 'seat_number']);
}

// All queries for one replacement share the transaction and the locked room.
function seatTransaction(trx, roomId) {
  return {
    async hasSales() {
      // Lock every status, including drafts, so a concurrent opening cannot slip past this check.
      const shows = await trx('showtimes')
        .where('room_id', roomId)
        .select('status')
        .orderBy('id')
        .forUpdate();
      if (shows.some((show) => show.status === 'on_sale')) return true;
      const sold = await trx('tickets as t')
        .join('showtimes as s', 's.id', 't.showtime_id')
        .where('s.room_id', roomId)
        .whereNot('t.status', 'cancelled')
        .first('t.id');
      return Boolean(sold);
    },

    lockSeats() {
      return roomSeats(trx, roomId).forUpdate();
    },

    async hasReferences(ids) {
      const linked = await trx('seats')
        .where('room_id', roomId)
        .whereIn('id', ids)
        .andWhere((query) => {
          for (const table of ['seat_holds', 'booking_seats', 'tickets']) {
            query.orWhereExists(trx(table).select('id').whereColumn('seat_id', 'seats.id'));
          }
        })
        .first('id');
      return Boolean(linked);
    },

    async apply({ upserts, removedIds }) {
      if (removedIds.length) {
        await trx('seats').where('room_id', roomId).whereIn('id', removedIds).del();
      }
      if (upserts.length) {
        const rows = upserts.map(({ row, number, type, colSpan }) => ({
          roomId,
          rowLabel: row,
          seatNumber: number,
          type,
          colSpan,
        }));
        // PostgreSQL keeps the original primary key when a position already exists.
        await trx('seats')
          .insert(rows)
          .onConflict(['room_id', 'row_label', 'seat_number'])
          .merge(['type', 'col_span', 'updated_at']);
      }
      return roomSeats(trx, roomId);
    },
  };
}

export function createRoomRepository(db) {
  return {
    async list(cinemaId, { page, pageSize, sort = 'name:asc' }, scope) {
      // A missing or out-of-scope cinema is different from a cinema with no rooms.
      const parent = db('cinemas').where('id', cinemaId);
      if (scope !== null) parent.andWhere('id', scope);
      const cinema = await parent.first('id');
      if (!cinema) return null;

      const rooms = db('rooms').where('cinema_id', cinema.id);
      const count = await rooms.clone().count({ total: '*' }).first();
      const total = Number(count.total);
      const offset = (page - 1) * pageSize;
      if (offset >= total) return { rows: [], total };

      const [field, direction] = sort.split(':');
      const column = field === 'status' ? 'status' : 'name';
      const rows = await rooms
        .select(ROOM_FIELDS)
        .orderBy(column, direction === 'desc' ? 'desc' : 'asc')
        .orderBy('id')
        .limit(pageSize)
        .offset(offset);
      return { rows, total };
    },

    async findById(id, scope) {
      const query = db('rooms').where({ id });
      if (scope !== null) query.andWhere('cinema_id', scope);
      const room = await query.first(...ROOM_FIELDS);
      if (!room) return null;

      const seats = await roomSeats(db, room.id);
      return { ...room, seats };
    },

    withSeatTransaction(id, operation) {
      return db.transaction(async (trx) => {
        // Serialize replacements, including the first layout of a room with no seats yet.
        const room = await trx('rooms')
          .where({ id })
          .forUpdate()
          .first(...ROOM_FIELDS);
        if (!room) return null;
        return operation(room, seatTransaction(trx, room.id));
      });
    },

    async create(cinemaId, values) {
      const [room] = await db('rooms')
        .insert({ ...values, cinemaId })
        .returning(ROOM_FIELDS);
      return room;
    },

    async update(id, changes) {
      const [room] = await db('rooms')
        .where({ id })
        .update({ ...changes, updatedAt: db.fn.now() })
        .returning(ROOM_FIELDS);
      return room;
    },

    remove(id) {
      return db('rooms').where({ id }).del();
    },
  };
}
