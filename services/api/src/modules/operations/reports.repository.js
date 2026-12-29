import { db as defaultDb } from '../../db.js';

const PERIOD_SQL = {
  day: `to_char(st.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM-DD')`,
  week: `to_char(st.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'IYYY-"W"IW')`,
  month: `to_char(st.starts_at AT TIME ZONE 'Asia/Ho_Chi_Minh', 'YYYY-MM')`,
};

export function createReportsRepository(db = defaultDb) {
  return {
    async getRevenueReport({ fromDate, toDate, groupBy, cinemaId, movieId }) {
      const periodExpr = PERIOD_SQL[groupBy] || PERIOD_SQL.day;

      const ticketCounts = db('tickets')
        .select('booking_id')
        .count({ ticket_count: 'id' })
        .whereNot('status', 'cancelled')
        .groupBy('booking_id')
        .as('tc');

      const query = db('bookings as b')
        .join('showtimes as st', 'st.id', 'b.showtime_id')
        .join('rooms as r', 'r.id', 'st.room_id')
        .leftJoin(ticketCounts, 'tc.booking_id', 'b.id')
        .where('b.status', 'confirmed')
        .whereBetween('st.starts_at', [fromDate, toDate]);

      if (cinemaId) {
        query.andWhere('r.cinema_id', cinemaId);
      }
      if (movieId) {
        query.andWhere('st.movie_id', movieId);
      }

      const rows = await query
        .select(db.raw(`${periodExpr} AS period`))
        .sum({ revenue: db.raw('b.total_amount - b.refund_amount') })
        .sum({ tickets: db.raw('COALESCE(tc.ticket_count, 0)') })
        .groupByRaw(periodExpr)
        .orderByRaw(`${periodExpr} ASC`);

      return rows.map((row) => ({
        period: row.period,
        revenue: Number.parseInt(row.revenue ?? '0', 10),
        tickets: Number.parseInt(row.tickets ?? '0', 10),
      }));
    },

    async getTicketsReport({ fromDate, toDate, groupBy, cinemaId }) {
      const query = db('tickets as t')
        .join('showtimes as st', 'st.id', 't.showtime_id')
        .join('rooms as r', 'r.id', 'st.room_id')
        .join('cinemas as c', 'c.id', 'r.cinema_id')
        .join('movies as m', 'm.id', 'st.movie_id')
        .whereNot('t.status', 'cancelled')
        .whereBetween('st.starts_at', [fromDate, toDate]);

      if (cinemaId) {
        query.andWhere('r.cinema_id', cinemaId);
      }

      if (groupBy === 'cinema') {
        const rows = await query
          .select('c.id as cinema_id', 'c.name as cinema_name')
          .count({ tickets: 't.id' })
          .groupBy('c.id', 'c.name')
          .orderBy('tickets', 'desc')
          .orderBy('c.name', 'asc');

        return rows.map((row) => ({
          cinemaId: row.cinemaId,
          cinemaName: row.cinemaName,
          tickets: Number.parseInt(row.tickets ?? '0', 10),
        }));
      }

      const rows = await query
        .select('m.id as movie_id', 'm.title as movie_title')
        .count({ tickets: 't.id' })
        .groupBy('m.id', 'm.title')
        .orderBy('tickets', 'desc')
        .orderBy('m.title', 'asc');

      return rows.map((row) => ({
        movieId: row.movieId,
        movieTitle: row.movieTitle,
        tickets: Number.parseInt(row.tickets ?? '0', 10),
      }));
    },

    async getOccupancyReport({ fromDate, toDate, groupBy, cinemaId, movieId }) {
      const roomSeatCounts = db('seats')
        .select('room_id')
        .count({ seat_count: 'id' })
        .groupBy('room_id')
        .as('rsc');

      const showtimeSoldCounts = db('tickets')
        .select('showtime_id')
        .count({ sold_count: 'id' })
        .whereNot('status', 'cancelled')
        .groupBy('showtime_id')
        .as('ssc');

      const query = db('showtimes as st')
        .join('rooms as r', 'r.id', 'st.room_id')
        .join('cinemas as c', 'c.id', 'r.cinema_id')
        .join('movies as m', 'm.id', 'st.movie_id')
        .leftJoin(roomSeatCounts, 'rsc.room_id', 'r.id')
        .leftJoin(showtimeSoldCounts, 'ssc.showtime_id', 'st.id')
        .whereIn('st.status', ['started', 'completed'])
        .whereBetween('st.starts_at', [fromDate, toDate]);

      if (cinemaId) {
        query.andWhere('r.cinema_id', cinemaId);
      }
      if (movieId) {
        query.andWhere('st.movie_id', movieId);
      }

      if (groupBy === 'movie') {
        const rows = await query
          .select('m.id as movie_id', 'm.title as movie_title')
          .sum({ sold_seats: db.raw('COALESCE(ssc.sold_count, 0)') })
          .sum({ total_seats: db.raw('COALESCE(rsc.seat_count, 0)') })
          .groupBy('m.id', 'm.title')
          .orderBy('m.title', 'asc');

        return rows.map((row) => ({
          movieId: row.movieId,
          movieTitle: row.movieTitle,
          soldSeats: Number.parseInt(row.soldSeats ?? '0', 10),
          totalSeats: Number.parseInt(row.totalSeats ?? '0', 10),
        }));
      }

      const rows = await query
        .select(
          'st.id as showtime_id',
          'm.title as movie_title',
          'c.name as cinema_name',
          'r.name as room_name',
          'st.starts_at',
          db.raw('COALESCE(ssc.sold_count, 0)::int AS sold_seats'),
          db.raw('COALESCE(rsc.seat_count, 0)::int AS total_seats'),
        )
        .orderBy('st.starts_at', 'asc');

      return rows.map((row) => ({
        showtimeId: row.showtimeId,
        movieTitle: row.movieTitle,
        cinemaName: row.cinemaName,
        roomName: row.roomName,
        startsAt: new Date(row.startsAt).toISOString(),
        soldSeats: Number.parseInt(row.soldSeats ?? '0', 10),
        totalSeats: Number.parseInt(row.totalSeats ?? '0', 10),
      }));
    },
  };
}
