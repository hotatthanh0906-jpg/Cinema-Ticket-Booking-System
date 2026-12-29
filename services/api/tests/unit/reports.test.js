import { describe, expect, it, vi } from 'vitest';
import {
  occupancyReportSchema,
  resolveReportDateRange,
  revenueReportSchema,
  ticketsReportSchema,
} from '@cinema/shared/reports';
import {
  computeOccupancyRate,
  createReportsService,
} from '../../src/modules/operations/reports.service.js';

describe('Reports schemas, date range & occupancy helpers (3.8)', () => {
  it('kiểm chứng schema query cho revenue, tickets và occupancy', () => {
    expect(
      revenueReportSchema.safeParse({
        query: { from: '2026-12-01', to: '2026-12-20', groupBy: 'week' },
        params: {},
      }).success,
    ).toBe(true);

    expect(
      revenueReportSchema.safeParse({
        query: { groupBy: 'invalid' },
        params: {},
      }).success,
    ).toBe(false);

    expect(
      ticketsReportSchema.safeParse({
        query: { groupBy: 'cinema' },
        params: {},
      }).success,
    ).toBe(true);

    expect(
      occupancyReportSchema.safeParse({
        query: { groupBy: 'movie' },
        params: {},
      }).success,
    ).toBe(true);
  });

  it('resolveReportDateRange quy đổi YYYY-MM-DD theo múi giờ Asia/Ho_Chi_Minh (+07:00)', () => {
    const { fromDate, toDate } = resolveReportDateRange({
      from: '2026-12-20',
      to: '2026-12-21',
    });

    // 2026-12-20 00:00:00 +07:00 = 2026-12-19T17:00:00.000Z
    expect(fromDate.toISOString()).toBe('2026-12-19T17:00:00.000Z');
    // 2026-12-21 23:59:59.999 +07:00 = 2026-12-21T16:59:59.999Z
    expect(toDate.toISOString()).toBe('2026-12-21T16:59:59.999Z');
  });

  it('tính tỉ lệ lấp đầy bằng tổng vé bán / tổng ghế (không lấy trung bình tỉ lệ)', async () => {
    // Suất 1: 10/10 ghế (100%), Suất 2: 10/100 ghế (10%)
    // Trung bình cộng tỉ lệ = 0.55 (SAI). Tổng vé / tổng ghế = 20/110 = 0.1818 (ĐÚNG).
    expect(computeOccupancyRate(20, 110)).toBe(0.1818);
    expect(computeOccupancyRate(0, 0)).toBe(0);

    const repository = {
      getOccupancyReport: vi
        .fn()
        .mockResolvedValue([
          { movieId: 'm1', movieTitle: 'Phim A', soldSeats: 20, totalSeats: 110 },
        ]),
    };
    const service = createReportsService({ repository });

    const data = await service.getOccupancy({
      cinemaScope: null,
      from: '2026-12-01',
      to: '2026-12-25',
      groupBy: 'movie',
    });
    expect(data[0].rate).toBe(0.1818);
  });

  it('chặn 404 khi manager lọc cinemaId của rạp khác và 422 khi from > to', async () => {
    const service = createReportsService({
      repository: {
        getRevenueReport: vi.fn(),
        getTicketsReport: vi.fn(),
        getOccupancyReport: vi.fn(),
      },
    });

    await expect(
      service.getRevenue({
        cinemaScope: '11111111-1111-4111-8111-111111111111',
        cinemaId: '22222222-2222-4222-8222-222222222222',
        groupBy: 'day',
      }),
    ).rejects.toMatchObject({ status: 404, code: 'NOT_FOUND' });

    await expect(
      service.getTickets({
        cinemaScope: null,
        from: '2026-12-25',
        to: '2026-12-20',
        groupBy: 'movie',
      }),
    ).rejects.toMatchObject({ status: 422, code: 'VALIDATION_ERROR' });
  });
});
