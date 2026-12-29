import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { ReportsDashboardPage } from '@/features/operations/reports-dashboard-page.jsx';
import { ApiError } from '@/lib/api-error';

beforeAll(() => {
  if (typeof globalThis.ResizeObserver === 'undefined') {
    globalThis.ResizeObserver = class ResizeObserver {
      observe() {}
      unobserve() {}
      disconnect() {}
    };
  }
});

function renderDashboard({ api, userOverride = { id: 'u1', role: 'admin', cinemaId: null } }) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <ReportsDashboardPage api={api} userOverride={userOverride} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function createSampleApi() {
  return {
    listCinemas: vi.fn().mockResolvedValue([
      { id: 'c-1', name: 'Lumia Quận 1' },
      { id: 'c-2', name: 'Lumia Thủ Đức' },
    ]),
    listMovies: vi.fn().mockResolvedValue([
      { id: 'm-1', title: 'Biên Giới Sao Hỏa' },
      { id: 'm-2', title: 'Đêm Rạp Chiếu' },
    ]),
    getRevenueReport: vi.fn().mockResolvedValue([
      { period: '2026-12-20', revenue: 1500000, tickets: 15 },
      { period: '2026-12-21', revenue: 2500000, tickets: 25 },
    ]),
    getTicketsReport: vi.fn().mockResolvedValue([
      { movieId: 'm-1', movieTitle: 'Biên Giới Sao Hỏa', tickets: 25 },
      { movieId: 'm-2', movieTitle: 'Đêm Rạp Chiếu', tickets: 15 },
    ]),
    getOccupancyReport: vi.fn().mockResolvedValue([
      {
        movieId: 'm-1',
        movieTitle: 'Biên Giới Sao Hỏa',
        soldSeats: 60,
        totalSeats: 100,
        rate: 0.6,
      },
      {
        movieId: 'm-2',
        movieTitle: 'Đêm Rạp Chiếu',
        soldSeats: 90,
        totalSeats: 100,
        rate: 0.9,
      },
    ]),
  };
}

describe('Dashboard báo cáo (/admin)', () => {
  it('hiển thị KPI doanh thu, tổng vé, tỉ lệ lấp đầy gộp và bộ lọc cụm rạp cho admin', async () => {
    const api = createSampleApi();
    renderDashboard({ api, userOverride: { id: 'a1', role: 'admin', cinemaId: null } });

    expect(await screen.findByText(/4\.000\.000/)).toBeInTheDocument();
    expect(screen.getByText('40 vé')).toBeInTheDocument();
    // 150 / 200 = 75.0%
    expect(screen.getByText('75.0%')).toBeInTheDocument();
    expect(screen.getByLabelText('Cụm rạp')).toBeInTheDocument();
    expect(screen.getAllByText('Biên Giới Sao Hỏa').length).toBeGreaterThanOrEqual(1);
  });

  it('ẩn bộ lọc cụm rạp đối với manager và không gọi listCinemas', async () => {
    const api = createSampleApi();
    renderDashboard({ api, userOverride: { id: 'm1', role: 'manager', cinemaId: 'c-1' } });

    expect(await screen.findByText('40 vé')).toBeInTheDocument();
    expect(screen.queryByLabelText('Cụm rạp')).not.toBeInTheDocument();
    expect(api.listCinemas).not.toHaveBeenCalled();
  });

  it('gửi lại truy vấn khi đổi groupBy, lọc cụm rạp, lọc phim và chuyển chế độ lấp đầy', async () => {
    const api = createSampleApi();
    renderDashboard({ api, userOverride: { id: 'a1', role: 'admin', cinemaId: null } });

    await screen.findByText('40 vé');

    fireEvent.change(screen.getByLabelText('Nhóm doanh thu theo'), {
      target: { value: 'month' },
    });
    fireEvent.change(screen.getByLabelText('Cụm rạp'), {
      target: { value: 'c-1' },
    });
    fireEvent.change(screen.getByLabelText('Phim'), {
      target: { value: 'm-1' },
    });

    await waitFor(() => {
      expect(api.getRevenueReport).toHaveBeenLastCalledWith(
        expect.objectContaining({
          groupBy: 'month',
          cinemaId: 'c-1',
          movieId: 'm-1',
        }),
        expect.any(Object),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Theo cụm rạp' }));
    await waitFor(() => {
      expect(api.getTicketsReport).toHaveBeenLastCalledWith(
        expect.objectContaining({ groupBy: 'cinema', cinemaId: 'c-1' }),
        expect.any(Object),
      );
    });

    fireEvent.click(screen.getByRole('button', { name: 'Theo suất chiếu' }));
    await waitFor(() => {
      expect(api.getOccupancyReport).toHaveBeenLastCalledWith(
        expect.objectContaining({ groupBy: 'showtime', cinemaId: 'c-1', movieId: 'm-1' }),
        expect.any(Object),
      );
    });
  });

  it('cảnh báo khi ngày bắt đầu lớn hơn ngày kết thúc và hiển thị nút thử lại khi API lỗi', async () => {
    const api = createSampleApi();
    api.getRevenueReport = vi
      .fn()
      .mockRejectedValueOnce(new ApiError({ message: 'Lỗi tải báo cáo', status: 500 }))
      .mockResolvedValueOnce([{ period: '2026-12-20', revenue: 500000, tickets: 5 }]);

    renderDashboard({ api });

    expect(await screen.findByText('Lỗi tải báo cáo')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText('5 vé')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Từ ngày'), { target: { value: '2026-12-30' } });
    fireEvent.change(screen.getByLabelText('Đến ngày'), { target: { value: '2026-12-01' } });
    expect(
      await screen.findByText('Ngày bắt đầu không được lớn hơn ngày kết thúc.'),
    ).toBeInTheDocument();
  });
});
