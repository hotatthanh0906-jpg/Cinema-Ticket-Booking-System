export function createComboService(repository, AppError) {
  function missing() {
    return new AppError('NOT_FOUND', 404, 'Không tìm thấy combo.');
  }

  return {
    async list(query) {
      const { rows, total } = await repository.list(query);
      const { page, pageSize } = query;
      return {
        data: rows,
        meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
      };
    },

    create(body) {
      // Explicit default so a missing flag cannot create a hidden combo.
      return repository.create({ ...body, isActive: body.isActive ?? true });
    },

    async update(id, body) {
      const combo = await repository.update(id, body);
      if (!combo) throw missing();
      return combo;
    },

    async remove(id) {
      try {
        const deleted = await repository.remove(id);
        if (!deleted) throw missing();
      } catch (error) {
        // booking_combos keeps a foreign key to sold combos; admins should disable them instead.
        if (error.code === '23503') {
          throw new AppError(
            'INVALID_STATE',
            409,
            'Combo đã được đặt, hãy tắt kích hoạt thay vì xóa.',
          );
        }
        throw error;
      }
    },
  };
}
