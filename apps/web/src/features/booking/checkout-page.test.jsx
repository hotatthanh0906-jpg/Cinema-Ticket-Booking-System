import { act, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, Outlet, RouterProvider, useNavigate } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { BookingProvider, useBooking } from './booking-provider.jsx';
import { CheckoutPage } from './checkout-page.jsx';

const SHOWTIME_ID = '30000000-0000-4000-8000-000000000001';
const SEAT_1 = {
  id: '40000000-0000-4000-8000-000000000001',
  row: 'A',
  number: 1,
  type: 'standard',
  price: 80000,
};
const SEAT_2 = {
  id: '40000000-0000-4000-8000-000000000002',
  row: 'A',
  number: 2,
  type: 'standard',
  price: 80000,
};
const HOLD_ID = '50000000-0000-4000-8000-000000000001';
const BOOKING_ID = '60000000-0000-4000-8000-000000000001';

const COMBOS = [
  { id: '10000000-0000-4000-8000-000000000001', name: 'Combo 1 người', price: 79000 },
  { id: '10000000-0000-4000-8000-000000000002', name: 'Nước ngọt', price: 35000 },
];

function HoldSeeder({ shouldHold, children }) {
  const { setShowtime, selectSeats, requestHold } = useBooking();

  return (
    <>
      {shouldHold ? (
        <button
          type="button"
          onClick={async () => {
            setShowtime(SHOWTIME_ID);
            selectSeats([SEAT_1.id, SEAT_2.id]);
            await requestHold();
          }}
        >
          Seed hold
        </button>
      ) : null}
      {children}
    </>
  );
}

function SeatsPageStub({ selectedSeats }) {
  const navigate = useNavigate();
  return (
    <div>
      <h1>Trang chọn ghế</h1>
      <button type="button" onClick={() => navigate('/checkout', { state: { selectedSeats } })}>
        Quay lại checkout
      </button>
    </div>
  );
}

async function renderCheckout({
  initialPath = '/checkout',
  selectedSeats = [SEAT_1, SEAT_2],
  withActiveHold = true,
  fetchCombos = vi.fn().mockResolvedValue(COMBOS),
  createBooking = vi.fn().mockResolvedValue({ id: BOOKING_ID }),
} = {}) {
  const nowMs = Date.parse('2026-12-26T10:00:00.000Z');
  const bookingApiStub = {
    createHold: vi.fn().mockResolvedValue({
      holdId: HOLD_ID,
      seatIds: [SEAT_1.id, SEAT_2.id],
      expiresAt: new Date(nowMs + 10 * 60 * 1000).toISOString(),
    }),
    releaseHold: vi.fn().mockResolvedValue(undefined),
  };

  const guestTokenStore = {
    get: () => 'guest-token-test',
    set: vi.fn(),
  };

  const router = createMemoryRouter(
    [
      {
        path: '/',
        element: (
          <BookingProvider
            bookingApi={bookingApiStub}
            guestTokenStore={guestTokenStore}
            now={() => nowMs}
          >
            <HoldSeeder shouldHold={withActiveHold}>
              <Outlet />
            </HoldSeeder>
          </BookingProvider>
        ),
        children: [
          {
            path: '/checkout',
            element: <CheckoutPage fetchCombos={fetchCombos} createBooking={createBooking} />,
          },
          {
            path: '/payment/:bookingId',
            element: <h1>Trang thanh toán</h1>,
          },
          {
            path: '/showtimes/:showtimeId/seats',
            element: <SeatsPageStub selectedSeats={selectedSeats} />,
          },
        ],
      },
    ],
    {
      initialEntries: [
        {
          pathname: initialPath.split('?')[0],
          search: initialPath.includes('?') ? `?${initialPath.split('?')[1]}` : '',
          state: { selectedSeats },
        },
      ],
    },
  );

  render(<RouterProvider router={router} />);

  if (withActiveHold) {
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Seed hold' }));
    await screen.findByRole('timer');
  }

  return { router, fetchCombos, createBooking };
}

async function fillValidContact(user) {
  await user.type(screen.getByLabelText('Họ và tên'), 'Nguyễn Văn An');
  await user.type(screen.getByLabelText('Email nhận vé'), 'an@example.com');
  await user.type(screen.getByLabelText('Số điện thoại'), '0901234567');
}

describe('CheckoutPage (5.5b)', () => {
  it('hiển thị cảnh báo và nút quay lại chọn ghế khi chưa giữ ghế', async () => {
    await renderCheckout({ withActiveHold: false });
    expect(screen.getByRole('alert')).toHaveTextContent('Bạn chưa giữ ghế nào');
    expect(screen.getByRole('button', { name: 'Quay lại chọn ghế' })).toBeInTheDocument();
  });

  it('giữ đồng hồ đếm ngược, chọn combo và tạm tính đúng bằng calculateTotals', async () => {
    const user = userEvent.setup();
    await renderCheckout();

    expect(screen.getByRole('timer')).toHaveTextContent('10:00');
    await screen.findByText('Combo 1 người');

    // Ghế: 2 * 80.000 = 160.000 (hiển thị ở cả Tiền ghế và Tạm tính khi chưa chọn combo)
    expect(screen.getAllByText(/160\.000/)).toHaveLength(2);

    // Tăng Combo 1 người lên 2: 2 * 79.000 = 158.000 => tổng 318.000
    await user.click(screen.getByRole('button', { name: 'Tăng Combo 1 người' }));
    await user.click(screen.getByRole('button', { name: 'Tăng Combo 1 người' }));
    expect(screen.getByLabelText('Số lượng Combo 1 người')).toHaveTextContent('2');
    expect(screen.getByText(/158\.000/)).toBeInTheDocument();
    expect(screen.getByText(/318\.000/)).toBeInTheDocument();
  });

  it('kiểm chứng form liên hệ bằng schema shared trước khi gọi createBooking', async () => {
    const user = userEvent.setup();
    const { createBooking } = await renderCheckout();

    await user.click(screen.getByRole('button', { name: 'Đặt chỗ và thanh toán' }));
    expect(await screen.findByText('Họ tên không được để trống')).toBeInTheDocument();
    expect(screen.getByText('Email không đúng định dạng')).toBeInTheDocument();
    expect(screen.getByText('Vui lòng nhập số điện thoại')).toBeInTheDocument();
    expect(createBooking).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText('Họ và tên'), 'An');
    await user.type(screen.getByLabelText('Email nhận vé'), 'sai-email');
    await user.type(screen.getByLabelText('Số điện thoại'), '12345');
    await user.click(screen.getByRole('button', { name: 'Đặt chỗ và thanh toán' }));

    expect(await screen.findByText('Email không đúng định dạng')).toBeInTheDocument();
    expect(screen.getByText('Số điện thoại phải có dạng 0… hoặc +84…')).toBeInTheDocument();
    expect(createBooking).not.toHaveBeenCalled();
  });

  it('gọi POST /bookings, chặn bấm đúp và chuyển sang /payment/:bookingId', async () => {
    const user = userEvent.setup();
    let resolveBooking;
    const createBooking = vi.fn().mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveBooking = resolve;
        }),
    );

    const { router } = await renderCheckout({ createBooking });
    await screen.findByText('Combo 1 người');
    await user.click(screen.getByRole('button', { name: 'Tăng Combo 1 người' }));
    await fillValidContact(user);

    const submitBtn = screen.getByRole('button', { name: 'Đặt chỗ và thanh toán' });
    await user.click(submitBtn);
    await user.click(submitBtn);

    expect(createBooking).toHaveBeenCalledTimes(1);
    expect(createBooking).toHaveBeenCalledWith({
      holdId: HOLD_ID,
      contact: {
        fullName: 'Nguyễn Văn An',
        email: 'an@example.com',
        phone: '+84901234567',
      },
      combos: [{ comboId: COMBOS[0].id, quantity: 1 }],
    });

    await act(async () => {
      resolveBooking({ id: BOOKING_ID });
    });

    expect(await screen.findByRole('heading', { name: 'Trang thanh toán' })).toBeInTheDocument();
    expect(router.state.location.pathname).toBe(`/payment/${BOOKING_ID}`);
  });

  it('xử lý lỗi 409 hết hạn, 422 VALIDATION_ERROR và 429 RATE_LIMITED', async () => {
    const user = userEvent.setup();
    const createBooking = vi.fn();
    await renderCheckout({ createBooking });
    await fillValidContact(user);

    createBooking.mockRejectedValueOnce({ status: 409, code: 'HOLD_EXPIRED', message: 'Expired' });
    await user.click(screen.getByRole('button', { name: 'Đặt chỗ và thanh toán' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Lần giữ ghế đã hết hạn');

    createBooking.mockRejectedValueOnce({
      status: 422,
      code: 'VALIDATION_ERROR',
      message: 'Dữ liệu sai',
      details: [{ field: 'contact.phone', message: 'Số điện thoại không hợp lệ' }],
    });
    await user.click(screen.getByRole('button', { name: 'Đặt chỗ và thanh toán' }));
    expect(await screen.findByText('Số điện thoại không hợp lệ')).toBeInTheDocument();

    createBooking.mockRejectedValueOnce({ status: 429, code: 'RATE_LIMITED' });
    await user.click(screen.getByRole('button', { name: 'Đặt chỗ và thanh toán' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Bạn thao tác quá nhanh');
  });

  it('chế độ DEV + ?mock=1 dùng combo và tạo booking giả lập', async () => {
    const user = userEvent.setup();
    const realFetchCombos = vi.fn();
    const realCreateBooking = vi.fn();
    const { router } = await renderCheckout({
      initialPath: '/checkout?mock=1',
      fetchCombos: realFetchCombos,
      createBooking: realCreateBooking,
    });

    await waitFor(() => expect(screen.getByText('Combo 2 người')).toBeInTheDocument());
    expect(realFetchCombos).not.toHaveBeenCalled();

    await fillValidContact(user);
    await user.click(screen.getByRole('button', { name: 'Đặt chỗ và thanh toán' }));

    expect(await screen.findByRole('heading', { name: 'Trang thanh toán' })).toBeInTheDocument();
    expect(realCreateBooking).not.toHaveBeenCalled();
    expect(router.state.location.pathname).toMatch(/^\/payment\//);
    expect(router.state.location.search).toBe('?mock=1');
  });

  it('chặn submit và cho phép tải lại khi tải lại combo thất bại lúc đã có combo đã chọn', async () => {
    const user = userEvent.setup();
    const fetchCombos = vi
      .fn()
      .mockResolvedValueOnce(COMBOS)
      .mockRejectedValueOnce(new Error('Lỗi mạng khi tải combo'))
      .mockResolvedValueOnce(COMBOS);
    const createBooking = vi.fn().mockResolvedValue({ id: BOOKING_ID });

    await renderCheckout({ fetchCombos, createBooking });
    await screen.findByText('Combo 1 người');
    await user.click(screen.getByRole('button', { name: 'Tăng Combo 1 người' }));
    expect(screen.getByLabelText('Số lượng Combo 1 người')).toHaveTextContent('1');

    // Quay lại chọn ghế rồi vào lại checkout (state.combos vẫn giữ Combo 1 người = 1)
    await user.click(screen.getByRole('button', { name: 'Quay lại chọn ghế' }));
    await screen.findByRole('heading', { name: 'Trang chọn ghế' });
    await user.click(screen.getByRole('button', { name: 'Quay lại checkout' }));

    await screen.findByText(/Lỗi mạng khi tải combo/);
    await fillValidContact(user);

    const submitBtn = screen.getByRole('button', { name: 'Đặt chỗ và thanh toán' });
    expect(submitBtn).toBeDisabled();
    expect(createBooking).not.toHaveBeenCalled();

    const reloadBtn = screen.getByRole('button', { name: 'Tải lại danh sách combo' });
    await user.click(reloadBtn);

    await screen.findByText('Combo 1 người');
    expect(submitBtn).toBeEnabled();
    await user.click(submitBtn);

    await screen.findByRole('heading', { name: 'Trang thanh toán' });
    expect(createBooking).toHaveBeenCalledTimes(1);
    expect(createBooking).toHaveBeenCalledWith({
      holdId: HOLD_ID,
      contact: {
        fullName: 'Nguyễn Văn An',
        email: 'an@example.com',
        phone: '+84901234567',
      },
      combos: [{ comboId: COMBOS[0].id, quantity: 1 }],
    });
  });

  it('chặn submit khi đang tải lại danh sách combo lúc đã có combo đã chọn', async () => {
    const user = userEvent.setup();
    let resolveSecondFetch;
    const fetchCombos = vi
      .fn()
      .mockResolvedValueOnce(COMBOS)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolveSecondFetch = resolve;
          }),
      );
    const createBooking = vi.fn().mockResolvedValue({ id: BOOKING_ID });

    await renderCheckout({ fetchCombos, createBooking });
    await screen.findByText('Combo 1 người');
    await user.click(screen.getByRole('button', { name: 'Tăng Combo 1 người' }));

    await user.click(screen.getByRole('button', { name: 'Quay lại chọn ghế' }));
    await screen.findByRole('heading', { name: 'Trang chọn ghế' });
    await user.click(screen.getByRole('button', { name: 'Quay lại checkout' }));

    await screen.findByText(/Đang tải danh sách combo/);
    await fillValidContact(user);

    const submitBtn = screen.getByRole('button', { name: 'Đặt chỗ và thanh toán' });
    expect(submitBtn).toBeDisabled();
    expect(createBooking).not.toHaveBeenCalled();

    await act(async () => {
      resolveSecondFetch(COMBOS);
    });

    await screen.findByText('Combo 1 người');
    expect(submitBtn).toBeEnabled();
  });

  it('hiện nút "Bỏ combo không còn bán" khi combo đã chọn không còn trong danh sách tải thành công và cho đặt vé tiếp', async () => {
    const user = userEvent.setup();
    const fetchCombos = vi.fn().mockResolvedValueOnce(COMBOS).mockResolvedValueOnce([COMBOS[1]]);
    const createBooking = vi.fn().mockResolvedValue({ id: BOOKING_ID });

    await renderCheckout({ fetchCombos, createBooking });
    await screen.findByText('Combo 1 người');
    await user.click(screen.getByRole('button', { name: 'Tăng Combo 1 người' }));
    await user.click(screen.getByRole('button', { name: 'Tăng Nước ngọt' }));

    // Quay lại chọn ghế rồi vào lại checkout; Combo 1 người đã ngừng bán, Nước ngọt vẫn còn bán.
    await user.click(screen.getByRole('button', { name: 'Quay lại chọn ghế' }));
    await screen.findByRole('heading', { name: 'Trang chọn ghế' });
    await user.click(screen.getByRole('button', { name: 'Quay lại checkout' }));

    const removeBtn = await screen.findByRole('button', { name: 'Bỏ combo không còn bán' });
    const submitBtn = screen.getByRole('button', { name: 'Đặt chỗ và thanh toán' });
    expect(submitBtn).toBeDisabled();

    await user.click(removeBtn);

    expect(
      screen.queryByRole('button', { name: 'Bỏ combo không còn bán' }),
    ).not.toBeInTheDocument();
    expect(screen.getByLabelText('Số lượng Nước ngọt')).toHaveTextContent('1');
    expect(submitBtn).toBeEnabled();

    await fillValidContact(user);
    await user.click(submitBtn);

    await screen.findByRole('heading', { name: 'Trang thanh toán' });
    expect(createBooking).toHaveBeenCalledTimes(1);
    expect(createBooking).toHaveBeenCalledWith({
      holdId: HOLD_ID,
      contact: {
        fullName: 'Nguyễn Văn An',
        email: 'an@example.com',
        phone: '+84901234567',
      },
      combos: [{ comboId: COMBOS[1].id, quantity: 1 }],
    });
  });

  it('tự tải lại danh sách combo khi createBooking trả 422 với field combos.0.comboId', async () => {
    const user = userEvent.setup();
    const fetchCombos = vi.fn().mockResolvedValueOnce(COMBOS).mockResolvedValueOnce([COMBOS[1]]);
    const createBooking = vi.fn().mockRejectedValueOnce({
      status: 422,
      code: 'VALIDATION_ERROR',
      message: 'Một số combo không tồn tại hoặc đã ngừng bán',
      details: [{ field: 'combos.0.comboId', message: 'Combo không tồn tại hoặc đã ngừng bán' }],
    });

    await renderCheckout({ fetchCombos, createBooking });
    await screen.findByText('Combo 1 người');
    await user.click(screen.getByRole('button', { name: 'Tăng Combo 1 người' }));
    await fillValidContact(user);

    await user.click(screen.getByRole('button', { name: 'Đặt chỗ và thanh toán' }));

    await waitFor(() => expect(fetchCombos).toHaveBeenCalledTimes(2));
    expect(
      await screen.findByRole('button', { name: 'Bỏ combo không còn bán' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Đặt chỗ và thanh toán' })).toBeDisabled();
  });

  it('không hiện nút bỏ combo và không xóa combo đã chọn khi danh sách đang tải hoặc tải lỗi', async () => {
    const user = userEvent.setup();
    let resolvePending;
    const fetchCombos = vi
      .fn()
      .mockResolvedValueOnce(COMBOS)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            resolvePending = resolve;
          }),
      )
      .mockRejectedValueOnce(new Error('Lỗi tải combo'))
      .mockResolvedValueOnce(COMBOS);
    const createBooking = vi.fn().mockResolvedValue({ id: BOOKING_ID });

    await renderCheckout({ fetchCombos, createBooking });
    await screen.findByText('Combo 1 người');
    await user.click(screen.getByRole('button', { name: 'Tăng Combo 1 người' }));

    // Đang tải lại
    await user.click(screen.getByRole('button', { name: 'Quay lại chọn ghế' }));
    await screen.findByRole('heading', { name: 'Trang chọn ghế' });
    await user.click(screen.getByRole('button', { name: 'Quay lại checkout' }));

    await screen.findByText(/Đang tải danh sách combo/);
    expect(
      screen.queryByRole('button', { name: 'Bỏ combo không còn bán' }),
    ).not.toBeInTheDocument();

    // Tải lỗi sau khi resolve rỗng? Resolve thành công không; trigger error bằng reload khi lỗi.
    await act(async () => {
      resolvePending(COMBOS);
    });
    await screen.findByText('Combo 1 người');
    expect(screen.getByLabelText('Số lượng Combo 1 người')).toHaveTextContent('1');

    // Quay lại để kích hoạt lần fetch thứ 3 bị lỗi
    await user.click(screen.getByRole('button', { name: 'Quay lại chọn ghế' }));
    await screen.findByRole('heading', { name: 'Trang chọn ghế' });
    await user.click(screen.getByRole('button', { name: 'Quay lại checkout' }));

    await screen.findByText(/Lỗi tải combo/);
    expect(
      screen.queryByRole('button', { name: 'Bỏ combo không còn bán' }),
    ).not.toBeInTheDocument();

    // Tải lại thành công: combo đã chọn vẫn còn nguyên
    await user.click(screen.getByRole('button', { name: 'Tải lại danh sách combo' }));
    await screen.findByText('Combo 1 người');
    expect(screen.getByLabelText('Số lượng Combo 1 người')).toHaveTextContent('1');
  });
});
