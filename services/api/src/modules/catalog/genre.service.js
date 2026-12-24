export function createGenreService(repository, AppError) {
  function missingGenre() {
    return new AppError('NOT_FOUND', 404, 'Không tìm thấy thể loại.');
  }

  // Let the unique constraint arbitrate concurrent creates and renames.
  async function save(operation) {
    try {
      return await operation();
    } catch (error) {
      if (error.code === '23505' && error.constraint === 'genres_name_unique') {
        throw new AppError('INVALID_STATE', 409, 'Tên thể loại đã tồn tại.');
      }
      throw error;
    }
  }

  return {
    async list({ page, pageSize }) {
      const { rows, total } = await repository.list({ page, pageSize });
      return {
        data: rows,
        meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
      };
    },

    create(values) {
      return save(() => repository.create(values));
    },

    async update(id, changes) {
      const genre = await save(() => repository.update(id, changes));
      if (!genre) throw missingGenre();
      return genre;
    },

    async remove(id) {
      try {
        // Do not detach movies. The FK also covers a link created during this request.
        const deleted = await repository.remove(id);
        if (!deleted) throw missingGenre();
      } catch (error) {
        if (error.code === '23503' && error.constraint === 'movie_genres_genre_id_foreign') {
          throw new AppError(
            'INVALID_STATE',
            409,
            'Không thể xóa thể loại đang được phim sử dụng.',
          );
        }
        throw error;
      }
    },
  };
}
