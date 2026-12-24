import { selectPageWithTotal } from './paginate.js';

const SUGGESTION_LIMIT = 8;

function toContainsLikePattern(term) {
  // Treat LIKE wildcards and escape characters in the user's search as literal characters.
  return `%${term.replace(/[\\%_]/g, '\\$&')}%`;
}

function withGenres(db, query) {
  return query
    .leftJoin('movie_genres as mg', 'mg.movie_id', 'm.id')
    .leftJoin('genres as g', 'g.id', 'mg.genre_id')
    .groupBy('m.id')
    .select(
      'm.id',
      'm.title',
      'm.original_title',
      'm.synopsis',
      'm.duration_minutes',
      'm.age_rating',
      'm.status',
      'm.poster_url',
      'm.trailer_url',
      // PostgreSQL DATE represents a calendar day. Avoid timezone conversion by the driver.
      db.raw("to_char(m.release_date, 'YYYY-MM-DD') as ??", ['releaseDate']),
      db.raw(`coalesce(
        json_agg(json_build_object('id', g.id, 'name', g.name) order by g.name, g.id)
          filter (where g.id is not null), '[]'::json
      ) as genres`),
    );
}

export function createMovieRepository(db) {
  return {
    transaction(operation) {
      return db.transaction((trx) => operation(createMovieRepository(trx)));
    },

    async list({ page, pageSize, q, genreId, status, sort = 'releaseDate:desc' }) {
      const query = db('movies as m');
      if (q !== undefined) {
        query.where('m.title_search', 'like', toContainsLikePattern(q));
      }
      if (status) query.where('m.status', status);
      if (genreId) {
        // Filter the movie, not the joined genres used to build its response.
        query.whereExists(
          db('movie_genres as filter_genre')
            .select('filter_genre.movie_id')
            .whereColumn('filter_genre.movie_id', 'm.id')
            .where('filter_genre.genre_id', genreId),
        );
      }

      const [field, rawDirection] = sort.split(':');
      const direction = rawDirection === 'asc' ? 'asc' : 'desc';
      const column = field === 'title' ? 'm.title' : 'm.release_date';
      const pageQuery = withGenres(db, query.clone())
        .orderBy(column, direction, 'last')
        .orderBy('m.id')
        .limit(pageSize)
        .offset((page - 1) * pageSize);
      // Outer order uses projected columns; the ISO date text sorts like the DATE itself.
      const outerColumn = field === 'title' ? 'p.title' : 'p.releaseDate';
      return selectPageWithTotal(db, {
        filtered: query,
        pageQuery,
        order: [
          [outerColumn, direction, 'last'],
          ['p.id', 'asc'],
        ],
      });
    },

    findById(id) {
      return withGenres(db, db('movies as m').where('m.id', id)).first();
    },

    suggest(q) {
      return db('movies')
        .where('title_search', 'like', toContainsLikePattern(q))
        .orderBy('title_search', 'asc')
        .orderBy('id', 'asc')
        .limit(SUGGESTION_LIMIT)
        .select('id', 'title', 'poster_url');
    },

    lockMovie(id) {
      return db('movies').where({ id }).forUpdate().first('id', 'duration_minutes');
    },

    async hasShowtimes(id) {
      return Boolean(await db('showtimes').where('movie_id', id).first('id'));
    },

    lockGenreIds(ids) {
      // Keep the verified genres available until the transaction commits.
      return db('genres').whereIn('id', ids).orderBy('id').forKeyShare().pluck('id');
    },

    async create(values) {
      const [movie] = await db('movies').insert(values).returning('id');
      return movie.id;
    },

    update(id, changes) {
      return db('movies')
        .where({ id })
        .update({ ...changes, updatedAt: db.fn.now() });
    },

    async setGenres(movieId, genreIds) {
      await db('movie_genres').where('movie_id', movieId).whereNotIn('genre_id', genreIds).del();
      const links = genreIds.map((genreId) => ({ movieId, genreId }));
      await db('movie_genres').insert(links).onConflict(['movie_id', 'genre_id']).ignore();
    },

    remove(id) {
      // The FK cascade removes only the join rows. A showtime FK prevents the entire delete.
      return db('movies').where({ id }).del();
    },
  };
}
