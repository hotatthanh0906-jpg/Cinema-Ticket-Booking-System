import { resolveReportDateRange } from '@cinema/shared/reports';
import { AppError } from '../../utils/app-error.js';
import { createReportsRepository } from './reports.repository.js';

export function computeOccupancyRate(soldSeats, totalSeats) {
  if (!totalSeats || totalSeats <= 0) {
    return 0;
  }
  return Number((soldSeats / totalSeats).toFixed(4));
}

function resolveScopedCinemaId({ cinemaScope, requestedCinemaId }) {
  if (cinemaScope === null || cinemaScope === undefined) {
    return requestedCinemaId ?? null;
  }
  const normalizedScope = cinemaScope.toLowerCase();
  if (requestedCinemaId && requestedCinemaId.toLowerCase() !== normalizedScope) {
    throw new AppError('NOT_FOUND', 404, 'Không tìm thấy dữ liệu cụm rạp');
  }
  return normalizedScope;
}

function validateAndResolveDates({ from, to, now }) {
  const { fromDate, toDate } = resolveReportDateRange({ from, to, now });
  if (fromDate.getTime() > toDate.getTime()) {
    throw new AppError('VALIDATION_ERROR', 422, 'Khoảng thời gian không hợp lệ', [
      { field: 'from', message: 'Ngày bắt đầu không được lớn hơn ngày kết thúc' },
    ]);
  }
  return { fromDate, toDate };
}

export function createReportsService({
  repository = createReportsRepository(),
  now = () => new Date(),
} = {}) {
  return {
    async getRevenue({ cinemaScope, from, to, groupBy, cinemaId, movieId }) {
      const effectiveCinemaId = resolveScopedCinemaId({
        cinemaScope,
        requestedCinemaId: cinemaId,
      });
      const { fromDate, toDate } = validateAndResolveDates({ from, to, now });

      return repository.getRevenueReport({
        fromDate,
        toDate,
        groupBy,
        cinemaId: effectiveCinemaId,
        movieId,
      });
    },

    async getTickets({ cinemaScope, from, to, groupBy, cinemaId }) {
      const effectiveCinemaId = resolveScopedCinemaId({
        cinemaScope,
        requestedCinemaId: cinemaId,
      });
      const { fromDate, toDate } = validateAndResolveDates({ from, to, now });

      return repository.getTicketsReport({
        fromDate,
        toDate,
        groupBy,
        cinemaId: effectiveCinemaId,
      });
    },

    async getOccupancy({ cinemaScope, from, to, groupBy, cinemaId, movieId }) {
      const effectiveCinemaId = resolveScopedCinemaId({
        cinemaScope,
        requestedCinemaId: cinemaId,
      });
      const { fromDate, toDate } = validateAndResolveDates({ from, to, now });

      const rows = await repository.getOccupancyReport({
        fromDate,
        toDate,
        groupBy,
        cinemaId: effectiveCinemaId,
        movieId,
      });

      return rows.map((row) => ({
        ...row,
        rate: computeOccupancyRate(row.soldSeats, row.totalSeats),
      }));
    },
  };
}
