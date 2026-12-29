import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { QrTicket } from '../src/features/operations/QrTicket.jsx';
import { PaymentPage } from '../src/features/operations/payment-page.jsx';

const SAMPLE_PENDING_BOOKING = {
  id: 'booking-1',
  code: 'CB7K9Q2M',
  status: 'pending_payment',
  expiresAt: new Date(Date.now() + 5 * 60 * 1000).toISOString(),
  showtime: {
    id: 'st-1',
    movieTitle: 'Mùa Hè Trên Phố Cổ',
    cinemaName: 'Cinema Quận 1',
    roomName: 'Phòng 1',
    startsAt: '2026-12-20T12:30:00Z',
    format: '2D',
  },
  seats: [{ label: 'F7', type: 'standard', price: 95000 }],
  combos: [{ name: 'Combo 1 người', quantity: 2, unitPrice: 79000 }],
  seatAmount: 95000,
  comboAmount: 158000,
  totalAmount: 253000,
  tickets: [],
};

const SAMPLE_CONFIRMED_BOOKING = {
  ...SAMPLE_PENDING_BOOKING,
  status: 'confirmed',
  tickets: [
    { ticketCode: 'TKT12345678901234567', seatLabel: 'F7', status: 'valid' },
    { ticketCode: 'TKT98765432109876543', seatLabel: 'F8', status: 'checked_in' },
  ],
};

function renderPaymentPage(api, { pollIntervalMs = 20, maxPollAttempts } = {}) {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={['/payment/booking-1']}>
        <Routes>
          <Route
            path="/payment/:bookingId"
            element={
              <PaymentPage
                api={api}
                pollIntervalMs={pollIntervalMs}
                {...(maxPollAttempts !== undefined ? { maxPollAttempts } : {})}
              />
            }
          />
          <Route path="/movies" element={<p>Trang phim</p>} />
          <Route path="/lookup" element={<p>Trang tra cứu</p>} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

describe('QrTicket & PaymentPage (5.5a)', () => {
  it('QrTicket chỉ truyền ticketCode cho bộ sinh QR và hiển thị thông tin vé', async () => {
    const qrGenerator = vi.fn().mockResolvedValue('data:image/png;base64,FAKEQR');

    render(
      <QrTicket
        ticket={{ ticketCode: 'TKT_ONLY_CODE_123456', seatLabel: 'F7', status: 'valid' }}
        qrGenerator={qrGenerator}
      />,
    );

    expect(qrGenerator).toHaveBeenCalledWith('TKT_ONLY_CODE_123456', expect.any(Object));
    expect(screen.getByText('Ghế F7')).toBeInTheDocument();
    expect(screen.getByText('Chưa soát vé')).toBeInTheDocument();

    const img = await screen.findByRole('img', { name: 'Mã QR vé ghế F7' });
    expect(img).toHaveAttribute('src', 'data:image/png;base64,FAKEQR');
    expect(screen.getByRole('link', { name: 'Tải mã QR' })).toBeInTheDocument();
  });

  it('thanh toán giả lập thành công -> polling -> chuyển sang hiển thị vé QR', async () => {
    const user = userEvent.setup();
    const getBookingDetail = vi
      .fn()
      .mockResolvedValueOnce(SAMPLE_PENDING_BOOKING)
      .mockResolvedValueOnce(SAMPLE_PENDING_BOOKING)
      .mockResolvedValue(SAMPLE_CONFIRMED_BOOKING);
    const createBookingPayment = vi.fn().mockResolvedValue({
      paymentId: 'pay-1',
      status: 'pending',
    });
    const simulateBookingPayment = vi.fn().mockResolvedValue({
      paymentId: 'pay-1',
      status: 'pending',
    });

    renderPaymentPage({ getBookingDetail, createBookingPayment, simulateBookingPayment });

    expect(await screen.findByText('CB7K9Q2M')).toBeInTheDocument();
    expect(screen.getByText('Mùa Hè Trên Phố Cổ')).toBeInTheDocument();
    expect(screen.getByText(/253\.000/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Thanh toán giả lập (Thành công)' }));

    await waitFor(() => {
      expect(createBookingPayment).toHaveBeenCalledWith(
        'booking-1',
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
      expect(simulateBookingPayment).toHaveBeenCalledWith(
        'booking-1',
        'pay-1',
        'success',
        expect.objectContaining({ signal: expect.any(AbortSignal) }),
      );
    });

    expect(
      await screen.findByText(/Thanh toán thành công! Vui lòng xuất trình mã QR/),
    ).toBeInTheDocument();
    expect(await screen.findByText('Vé điện tử của bạn (2 vé)')).toBeInTheDocument();
    expect(screen.getByText('TKT12345678901234567')).toBeInTheDocument();
    expect(screen.getByText('Đã soát vé')).toBeInTheDocument();
  });

  it('mô phỏng thanh toán thất bại hiển thị cảnh báo và cho phép thử thanh toán lại', async () => {
    const user = userEvent.setup();
    const getBookingDetail = vi.fn().mockResolvedValue(SAMPLE_PENDING_BOOKING);
    const createBookingPayment = vi
      .fn()
      .mockResolvedValue({ paymentId: 'pay-fail', status: 'pending' });
    const simulateBookingPayment = vi
      .fn()
      .mockResolvedValue({ paymentId: 'pay-fail', status: 'pending' });

    renderPaymentPage({ getBookingDetail, createBookingPayment, simulateBookingPayment });

    await screen.findByText('CB7K9Q2M');
    await user.click(screen.getByRole('button', { name: 'Mô phỏng thanh toán thất bại' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/Thanh toán giả lập thất bại/);
    expect(
      screen.getByRole('button', { name: 'Thanh toán giả lập (Thành công)' }),
    ).not.toBeDisabled();
  });

  it('hiển thị trạng thái hết hạn khi booking.status === expired', async () => {
    const getBookingDetail = vi.fn().mockResolvedValue({
      ...SAMPLE_PENDING_BOOKING,
      status: 'expired',
    });

    renderPaymentPage({
      getBookingDetail,
      createBookingPayment: vi.fn(),
      simulateBookingPayment: vi.fn(),
    });

    expect(await screen.findByText('Đặt chỗ đã hết hạn thanh toán')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Chọn suất chiếu khác' })).toHaveAttribute(
      'href',
      '/movies',
    );
  });

  it('hiển thị thông báo lỗi khi không tìm thấy đặt chỗ (404)', async () => {
    const getBookingDetail = vi.fn().mockRejectedValue(new Error('Không tìm thấy đặt chỗ'));

    renderPaymentPage({
      getBookingDetail,
      createBookingPayment: vi.fn(),
      simulateBookingPayment: vi.fn(),
    });

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Không tìm thấy đặt chỗ' }),
    ).toBeInTheDocument();
  });

  it('ref chống bấm đúp: click liên tiếp chỉ gọi createBookingPayment 1 lần', async () => {
    const user = userEvent.setup();
    let resolveCreate;
    const createBookingPayment = vi.fn(
      () =>
        new Promise((resolve) => {
          resolveCreate = resolve;
        }),
    );
    const simulateBookingPayment = vi
      .fn()
      .mockResolvedValue({ paymentId: 'pay-1', status: 'pending' });
    const getBookingDetail = vi.fn().mockResolvedValue(SAMPLE_PENDING_BOOKING);

    renderPaymentPage({ getBookingDetail, createBookingPayment, simulateBookingPayment });
    await screen.findByText('CB7K9Q2M');

    const btn = screen.getByRole('button', { name: 'Thanh toán giả lập (Thành công)' });
    await user.click(btn);
    await user.click(btn);

    expect(createBookingPayment).toHaveBeenCalledTimes(1);
    resolveCreate({ paymentId: 'pay-1', status: 'pending' });
    await waitFor(() => expect(simulateBookingPayment).toHaveBeenCalledTimes(1));
  });

  it('sau simulate failed, create trả lại đúng paymentId cũ thì không simulate lại và hiện cảnh báo', async () => {
    const user = userEvent.setup();
    const getBookingDetail = vi.fn().mockResolvedValue(SAMPLE_PENDING_BOOKING);
    const createBookingPayment = vi.fn().mockResolvedValue({
      paymentId: 'pay-stale',
      status: 'pending',
    });
    const simulateBookingPayment = vi.fn().mockResolvedValue({
      paymentId: 'pay-stale',
      status: 'pending',
    });

    renderPaymentPage({ getBookingDetail, createBookingPayment, simulateBookingPayment });
    await screen.findByText('CB7K9Q2M');

    await user.click(screen.getByRole('button', { name: 'Mô phỏng thanh toán thất bại' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/Thanh toán giả lập thất bại/);
    expect(simulateBookingPayment).toHaveBeenCalledTimes(1);

    // Bấm thanh toán lại: backend vẫn trả paymentId cũ -> KHÔNG được gọi simulate lần 2.
    await user.click(screen.getByRole('button', { name: 'Thanh toán giả lập (Thành công)' }));
    expect(await screen.findByRole('status')).toHaveTextContent(/đang cập nhật/i);
    expect(simulateBookingPayment).toHaveBeenCalledTimes(1);
  });

  it('giới hạn số lần poll và hiển thị nút "Kiểm tra lại"', async () => {
    const user = userEvent.setup();
    const getBookingDetail = vi.fn().mockResolvedValue(SAMPLE_PENDING_BOOKING);
    const createBookingPayment = vi
      .fn()
      .mockResolvedValue({ paymentId: 'pay-poll', status: 'pending' });
    const simulateBookingPayment = vi
      .fn()
      .mockResolvedValue({ paymentId: 'pay-poll', status: 'pending' });

    renderPaymentPage(
      { getBookingDetail, createBookingPayment, simulateBookingPayment },
      { pollIntervalMs: 10, maxPollAttempts: 2 },
    );

    await screen.findByText('CB7K9Q2M');
    await user.click(screen.getByRole('button', { name: 'Thanh toán giả lập (Thành công)' }));

    expect(await screen.findByText(/Đang xác nhận giao dịch/i)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Kiểm tra lại' })).toBeInTheDocument();
  });

  it('phân nhánh lỗi 409 HOLD_EXPIRED, 409 INVALID_STATE, 429 và ẩn chi tiết >=500', async () => {
    const user = userEvent.setup();
    const getBookingDetail = vi.fn().mockResolvedValue(SAMPLE_PENDING_BOOKING);
    const createBookingPayment = vi.fn();
    const simulateBookingPayment = vi.fn();

    renderPaymentPage({ getBookingDetail, createBookingPayment, simulateBookingPayment });
    await screen.findByText('CB7K9Q2M');

    createBookingPayment.mockRejectedValueOnce(
      Object.assign(new Error('Raw 502 secret upstream stack'), {
        status: 502,
        code: 'BAD_GATEWAY',
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Thanh toán giả lập (Thành công)' }));
    const alert502 = await screen.findByRole('alert');
    expect(alert502).not.toHaveTextContent('Raw 502 secret upstream stack');

    createBookingPayment.mockRejectedValueOnce(
      Object.assign(new Error('Too fast'), { status: 429, code: 'RATE_LIMITED' }),
    );
    await user.click(screen.getByRole('button', { name: 'Thanh toán giả lập (Thành công)' }));
    expect(await screen.findByRole('alert')).toHaveTextContent(/quá nhanh/i);

    createBookingPayment.mockRejectedValueOnce(
      Object.assign(new Error('Giao dịch thanh toán đang được khởi tạo.'), {
        status: 409,
        code: 'INVALID_STATE',
      }),
    );
    await user.click(screen.getByRole('button', { name: 'Thanh toán giả lập (Thành công)' }));
    expect(await screen.findByRole('status')).toHaveTextContent(/đang được khởi tạo/i);

    createBookingPayment.mockRejectedValueOnce(
      Object.assign(new Error('Expired'), { status: 409, code: 'HOLD_EXPIRED' }),
    );
    await user.click(screen.getByRole('button', { name: 'Thanh toán giả lập (Thành công)' }));
    expect(await screen.findByText('Đặt chỗ đã hết hạn thanh toán')).toBeInTheDocument();
  });

  it('refetch lỗi khi đã có dữ liệu booking thì giữ trang và chỉ hiện cảnh báo', async () => {
    const user = userEvent.setup();
    const getBookingDetail = vi
      .fn()
      .mockResolvedValueOnce(SAMPLE_PENDING_BOOKING)
      .mockRejectedValue(Object.assign(new Error('Server down'), { status: 500 }));
    const createBookingPayment = vi
      .fn()
      .mockResolvedValue({ paymentId: 'pay-refetch', status: 'pending' });
    const simulateBookingPayment = vi
      .fn()
      .mockResolvedValue({ paymentId: 'pay-refetch', status: 'pending' });

    renderPaymentPage(
      { getBookingDetail, createBookingPayment, simulateBookingPayment },
      { pollIntervalMs: 15, maxPollAttempts: 3 },
    );

    await screen.findByText('CB7K9Q2M');
    await user.click(screen.getByRole('button', { name: 'Thanh toán giả lập (Thành công)' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(/không thể cập nhật|thử lại/i);
    // Tuyệt đối không xóa mất trang đặt chỗ đã tải.
    expect(screen.getByText('CB7K9Q2M')).toBeInTheDocument();
    expect(screen.getByText('Mùa Hè Trên Phố Cổ')).toBeInTheDocument();
    expect(
      screen.queryByRole('heading', { name: 'Không tìm thấy đặt chỗ' }),
    ).not.toBeInTheDocument();
  });

  it('chưa kết luận hết hạn khi đã gửi success mà booking chuyển expired (hiện lưu ý hoàn tiền)', async () => {
    const user = userEvent.setup();
    const getBookingDetail = vi
      .fn()
      .mockResolvedValueOnce(SAMPLE_PENDING_BOOKING)
      .mockResolvedValue({ ...SAMPLE_PENDING_BOOKING, status: 'expired' });
    const createBookingPayment = vi
      .fn()
      .mockResolvedValue({ paymentId: 'pay-exp', status: 'pending' });
    const simulateBookingPayment = vi
      .fn()
      .mockResolvedValue({ paymentId: 'pay-exp', status: 'pending' });

    renderPaymentPage(
      { getBookingDetail, createBookingPayment, simulateBookingPayment },
      { pollIntervalMs: 15 },
    );

    await screen.findByText('CB7K9Q2M');
    await user.click(screen.getByRole('button', { name: 'Thanh toán giả lập (Thành công)' }));

    expect(await screen.findByText(/hoàn tiền tự động/i)).toBeInTheDocument();
  });

  it('hủy request tạo giao dịch khi rời trang (AbortController)', async () => {
    const user = userEvent.setup();
    let capturedSignal;
    const createBookingPayment = vi.fn((_id, options) => {
      capturedSignal = options?.signal;
      return new Promise(() => {});
    });
    const getBookingDetail = vi.fn().mockResolvedValue(SAMPLE_PENDING_BOOKING);

    const { unmount } = renderPaymentPage({
      getBookingDetail,
      createBookingPayment,
      simulateBookingPayment: vi.fn(),
    });

    await screen.findByText('CB7K9Q2M');
    await user.click(screen.getByRole('button', { name: 'Thanh toán giả lập (Thành công)' }));

    await waitFor(() => expect(createBookingPayment).toHaveBeenCalledTimes(1));
    expect(capturedSignal).toBeDefined();
    expect(capturedSignal.aborted).toBe(false);

    unmount();
    expect(capturedSignal.aborted).toBe(true);
  });

  it('GET lỗi liên tục lúc chờ xác nhận vẫn dừng ở giới hạn poll và hiện "Kiểm tra lại"', async () => {
    const user = userEvent.setup();
    const getBookingDetail = vi
      .fn()
      .mockResolvedValueOnce(SAMPLE_PENDING_BOOKING)
      .mockRejectedValue(Object.assign(new Error('Network down'), { status: 500 }));
    const createBookingPayment = vi
      .fn()
      .mockResolvedValue({ paymentId: 'pay-err-poll', status: 'pending' });
    const simulateBookingPayment = vi
      .fn()
      .mockResolvedValue({ paymentId: 'pay-err-poll', status: 'pending' });

    renderPaymentPage(
      { getBookingDetail, createBookingPayment, simulateBookingPayment },
      { pollIntervalMs: 10, maxPollAttempts: 3 },
    );

    await screen.findByText('CB7K9Q2M');
    await user.click(screen.getByRole('button', { name: 'Thanh toán giả lập (Thành công)' }));

    expect(
      await screen.findByText(/Đang xác nhận giao dịch, vui lòng kiểm tra lại sau ít phút/i),
    ).toBeInTheDocument();
    expect(screen.getAllByRole('button', { name: 'Kiểm tra lại' }).length).toBeGreaterThanOrEqual(
      1,
    );

    const callsAfterTimeout = getBookingDetail.mock.calls.length;
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(getBookingDetail.mock.calls.length).toBe(callsAfterTimeout);
  });
});
