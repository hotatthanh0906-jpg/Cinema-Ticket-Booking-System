import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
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
  createHold = vi.fn(),
  releaseHold = vi.fn(),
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
  deps.bookingApi.createHold = createHold;
  deps.bookingApi.releaseHold = releaseHold;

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
            <Route path="/checkout" element={<h1>Trang checkout</h1>} />
          </Routes>
        </MemoryRouter>
      </BookingProvider>
    </QueryClientProvider>,
  );

  return { ...view, queryClient, bookingApi: deps.bookingApi };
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

  it('bấm Giữ ghế và tiếp tục thành công thì gọi createHold và chuyển sang /checkout', async () => {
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
      ]),
    );
    const createHold = vi.fn().mockResolvedValue({
      holdId: 'hold-1',
      seatIds: ['a1'],
      expiresAt: '2026-12-20T12:40:00Z',
    });

    renderSeatPage({ fetchSeatMap, createHold });

    expect(await screen.findByText('Phòng s1')).toBeInTheDocument();
    const button = screen.getByRole('button', { name: 'Giữ ghế và tiếp tục' });
    expect(button).toBeDisabled();

    await user.click(screen.getByRole('button', { name: /Ghế A1/i }));
    expect(button).toBeEnabled();
    await user.click(button);

    expect(await screen.findByRole('heading', { name: 'Trang checkout' })).toBeInTheDocument();
    expect(createHold).toHaveBeenCalledTimes(1);
    expect(createHold).toHaveBeenCalledWith({ showtimeId: 's1', seatIds: ['a1'] });
  });

  it('bấm đúp nút giữ ghế khi request đang gửi chỉ gọi createHold 1 lần', async () => {
    const user = userEvent.setup();
    let resolveHold;
    const createHold = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveHold = resolve;
        }),
    );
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
      ]),
    );

    renderSeatPage({ fetchSeatMap, createHold });

    expect(await screen.findByText('Phòng s1')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Ghế A1/i }));

    const button = screen.getByRole('button', { name: 'Giữ ghế và tiếp tục' });
    await user.dblClick(button);

    expect(createHold).toHaveBeenCalledTimes(1);
    expect(screen.getByRole('button', { name: 'Đang giữ ghế…' })).toBeDisabled();

    resolveHold({
      holdId: 'hold-1',
      seatIds: ['a1'],
      expiresAt: '2026-12-20T12:40:00Z',
    });
    expect(await screen.findByRole('heading', { name: 'Trang checkout' })).toBeInTheDocument();
  });

  it('giữ ghế lỗi 409 thì báo ghế bị mất theo details và gọi refetch', async () => {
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
          type: 'standard',
          status: 'available',
          price: 95000,
        },
      ]),
    );
    const createHold = vi.fn().mockRejectedValue(
      new ApiError({
        status: 409,
        code: 'SEAT_UNAVAILABLE',
        message: 'Một số ghế vừa được người khác chọn',
        details: [{ field: 'seatIds', seatId: 'a1', message: 'Ghế A1 đã được giữ' }],
      }),
    );

    renderSeatPage({ fetchSeatMap, createHold });

    expect(await screen.findByText('Phòng s1')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Ghế A1/i }));
    await user.click(screen.getByRole('button', { name: /Ghế A2/i }));
    await user.click(screen.getByRole('button', { name: 'Giữ ghế và tiếp tục' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ghế bạn chọn không còn trống: A1. Vui lòng chọn lại.',
    );
    await waitFor(() => {
      expect(fetchSeatMap).toHaveBeenCalledTimes(2);
    });
  });

  it('giữ ghế lỗi 429 thì hiển thị thông báo thao tác quá nhanh bằng tiếng Việt', async () => {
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
      ]),
    );
    const createHold = vi
      .fn()
      .mockRejectedValue(new ApiError({ status: 429, code: 'RATE_LIMITED', message: 'Too many' }));

    renderSeatPage({ fetchSeatMap, createHold });

    expect(await screen.findByText('Phòng s1')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Ghế A1/i }));
    await user.click(screen.getByRole('button', { name: 'Giữ ghế và tiếp tục' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Bạn thao tác quá nhanh. Vui lòng đợi một lát rồi thử lại.',
    );
  });

  it('chọn ghế tạo khoảng trống ghế lẻ (không hợp lệ) thì khóa nút Giữ ghế và tiếp tục', async () => {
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
          type: 'standard',
          status: 'available',
          price: 95000,
        },
        {
          id: 'a3',
          row: 'A',
          number: 3,
          colSpan: 1,
          type: 'standard',
          status: 'available',
          price: 95000,
        },
      ]),
    );

    renderSeatPage({ fetchSeatMap });

    expect(await screen.findByText('Phòng s1')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Ghế A1/i }));
    await user.click(screen.getByRole('button', { name: /Ghế A3/i }));

    expect(screen.getByRole('button', { name: 'Giữ ghế và tiếp tục' })).toBeDisabled();
  });

  it('polling trả held trong khi createHold đang chờ thì không đối soát, không gọi releaseHold và vẫn sang /checkout', async () => {
    const user = userEvent.setup();
    let resolvePoll;
    let resolveHold;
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
        ]),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolvePoll = resolve;
          }),
      );
    const createHold = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveHold = resolve;
        }),
    );
    const releaseHold = vi.fn().mockResolvedValue(undefined);

    const { queryClient } = renderSeatPage({ fetchSeatMap, createHold, releaseHold });

    expect(await screen.findByText('Phòng s1')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Ghế A1/i }));

    // Bắt đầu một request polling trước khi gửi lệnh giữ ghế.
    const pollPromise = queryClient.invalidateQueries({ queryKey: ['seat-map', 's1'] });
    await waitFor(() => {
      expect(fetchSeatMap).toHaveBeenCalledTimes(2);
    });

    await user.click(screen.getByRole('button', { name: 'Giữ ghế và tiếp tục' }));
    expect(createHold).toHaveBeenCalledTimes(1);

    // Poll cũ trả A1 đang held trong lúc createHold vẫn đang chờ.
    await act(async () => {
      resolvePoll(
        makeSeatPayload(
          's1',
          [
            {
              id: 'a1',
              row: 'A',
              number: 1,
              colSpan: 1,
              type: 'standard',
              status: 'held',
              price: 95000,
            },
          ],
          '2026-12-20T12:30:05Z',
        ),
      );
      await pollPromise;
    });
    // Đợi React cập nhật sơ đồ ghế mới từ TanStack Query trước khi kiểm tra không đối soát.
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Ghế A1.*đang được giữ/i })).toBeDisabled();
    });

    expect(screen.queryByText(/không còn trống/i)).not.toBeInTheDocument();
    expect(releaseHold).not.toHaveBeenCalled();

    // Hold thành công: vẫn chuyển sang /checkout và không gọi releaseHold.
    await act(async () => {
      resolveHold({
        holdId: 'hold-1',
        seatIds: ['a1'],
        expiresAt: '2026-12-20T12:40:00Z',
      });
    });

    expect(await screen.findByRole('heading', { name: 'Trang checkout' })).toBeInTheDocument();
    expect(releaseHold).not.toHaveBeenCalled();
  });

  it('polling gửi trước khi hold trả về nhưng resolve ngay sau khi createHold thành công thì không đối soát và không gọi releaseHold', async () => {
    const user = userEvent.setup();
    let resolvePoll;
    let resolveHold;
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
        ]),
      )
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolvePoll = resolve;
          }),
      );
    const createHold = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveHold = resolve;
        }),
    );
    const releaseHold = vi.fn().mockResolvedValue(undefined);

    const { queryClient } = renderSeatPage({ fetchSeatMap, createHold, releaseHold });

    expect(await screen.findByText('Phòng s1')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Ghế A1/i }));

    // Bắt đầu poll trước khi createHold trả về.
    const pollPromise = queryClient.invalidateQueries({ queryKey: ['seat-map', 's1'] });
    await waitFor(() => {
      expect(fetchSeatMap).toHaveBeenCalledTimes(2);
    });

    await user.click(screen.getByRole('button', { name: 'Giữ ghế và tiếp tục' }));
    expect(createHold).toHaveBeenCalledTimes(1);

    // Poll cũ trả về ngay sau khi createHold resolve.
    await act(async () => {
      resolveHold({
        holdId: 'hold-1',
        seatIds: ['a1'],
        expiresAt: '2026-12-20T12:40:00Z',
      });
      resolvePoll(
        makeSeatPayload(
          's1',
          [
            {
              id: 'a1',
              row: 'A',
              number: 1,
              colSpan: 1,
              type: 'standard',
              status: 'held',
              price: 95000,
            },
          ],
          '2026-12-20T12:30:05Z',
        ),
      );
      await pollPromise;
    });

    expect(await screen.findByRole('heading', { name: 'Trang checkout' })).toBeInTheDocument();
    expect(releaseHold).not.toHaveBeenCalled();
  });

  it('giữ ghế lỗi 409 thì refetch và vẫn đối soát bỏ chọn ghế đã bán như cũ', async () => {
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
    const createHold = vi.fn().mockRejectedValue(
      new ApiError({
        status: 409,
        code: 'SEAT_UNAVAILABLE',
        message: 'Một số ghế vừa được người khác chọn',
        details: [{ field: 'seatIds', seatId: 'a1', message: 'Ghế A1 đã được bán' }],
      }),
    );

    renderSeatPage({ fetchSeatMap, createHold });

    expect(await screen.findByText('Phòng s1')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Ghế A1/i }));
    await user.click(screen.getByRole('button', { name: /Ghế A2/i }));
    await user.click(screen.getByRole('button', { name: 'Giữ ghế và tiếp tục' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Ghế bạn chọn không còn trống: A1. Vui lòng chọn lại.',
    );
    await waitFor(() => {
      const summary = screen.getByRole('complementary', { name: 'Tóm tắt ghế đã chọn' });
      expect(within(summary).getByText('Ghế đã chọn (1)')).toBeInTheDocument();
      expect(within(summary).getByText('A2')).toBeInTheDocument();
    });
    expect(fetchSeatMap).toHaveBeenCalledTimes(2);
  });
});
