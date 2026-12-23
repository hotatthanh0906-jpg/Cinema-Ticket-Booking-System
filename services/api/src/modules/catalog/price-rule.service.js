const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const KEY_FIELDS = ['cinemaId', 'format', 'seatType', 'dayType'];

export function createPriceRuleService(repository, AppError) {
  function missing() {
    return new AppError('NOT_FOUND', 404, 'Không tìm thấy quy tắc giá.');
  }

  function coverageLost() {
    return new AppError(
      'INVALID_STATE',
      409,
      'Không thể xóa hoặc chuyển giá vì có suất đang mở bán sẽ thiếu giá ghế.',
    );
  }

  function validScope(scope) {
    // null means admin; anything else must be a cinema id, so a bad token fails closed.
    return scope === null || (typeof scope === 'string' && UUID.test(scope));
  }

  // Another request holds a relevant show or rule row: fail fast instead of hanging.
  // 55P03 is lock_not_available (NOWAIT), 40P01 a deadlock between concurrent admin changes.
  function busy() {
    return new AppError(
      'INVALID_STATE',
      409,
      'Suất chiếu liên quan đang được xử lý, vui lòng thử lại sau.',
    );
  }

  function translate(error) {
    if (error.code === '23505' && error.constraint === 'price_rules_unique_scope') {
      return new AppError('INVALID_STATE', 409, 'Giá cho tổ hợp này đã tồn tại.');
    }
    if (error.code === '23503' && error.constraint === 'price_rules_cinema_id_foreign') {
      return new AppError('VALIDATION_ERROR', 422, 'Dữ liệu không hợp lệ.', [
        { field: 'cinemaId', message: 'Cụm rạp không tồn tại.' },
      ]);
    }
    if (error.code === '55P03' || error.code === '40P01') return busy();
    return error;
  }

  async function save(operation) {
    try {
      const rule = await operation();
      if (!rule) throw missing();
      return rule;
    } catch (error) {
      throw translate(error);
    }
  }

  const sameKey = (a, b) => KEY_FIELDS.every((field) => (a[field] ?? null) === (b[field] ?? null));

  return {
    async list(query, scope) {
      if (!validScope(scope)) {
        throw new AppError('FORBIDDEN', 403, 'Bạn không có quyền xem bảng giá.');
      }
      const { rows, total } = await repository.list(query, scope);
      const { page, pageSize } = query;
      return {
        data: rows,
        meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
      };
    },

    create(body) {
      return save(() => repository.create({ ...body, cinemaId: body.cinemaId ?? null }));
    },

    update(id, body) {
      if (!KEY_FIELDS.some((field) => body[field] !== undefined)) {
        return save(() => repository.update(id, body));
      }
      return save(() =>
        repository.withGuard(id, async (rule, tx) => {
          const saved = await tx.update(id, body);
          // A key that is rewritten to itself keeps coverage; only a real move needs the check.
          if (!sameKey(rule, saved) && (await tx.hasUncovered(rule))) throw coverageLost();
          return saved;
        }),
      );
    },

    async remove(id) {
      try {
        const removed = await repository.withGuard(id, async (rule, tx) => {
          await tx.remove(id);
          // Throwing rolls the transaction back, so the rule survives.
          if (await tx.hasUncovered(rule)) throw coverageLost();
          return true;
        });
        if (!removed) throw missing();
      } catch (error) {
        throw translate(error);
      }
    },
  };
}
