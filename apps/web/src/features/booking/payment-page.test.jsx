import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { PaymentPage } from './payment-page.jsx';

const BOOKING_ID = '60000000-0000-4000-8000-000000000001';
const SHOWTIME_ID = '30000000-0000-4000-8000-000000000001';
const PAYMENT_ID_1 = '70000000-0000-4000-8000-000000000001';
const PAYMENT_ID_2 = '70000000-0000-4000-8000-000000000002';
const NOW_MS = Date.parse('2026-12-26T10:00:00.000Z');

function makeBooking(overrides = {}) {
  return {
    id: BOOKING_ID,
    code: 'ABCD2345',
    status: 'pending_payment',
    expiresAt: new Date(NOW_MS + 10 * 60 * 1000).toISOString(),
    showtime: {
      id: SHOWTIME_ID,
      movieTitle: 'Lật Mặt 8',
      cinemaName: 'Rạp Quận 1',
      roomName: 'Phòng 3',
      startsAt: '2026-12-26T13:30:00.000Z',
      format: '2D',
    },
    seats: [
      { label: 'A1', type: 'standard', price: 80000 },
      { label: 'A2', type: 'standard', price: 80000 },
    ],
    combos: [{ name: 'Combo 1 người', quantity: 1, unitPrice: 79000 }],
    seatAmount: 160000,
    comboAmount: 79000,
    totalAmount: 239000,
    tickets: [],
    ...overrides,
  };
}

function renderPayment({
  getBooking = vi.fn().mockResolvedValue(makeBooking()),
  createPayment = vi.fn().mockResolvedValue({ paymentId: PAYMENT_ID_1, status: 'pending' }),
  simulatePayment = vi.fn().mockResolvedValue({ paymentId: PAYMENT_ID_1, status: 'pending' }),
  pollIntervalMs = 1500,
  maxPollAttempts = 3,
  now = () => NOW_MS,
  initialPath = `/payment/${BOOKING_ID}`,
} = {}) {
  const router = createMemoryRouter(
    [
      {
        path: '/payment/:bookingId',
        element: (
          <PaymentPage
            getBooking={getBooking}
            createPayment={createPayment}
            simulatePayment={simulatePayment}
            pollIntervalMs={pollIntervalMs}
            maxPollAttempts={maxPollAttempts}
            now={now}
          />
        ),
      },
      { path: '/lookup', element: <h1>Trang tra cứu</h1> },
      { path: '/showtimes/:showtimeId/seats', element: <h1>Trang chọn ghế</h1> },
    ],
    { initialEntries: [initialPath] },
  );

  const utils = render(<RouterProvider router={router} />);
  return { ...utils, router, getBooking, createPayment, simulatePayment };
}

afterEach(() => {
  vi.useRealTimers();
});

describe('PaymentPage (5.5c)', () => {
  it('mở trang chỉ gọi GET booking, không tự tạo payment; tạo khi bấm nút', async () => {
    const user = userEvent.setup();
    const { getBooking, createPayment } = renderPayment();

    expect(await screen.findByText('ABCD2345')).toBeInTheDocument();
    expect(getBooking).toHaveBeenCalledTimes(1);
    expect(createPayment).not.toHaveBeenCalled();

    await user.click(screen.getByRole('button', { name: 'Thanh toán ngay' }));
    expect(await screen.findByText(PAYMENT_ID_1)).toBeInTheDocument();
    expect(createPayment).toHaveBeenCalledTimes(1);
  });

  it('chặn bấm đúp khi đang tạo payment và vô hiệu hóa nút', async () => {
    const user = userEvent.setup();
    let resolveCreate;
    const createPayment = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );

    renderPayment({ createPayment });
    const btn = await screen.findByRole('button', { name: 'Thanh toán ngay' });

    await user.click(btn);
    expect(btn).toBeDisabled();
    expect(btn).toHaveTextContent('Đang khởi tạo giao dịch thanh toán…');

    await user.click(btn);
    expect(createPayment).toHaveBeenCalledTimes(1);

    await act(async () => {
      resolveCreate({ paymentId: PAYMENT_ID_1, status: 'pending' });
    });
    expect(await screen.findByText(PAYMENT_ID_1)).toBeInTheDocument();
  });

  it('409 "đang được khởi tạo" hiện cảnh báo nhẹ và cho phép thử lại', async () => {
    const user = userEvent.setup();
    const createPayment = vi
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new Error('Giao dịch thanh toán đang được khởi tạo. Vui lòng thử lại sau.'), {
          status: 409,
          code: 'INVALID_STATE',
        }),
      )
      .mockResolvedValueOnce({ paymentId: PAYMENT_ID_1, status: 'pending' });

    renderPayment({ createPayment });
    await user.click(await screen.findByRole('button', { name: 'Thanh toán ngay' }));

    expect(await screen.findByRole('status')).toHaveTextContent('đang được khởi tạo');
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText(PAYMENT_ID_1)).toBeInTheDocument();
    expect(createPayment).toHaveBeenCalledTimes(2);
  });

  it('502 hiện lỗi thân thiện không lộ chi tiết nội bộ và cho phép thử lại', async () => {
    const user = userEvent.setup();
    const createPayment = vi
      .fn()
      .mockRejectedValueOnce(
        Object.assign(new Error('ECONNREFUSED http://internal-payment:3002 secret'), {
          status: 502,
          code: 'INTERNAL_ERROR',
        }),
      )
      .mockResolvedValueOnce({ paymentId: PAYMENT_ID_1, status: 'pending' });

    renderPayment({ createPayment });
    await user.click(await screen.findByRole('button', { name: 'Thanh toán ngay' }));

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Không thể khởi tạo thanh toán');
    expect(alert).not.toHaveTextContent('internal-payment');
    expect(alert).not.toHaveTextContent('secret');

    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText(PAYMENT_ID_1)).toBeInTheDocument();
  });

  it('xử lý hết hạn (409 HOLD_EXPIRED) và status cancelled', async () => {
    const user = userEvent.setup();
    renderPayment({
      createPayment: vi
        .fn()
        .mockRejectedValueOnce(
          Object.assign(new Error('Hết hạn'), { status: 409, code: 'HOLD_EXPIRED' }),
        ),
    });

    await user.click(await screen.findByRole('button', { name: 'Thanh toán ngay' }));
    expect(await screen.findByText('Đặt chỗ đã hết hạn thanh toán')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Thanh toán ngay' })).not.toBeInTheDocument();

    const cancelledView = renderPayment({
      getBooking: vi.fn().mockResolvedValue(makeBooking({ status: 'cancelled' })),
    });
    expect(await cancelledView.findByText('Đặt chỗ đã bị hủy')).toBeInTheDocument();
    expect(
      cancelledView.queryByRole('button', { name: 'Thanh toán ngay' }),
    ).not.toBeInTheDocument();
  });

  it('sau simulate failed: nếu createPayment trả lại paymentId cũ thì chặn simulate, hiện "đang cập nhật"', async () => {
    const user = userEvent.setup();
    const createPayment = vi
      .fn()
      .mockResolvedValueOnce({ paymentId: PAYMENT_ID_1, status: 'pending' })
      .mockResolvedValueOnce({ paymentId: PAYMENT_ID_1, status: 'pending' })
      .mockResolvedValueOnce({ paymentId: PAYMENT_ID_2, status: 'pending' });

    const { simulatePayment } = renderPayment({ createPayment });

    await user.click(await screen.findByRole('button', { name: 'Thanh toán ngay' }));
    await user.click(await screen.findByRole('button', { name: 'Thanh toán thất bại' }));
    expect(simulatePayment).toHaveBeenCalledWith(
      expect.objectContaining({ paymentId: PAYMENT_ID_1, outcome: 'failed' }),
    );

    // Lần thử lại trả về đúng paymentId cũ -> coi như webhook chưa xử lý.
    await user.click(await screen.findByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByRole('status')).toHaveTextContent('đang cập nhật');
    expect(screen.queryByRole('button', { name: 'Thanh toán thành công' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Thanh toán thất bại' })).not.toBeInTheDocument();

    // Lần thử lại tiếp theo trả paymentId mới -> cho simulate bình thường.
    await user.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText(PAYMENT_ID_2)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Thanh toán thành công' })).toBeInTheDocument();
  });

  it('đã bấm success mà booking chuyển sang expired/cancelled thì báo sẽ hoàn tiền, không báo thành công', async () => {
    vi.useFakeTimers();
    const getBooking = vi
      .fn()
      .mockResolvedValueOnce(makeBooking())
      .mockResolvedValueOnce(makeBooking({ status: 'cancelled' }));

    renderPayment({ getBooking, pollIntervalMs: 500, maxPollAttempts: 3 });

    await act(async () => {
      await Promise.resolve();
    });
    expect(screen.getByText('ABCD2345')).toBeInTheDocument();

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Thanh toán ngay' }));
      await Promise.resolve();
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Thanh toán thành công' }));
      await Promise.resolve();
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(600);
    });

    expect(screen.getByText('Đặt chỗ đã bị hủy')).toBeInTheDocument();
    expect(screen.getByText(/sẽ được hoàn tiền tự động/i)).toBeInTheDocument();
    expect(screen.queryByText('Đặt vé thành công')).not.toBeInTheDocument();
  });

  it('poll quá lâu thì dừng tự gọi API và hiện nút "Kiểm tra lại"', async () => {
    vi.useFakeTimers();
    const getBooking = vi.fn().mockResolvedValue(makeBooking());

    renderPayment({ getBooking, pollIntervalMs: 500, maxPollAttempts: 2 });

    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Thanh toán ngay' }));
      await Promise.resolve();
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Thanh toán thành công' }));
      await Promise.resolve();
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(2000);
    });

    expect(
      screen.getByText('Đang xác nhận giao dịch, vui lòng kiểm tra lại sau ít phút.'),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kiểm tra lại' })).toBeInTheDocument();
    // 1 lần đầu + 2 lần poll = 3 lần.
    expect(getBooking).toHaveBeenCalledTimes(3);

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(getBooking).toHaveBeenCalledTimes(3);
  });

  it('dừng poll và hủy request (AbortSignal) khi rời trang', async () => {
    vi.useFakeTimers();
    let inFlightSignal = null;
    const getBooking = vi
      .fn()
      .mockResolvedValueOnce(makeBooking())
      .mockImplementationOnce(async (_id, { signal }) => {
        inFlightSignal = signal;
        return new Promise(() => {});
      });

    const { unmount } = renderPayment({ getBooking, pollIntervalMs: 500, maxPollAttempts: 5 });

    await act(async () => {
      await Promise.resolve();
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Thanh toán ngay' }));
      await Promise.resolve();
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Thanh toán thành công' }));
      await Promise.resolve();
    });

    // Kích hoạt poll để có request GET booking đang treo (in-flight).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(550);
    });
    expect(inFlightSignal).not.toBeNull();
    expect(inFlightSignal.aborted).toBe(false);

    const callsBeforeUnmount = getBooking.mock.calls.length;
    unmount();

    expect(inFlightSignal.aborted).toBe(true);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });
    expect(getBooking).toHaveBeenCalledTimes(callsBeforeUnmount);
  });

  it('hiển thị đầy đủ thông tin vé khi booking confirmed', async () => {
    renderPayment({
      getBooking: vi.fn().mockResolvedValue(
        makeBooking({
          status: 'confirmed',
          tickets: [
            { ticketCode: 'TICKETCODE0000000001', seatLabel: 'A1', status: 'valid' },
            { ticketCode: 'TICKETCODE0000000002', seatLabel: 'A2', status: 'valid' },
          ],
        }),
      ),
    });

    expect(await screen.findByText('Đặt vé thành công')).toBeInTheDocument();
    expect(screen.getByText('Lật Mặt 8')).toBeInTheDocument();
    expect(screen.getByText('Rạp Quận 1')).toBeInTheDocument();
    expect(screen.getByText('Phòng 3')).toBeInTheDocument();
    expect(screen.getByText('26/12/2026 20:30')).toBeInTheDocument();
    expect(screen.getByText('TICKETCODE0000000001')).toBeInTheDocument();
    expect(screen.getByText('TICKETCODE0000000002')).toBeInTheDocument();
  });

  it('hiển thị lỗi và link tra cứu khi nhận 404', async () => {
    renderPayment({
      getBooking: vi
        .fn()
        .mockRejectedValueOnce(Object.assign(new Error('Không tìm thấy'), { status: 404 })),
    });

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Không tìm thấy đặt chỗ hoặc phiên khách đã kết thúc.',
      );
    });
    expect(screen.getByRole('link', { name: 'Tra cứu vé' })).toHaveAttribute('href', '/lookup');
  });
});
