import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes, useNavigate } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-error';
import { BookingProvider } from './booking-provider.jsx';
import { SeatSelectionPage } from './seat-selection-page.jsx';

function makeSeatPayload(showtimeId, seats, serverTime = '2026-12-20T12:30:00Z') {
  return {
    data: {
      showtimeId,
      roomName: `Phòng ${showtimeId}`,
      rows: ['A'],
      seats,
    },
    serverTime,
  };
}

function createDeps() {
  let token = null;
  return {
    bookingApi: {
      createHold: vi.fn(),
      releaseHold: vi.fn(),
    },
    guestTokenStore: {
      get: () => token,
      set: (next) => {
        token = next;
      },
    },
  };
}

function renderSeatPage({
  initialEntry = '/showtimes/s1/seats',
  fetchSeatMap,
  initialShowtimeId = null,
  extraControls = null,
}) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: {
        retry: false,
      },
    },
  });
  const deps = createDeps();

  const view = render(
    <QueryClientProvider client={queryClient}>
      <BookingProvider
        showtimeId={initialShowtimeId}
        bookingApi={deps.bookingApi}
        guestTokenStore={deps.guestTokenStore}
      >
        <MemoryRouter initialEntries={[initialEntry]}>
          {extraControls}
          <Routes>
            <Route
              path="/showtimes/:showtimeId/seats"
              element={<SeatSelectionPage fetchSeatMap={fetchSeatMap} />}
            />
          </Routes>
        </MemoryRouter>
      </BookingProvider>
    </QueryClientProvider>,
  );

  return { ...view, queryClient };
}

describe('SeatSelectionPage', () => {
  it('tải sơ đồ ghế, cho chọn ghế và hiển thị tóm tắt cùng tạm tính', async () => {
    const user = userEvent.setup();
    const fetchSeatMap = vi.fn().mockResolvedValue(
      makeSeatPayload('s1', [
        {
          id: 'a1',
          row: 'A',
          number: 1,
          colSpan: 1,
          type: 'standard',
          status: 'available',
          price: 95000,
        },
        {
          id: 'a2',
          row: 'A',
          number: 2,
          colSpan: 1,
          type: 'vip',
          status: 'available',
          price: 120000,
        },
      ]),
    );

    renderSeatPage({ fetchSeatMap });

    expect(await screen.findByText('Phòng s1')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Ghế A1/i }));
    await user.click(screen.getByRole('button', { name: /Ghế A2/i }));

    expect(screen.getByText('A1, A2')).toBeInTheDocument();
    expect(screen.getByText(/215\.000\s*₫/)).toBeInTheDocument();
  });

  it('đổi suất chiếu sẽ reset lựa chọn cũ và tải sơ đồ suất mới', async () => {
    const user = userEvent.setup();
    const fetchSeatMap = vi.fn().mockImplementation(async ({ showtimeId }) =>
      makeSeatPayload(showtimeId, [
        {
          id: `${showtimeId}-a1`,
          row: 'A',
          number: 1,
          colSpan: 1,
          type: 'standard',
          status: 'available',
          price: 95000,
        },
      ]),
    );

    function Switcher() {
      const navigate = useNavigate();
      return (
        <button type="button" onClick={() => navigate('/showtimes/s2/seats')}>
          Đổi sang s2
        </button>
      );
    }

    renderSeatPage({ fetchSeatMap, extraControls: <Switcher /> });

    expect(await screen.findByText('Phòng s1')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Ghế A1/i }));
    expect(screen.getByText('Ghế đã chọn (1)')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Đổi sang s2' }));

    expect(await screen.findByText('Phòng s2')).toBeInTheDocument();
    expect(screen.getByText('Ghế đã chọn (0)')).toBeInTheDocument();
    expect(screen.getByText('Chưa chọn ghế nào')).toBeInTheDocument();
  });

  it('đang tải sơ đồ ghế thì chưa hiển thị sơ đồ và không xóa lựa chọn hiện có', async () => {
    let resolveSeats;
    const fetchSeatMap = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveSeats = resolve;
        }),
    );

    renderSeatPage({
      initialEntry: '/showtimes/s1/seats',
      initialShowtimeId: 's1',
      fetchSeatMap,
    });

    expect(screen.getByRole('status')).toHaveTextContent('Đang tải sơ đồ ghế…');
    expect(screen.queryByRole('button', { name: /Ghế A1/i })).not.toBeInTheDocument();
    expect(screen.queryByText(/không còn trống/i)).not.toBeInTheDocument();

    resolveSeats(
      makeSeatPayload('s1', [
        {
          id: 'a1',
          row: 'A',
          number: 1,
          colSpan: 1,
          type: 'standard',
          status: 'available',
          price: 95000,
        },
      ]),
    );

    expect(await screen.findByText('Phòng s1')).toBeInTheDocument();
  });

  it('bỏ ghế đã mất và thông báo khi dữ liệu polling cập nhật ghế thành sold', async () => {
    const user = userEvent.setup();
    const fetchSeatMap = vi
      .fn()
      .mockResolvedValueOnce(
        makeSeatPayload('s1', [
          {
            id: 'a1',
            row: 'A',
            number: 1,
            colSpan: 1,
            type: 'standard',
            status: 'available',
            price: 95000,
          },
          {
            id: 'a2',
            row: 'A',
            number: 2,
            colSpan: 1,
            type: 'standard',
            status: 'available',
            price: 95000,
          },
        ]),
      )
      .mockResolvedValueOnce(
        makeSeatPayload(
          's1',
          [
            {
              id: 'a1',
              row: 'A',
              number: 1,
              colSpan: 1,
              type: 'standard',
              status: 'sold',
              price: 95000,
            },
            {
              id: 'a2',
              row: 'A',
              number: 2,
              colSpan: 1,
              type: 'standard',
              status: 'available',
              price: 95000,
            },
          ],
          '2026-12-20T12:30:05Z',
        ),
      );

    const { queryClient } = renderSeatPage({ fetchSeatMap });

    expect(await screen.findByText('Phòng s1')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Ghế A1/i }));
    await user.click(screen.getByRole('button', { name: /Ghế A2/i }));
    expect(screen.getByText('A1, A2')).toBeInTheDocument();

    // Giả lập lần refetch/poll kế tiếp trả ghế A1 đã bị bán.
    await queryClient.invalidateQueries({ queryKey: ['seat-map', 's1'] });

    expect(
      await screen.findByText(/Một số ghế bạn chọn không còn trống và đã được bỏ chọn: A1\./i),
    ).toBeInTheDocument();
    await waitFor(() => {
      const summary = screen.getByRole('complementary', { name: 'Tóm tắt ghế đã chọn' });
      expect(within(summary).getByText('Ghế đã chọn (1)')).toBeInTheDocument();
      expect(within(summary).getByText('A2')).toBeInTheDocument();
    });
  });

  it('hiển thị thông báo lỗi 404 khi không tìm thấy suất chiếu', async () => {
    const fetchSeatMap = vi
      .fn()
      .mockRejectedValue(new ApiError({ status: 404, code: 'NOT_FOUND', message: 'Không thấy' }));

    renderSeatPage({ fetchSeatMap });

    expect(await screen.findByRole('alert')).toHaveTextContent('Không tìm thấy suất chiếu.');
  });

  it('hiển thị thông báo lỗi 409 khi suất chiếu không mở bán', async () => {
    const fetchSeatMap = vi
      .fn()
      .mockRejectedValue(new ApiError({ status: 409, code: 'INVALID_STATE', message: 'Đã đóng' }));

    renderSeatPage({ fetchSeatMap });

    expect(await screen.findByRole('alert')).toHaveTextContent('Suất chiếu hiện không mở bán.');
  });

  it('hiển thị lỗi khác kèm nút Thử lại gọi refetch', async () => {
    const user = userEvent.setup();
    const fetchSeatMap = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiError({ status: 500, code: 'INTERNAL_ERROR', message: 'Lỗi máy chủ' }),
      )
      .mockResolvedValueOnce(
        makeSeatPayload('s1', [
          {
            id: 'a1',
            row: 'A',
            number: 1,
            colSpan: 1,
            type: 'standard',
            status: 'available',
            price: 95000,
          },
        ]),
      );

    renderSeatPage({ fetchSeatMap });

    expect(await screen.findByRole('alert')).toHaveTextContent('Lỗi máy chủ');
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(await screen.findByText('Phòng s1')).toBeInTheDocument();
    expect(fetchSeatMap).toHaveBeenCalledTimes(2);
  });

  it('giữ sơ đồ và lựa chọn khi poll lỗi 500 rồi phục hồi khi bấm Thử lại', async () => {
    const user = userEvent.setup();
    const initialSeats = [
      {
        id: 'a1',
        row: 'A',
        number: 1,
        colSpan: 1,
        type: 'standard',
        status: 'available',
        price: 95000,
      },
    ];
    const fetchSeatMap = vi
      .fn()
      .mockResolvedValueOnce(makeSeatPayload('s1', initialSeats))
      .mockRejectedValueOnce(
        new ApiError({ status: 500, code: 'INTERNAL_ERROR', message: 'Lỗi làm mới tạm thời' }),
      )
      .mockResolvedValueOnce(makeSeatPayload('s1', initialSeats, '2026-12-20T12:30:10Z'));

    const { queryClient } = renderSeatPage({ fetchSeatMap });

    expect(await screen.findByText('Phòng s1')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Ghế A1/i }));
    const summary = screen.getByRole('complementary', { name: 'Tóm tắt ghế đã chọn' });
    expect(within(summary).getByText('Ghế đã chọn (1)')).toBeInTheDocument();

    // Lần poll lỗi 500: vẫn giữ sơ đồ và ghế đang chọn, chỉ hiện cảnh báo nhỏ có nút Thử lại.
    await queryClient.invalidateQueries({ queryKey: ['seat-map', 's1'] });

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Lỗi làm mới tạm thời');
    expect(screen.getByRole('button', { name: /Ghế A1/i })).toBeInTheDocument();
    expect(within(summary).getByText('Ghế đã chọn (1)')).toBeInTheDocument();

    // Bấm Thử lại thành công: cảnh báo biến mất và lựa chọn vẫn nguyên.
    await user.click(within(alert).getByRole('button', { name: 'Thử lại' }));
    await waitFor(() => {
      expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    });
    expect(within(summary).getByText('Ghế đã chọn (1)')).toBeInTheDocument();
    expect(fetchSeatMap).toHaveBeenCalledTimes(3);
  });
});
