export function createCinemaService(repository, AppError) {
  function requireCinema(result) {
    if (!result) throw new AppError('NOT_FOUND', 404, 'Không tìm thấy cụm rạp.');
    return result;
  }

  // Rely on the unique constraint so concurrent writes cannot both claim the same name.
  async function save(operation) {
    try {
      return requireCinema(await operation());
    } catch (error) {
      if (error.code === '23505' && error.constraint === 'cinemas_name_unique') {
        throw new AppError('INVALID_STATE', 409, 'Tên cụm rạp đã tồn tại.');
      }
      throw error;
    }
  }

  return {
    async list(query) {
      const { page, pageSize } = query;
      const { rows, total } = await repository.list(query);
      return {
        data: rows,
        meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
      };
    },

    async get(id) {
      return requireCinema(await repository.findById(id));
    },

    create(values) {
      return save(() => repository.create(values));
    },

    update(id, changes) {
      return save(() => repository.update(id, changes));
    },

    async remove(id) {
      try {
        // Foreign keys protect rooms, staff assignments and cinema-specific prices atomically.
        requireCinema(await repository.remove(id));
      } catch (error) {
        if (error.code === '23503') {
          throw new AppError(
            'INVALID_STATE',
            409,
            'Không thể xóa cụm rạp đang có dữ liệu liên kết.',
          );
        }
        throw error;
      }
    },
  };
}
