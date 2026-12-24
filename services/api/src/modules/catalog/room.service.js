import { planSeatChanges } from './seat-changes.js';

export function createRoomService(repository, AppError) {
  function missingCinema() {
    return new AppError('NOT_FOUND', 404, 'Không tìm thấy cụm rạp.');
  }

  function missingRoom() {
    return new AppError('NOT_FOUND', 404, 'Không tìm thấy phòng chiếu.');
  }

  function linkedSeats() {
    return new AppError(
      'INVALID_STATE',
      409,
      'Không thể xóa hoặc đổi ghế đang có dữ liệu liên kết.',
    );
  }

  async function save(operation) {
    try {
      const room = await operation();
      if (!room) throw missingRoom();
      return room;
    } catch (error) {
      if (error.code === '23505' && error.constraint === 'rooms_cinema_id_name_unique') {
        throw new AppError('INVALID_STATE', 409, 'Tên phòng đã tồn tại trong cụm rạp.');
      }
      if (error.code === '23503' && error.constraint === 'rooms_cinema_id_foreign') {
        throw missingCinema();
      }
      throw error;
    }
  }

  return {
    async list(cinemaId, query, scope) {
      if (scope === undefined) throw missingCinema();
      const result = await repository.list(cinemaId, query, scope);
      if (!result) throw missingCinema();
      const { rows, total } = result;
      const { page, pageSize } = query;
      return {
        data: rows,
        meta: { page, pageSize, total, totalPages: Math.ceil(total / pageSize) },
      };
    },

    async get(id, scope) {
      if (scope === undefined) throw missingRoom();
      const room = await repository.findById(id, scope);
      if (!room) throw missingRoom();
      return room;
    },

    create(cinemaId, values) {
      return save(() => repository.create(cinemaId, values));
    },

    update(id, changes) {
      return save(() => repository.update(id, changes));
    },

    async replaceSeats(id, seats) {
      try {
        const result = await repository.withSeatTransaction(id, async (room, tx) => {
          if (await tx.hasSales()) {
            throw new AppError('INVALID_STATE', 409, 'Phòng có suất đang mở bán hoặc đã bán vé.');
          }
          const current = await tx.lockSeats();
          const changes = planSeatChanges(current, seats);
          const affected = [...changes.changedIds, ...changes.removedIds];
          if (affected.length && (await tx.hasReferences(affected))) throw linkedSeats();
          if (!affected.length && !changes.upserts.length) return { ...room, seats: current };
          return { ...room, seats: await tx.apply(changes) };
        });
        if (!result) throw missingRoom();
        return result;
      } catch (error) {
        // Translate FK failures only after the transaction has rolled back.
        if (error.code === '23503') throw linkedSeats();
        throw error;
      }
    },

    async remove(id) {
      try {
        // The showtimes FK blocks deletion even if a screening is created concurrently.
        const deleted = await repository.remove(id);
        if (!deleted) throw missingRoom();
      } catch (error) {
        if (error.code === '23503') {
          throw new AppError(
            'INVALID_STATE',
            409,
            'Không thể xóa phòng đã có suất chiếu hoặc dữ liệu liên kết.',
          );
        }
        throw error;
      }
    },
  };
}
