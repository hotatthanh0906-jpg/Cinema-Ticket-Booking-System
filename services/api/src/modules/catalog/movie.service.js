import { normalizeSearch } from './normalize-search.js';

function withSearchTitle(fields) {
  if (fields.title === undefined) return fields;
  return { ...fields, titleSearch: normalizeSearch(fields.title) };
}

export function createMovieService(repository, AppError) {
  function missingMovie() {
    return new AppError('NOT_FOUND', 404, 'Không tìm thấy phim.');
  }

  async function checkGenres(tx, ids) {
    const found = new Set(await tx.lockGenreIds(ids));
    const details = [];
    for (const [index, id] of ids.entries()) {
      if (!found.has(id))
        details.push({ field: `genreIds.${index}`, message: 'Thể loại không tồn tại.' });
    }
    if (details.length) {
      throw new AppError('VALIDATION_ERROR', 422, 'Danh sách thể loại không hợp lệ.', details);
    }
  }

  return {
    async list(query) {
      const { page, pageSize } = query;
      const filters = query.q === undefined ? query : { ...query, q: normalizeSearch(query.q) };
      const { rows, total } = await repository.list(filters);
      return {
        data: rows,
        meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
      };
    },

    async get(id) {
      const movie = await repository.findById(id);
      if (!movie) throw missingMovie();
      return movie;
    },

    suggest(query) {
      return repository.suggest(normalizeSearch(query.q));
    },

    create({ genreIds, ...fields }) {
      return repository.transaction(async (tx) => {
        await checkGenres(tx, genreIds);
        const id = await tx.create(withSearchTitle(fields));
        await tx.setGenres(id, genreIds);
        return tx.findById(id);
      });
    },

    update(id, { genreIds, ...fields }) {
      return repository.transaction(async (tx) => {
        // Serialize concurrent genre replacements, including PATCH requests with no other fields.
        const current = await tx.lockMovie(id);
        if (!current) throw missingMovie();
        if (
          fields.durationMinutes !== undefined &&
          fields.durationMinutes !== current.durationMinutes &&
          (await tx.hasShowtimes(id))
        ) {
          throw new AppError(
            'INVALID_STATE',
            409,
            'Không thể đổi thời lượng phim đã có suất chiếu.',
          );
        }
        if (genreIds !== undefined) await checkGenres(tx, genreIds);
        await tx.update(id, withSearchTitle(fields));
        if (genreIds !== undefined) await tx.setGenres(id, genreIds);
        return tx.findById(id);
      });
    },

    async remove(id) {
      try {
        const deleted = await repository.remove(id);
        if (!deleted) throw missingMovie();
      } catch (error) {
        if (error.code === '23503' && error.constraint === 'showtimes_movie_id_foreign') {
          throw new AppError('INVALID_STATE', 409, 'Không thể xóa phim đã có suất chiếu.');
        }
        throw error;
      }
    },
  };
}
