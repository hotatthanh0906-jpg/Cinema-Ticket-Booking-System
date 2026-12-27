import { selectPageWithTotal } from './paginate.js';

const BASE_COLUMNS = [
  's.id',
  's.movie_id',
  's.room_id',
  'r.cinema_id',
  's.starts_at',
  's.ends_at',
  's.format',
  's.language_mode',
  's.status',
];

// SQL twin of effectiveStatus(): same rules, so filtering before pagination matches the DTO.
function effectiveStatusSql(now) {
  return {
    sql: `CASE
      WHEN s.status IN ('on_sale', 'started') AND s.ends_at <= ? THEN 'completed'
      WHEN s.status = 'on_sale' AND s.starts_at <= ? THEN 'started'
      ELSE s.status END`,
    bindings: [now, now],
  };
}

function scoped(query, scope) {
  // Only an explicit null means "all cinemas"; undefined fails in Knex instead of leaking rows.
  if (scope !== null) query.where('r.cinema_id', scope);
  return query;
}

function showtimeQuery(db) {
  return db('showtimes as s').join('rooms as r', 'r.id', 's.room_id');
}

export function createShowtimeRepository(db) {
  return {
    transaction(operation) {
      return db.transaction((trx) => operation(createShowtimeRepository(trx)));
    },

    async list({
      page,
      pageSize,
      sort = 'startsAt:asc',
      status,
      movieId,
      cinemaId,
      date,
      format,
      timeFrom,
      timeTo,
      scope,
      now,
    }) {
      const query = scoped(showtimeQuery(db), scope);
      if (status) {
        const effective = effectiveStatusSql(now);
        query.whereRaw(`${effective.sql} = ?`, [...effective.bindings, status]);
      }
      if (movieId) query.andWhere('s.movie_id', movieId);
      // Always AND with scope above so staff/manager cannot escape their assigned cinema.
      if (cinemaId) query.andWhere('r.cinema_id', cinemaId);
      if (format) query.andWhere('s.format', format);
      if (date) {
        query
          .andWhereRaw("s.starts_at >= ((?::date)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')", [
            date,
          ])
          .andWhereRaw(
            "s.starts_at < (((?::date) + 1)::timestamp AT TIME ZONE 'Asia/Ho_Chi_Minh')",
            [date],
          );
      }
      if (timeFrom) {
        query.andWhereRaw(
          "date_trunc('minute', s.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::time >= ?::time",
          [timeFrom],
        );
      }
      if (timeTo) {
        query.andWhereRaw(
          "date_trunc('minute', s.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh')::time <= ?::time",
          [timeTo],
        );
      }

      const direction = sort.endsWith(':desc') ? 'desc' : 'asc';
      const pageQuery = query
        .clone()
        .select(...BASE_COLUMNS)
        .orderBy('s.starts_at', direction)
        .orderBy('s.id')
        .limit(pageSize)
        .offset((page - 1) * pageSize);
      return selectPageWithTotal(db, {
        filtered: query,
        pageQuery,
        order: [
          ['p.startsAt', direction],
          ['p.id', 'asc'],
        ],
      });
    },

    findDetail(id, scope) {
      return scoped(showtimeQuery(db), scope)
        .join('cinemas as c', 'c.id', 'r.cinema_id')
        .join('movies as m', 'm.id', 's.movie_id')
        .where('s.id', id)
        .first(
          ...BASE_COLUMNS,
          { movieTitle: 'm.title', cinemaName: 'c.name', roomName: 'r.name' },
          // Internal only: seat types decide minPrice and are never part of the DTO.
          db.raw(
            'ARRAY(SELECT DISTINCT type FROM seats WHERE room_id = s.room_id ORDER BY type) AS seat_types',
          ),
        );
    },

    // Plain read used to learn the target room before taking locks in room -> showtime order.
    findShowtime(id, scope) {
      return scoped(showtimeQuery(db), scope)
        .where('s.id', id)
        .first(...BASE_COLUMNS);
    },

    // Locks only the showtime row; the room may be shared with other showtimes.
    lockShowtime(id, scope) {
      return scoped(showtimeQuery(db), scope)
        .where('s.id', id)
        .forUpdate('s')
        .first(...BASE_COLUMNS);
    },

    // FOR SHARE blocks movie.service from changing the duration while we derive endsAt.
    lockMovie(id) {
      return db('movies').where({ id }).forShare().first('id', 'duration_minutes');
    },

    // Locking the room serializes overlap checks and room status changes for concurrent writes.
    lockRoom(id, scope) {
      const query = db('rooms').where({ id });
      if (scope !== null) query.andWhere('cinema_id', scope);
      return query.forUpdate().first('id', 'cinema_id', 'status');
    },

    async hasOverlap({ roomId, startsAt, blockedUntil, excludeId }) {
      const query = db('showtimes')
        .where('room_id', roomId)
        .whereNot('status', 'cancelled')
        .where('starts_at', '<', blockedUntil)
        .where('blocked_until', '>', startsAt);
      if (excludeId) query.whereNot('id', excludeId);
      return Boolean(await query.first('id'));
    },

    findPriceRules({ cinemaId, format, dayType }) {
      // Same query as pricing.repository, but bound to this transaction.
      return db('price_rules')
        .select({ cinemaId: 'cinema_id', seatType: 'seat_type' }, 'price')
        .where({ format, day_type: dayType })
        .andWhere((scope) => scope.where('cinema_id', cinemaId).orWhereNull('cinema_id'));
    },

    async hasActiveTickets(showtimeId) {
      // tickets belongs to migration 004; the table may not exist yet on a 003-only database.
      const { rows } = await db.raw("SELECT to_regclass('tickets') IS NOT NULL AS present");
      if (!rows[0].present) return false;
      const ticket = await db('tickets')
        .where('showtime_id', showtimeId)
        // A NULL status is not proven cancelled, so it counts as sold (whereNot would skip it).
        .whereRaw('status IS DISTINCT FROM ?', ['cancelled'])
        .first('id');
      return Boolean(ticket);
    },

    async create(values) {
      const [row] = await db('showtimes').insert(values).returning('id');
      return row.id;
    },

    update(id, changes, { cancelGuard = false } = {}) {
      const query = db('showtimes').where({ id });
      if (cancelGuard) {
        // now() is frozen at transaction start, so use clock_timestamp() for the start cutoff.
        query.andWhere((guard) =>
          guard
            .where('status', 'draft')
            .orWhere((sale) =>
              sale.where('status', 'on_sale').whereRaw('starts_at > clock_timestamp()'),
            ),
        );
      }
      // Resolves to the number of affected rows.
      return query.update({ ...changes, updatedAt: db.fn.now() });
    },

    remove(id) {
      return db('showtimes').where({ id, status: 'draft' }).del();
    },
  };
}
