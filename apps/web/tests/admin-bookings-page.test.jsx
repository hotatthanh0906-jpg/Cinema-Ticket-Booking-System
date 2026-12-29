import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter, Route, Routes } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { buildAdminBookingsSearchParams } from '@/features/admin/bookings/admin-bookings-api.js';
import { BookingsPage } from '@/features/admin/bookings/bookings-page.jsx';

const mockUseAuth = vi.fn();
vi.mock('@/features/auth/use-auth', () => ({
  useAuth: () => mockUseAuth(),
}));

const CINEMAS = [
  { id: 'c1111111-1111-4111-8111-111111111111', name: 'Cinema Quận 1' },
  { id: 'c2222222-2222-4222-8222-222222222222', name: 'Cinema Cầu Giấy' },
];

const ROW_CONFIRMED = {
  id: 'b1111111-1111-4111-8111-111111111111',
  code: 'CB7K9Q2M',
  status: 'confirmed',
  totalAmount: 253000,
  refundAmount: 0,
  contactName: 'Nguyễn Văn An',
  contactEmail: 'an@example.com',
  contactPhone: '+84901234567',
  showtimeId: 'st-1',
  cinemaId: CINEMAS[0].id,
  createdAt: '2026-12-26T10:00:00.000Z',
  cancelledAt: null,
};

const ROW_PENDING = {
  ...ROW_CONFIRMED,
  id: 'b2222222-2222-4222-8222-222222222222',
  code: 'PD123456',
  status: 'pending_payment',
  contactName: 'Trần Bình',
  contactEmail: 'binh@example.com',
  totalAmount: 80000,
};

const DETAIL_CONFIRMED = {
  id: ROW_CONFIRMED.id,
  code: ROW_CONFIRMED.code,
  status: 'confirmed',
  expiresAt: '2026-12-26T10:10:00.000Z',
  showtime: {
    id: 'st-1',
    movieTitle: 'Mùa Hè Trên Phố Cổ',
    cinemaName: 'Cinema Quận 1',
    roomName: 'Phòng 1',
    startsAt: '2026-12-27T13:30:00.000Z',
    format: '2D',
  },
  seats: [{ label: 'A1', type: 'standard', price: 95000 }],
  combos: [{ name: 'Combo 1 người', quantity: 2, unitPrice: 79000 }],
  seatAmount: 95000,
  comboAmount: 158000,
  totalAmount: 253000,
  tickets: [{ ticketCode: 'TKT00000000000000001', seatLabel: 'A1', status: 'valid' }],
};

const DETAIL_PENDING = {
  ...DETAIL_CONFIRMED,
  id: ROW_PENDING.id,
  code: ROW_PENDING.code,
  status: 'pending_payment',
  showtime: {
    ...DETAIL_CONFIRMED.showtime,
    movieTitle: 'Biên Giới Sao Hỏa',
  },
  combos: [],
  seatAmount: 80000,
  comboAmount: 0,
  totalAmount: 80000,
  tickets: [],
};

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function renderBookingsPage({
  role = 'admin',
  cinemaId = role === 'manager' ? CINEMAS[0].id : null,
  initialEntry = '/admin/bookings',
  api = {},
} = {}) {
  const defaultApi = {
    listBookings: vi.fn().mockResolvedValue({
      data: [ROW_CONFIRMED, ROW_PENDING],
      meta: { page: 1, pageSize: 20, total: 2, totalPages: 1 },
    }),
    getBooking: vi.fn().mockImplementation((id) => {
      if (id === ROW_CONFIRMED.id) return Promise.resolve(DETAIL_CONFIRMED);
      return Promise.resolve(DETAIL_PENDING);
    }),
    cancelBooking: vi.fn(),
    listCinemas: vi.fn().mockResolvedValue(CINEMAS),
    ...api,
  };

  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  mockUseAuth.mockReturnValue({
    user: { id: 'u-1', role, cinemaId, fullName: 'Quản trị viên' },
    version: 1,
    isAuthenticated: true,
  });

  const utils = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialEntry]}>
        <Routes>
          <Route path="/admin/bookings" element={<BookingsPage api={defaultApi} />} />
        </Routes>
      </MemoryRouter>
    </QueryClientProvider>,
  );

  return { ...utils, api: defaultApi };
}

describe('BookingsPage (6.5b)', () => {
  it('admin thấy bộ lọc Cụm rạp và lọc ngày theo giờ VN (+07:00)', async () => {
    const user = userEvent.setup();
    const { api } = renderBookingsPage({ role: 'admin' });

    await screen.findByText('CB7K9Q2M');
    expect(screen.getByLabelText('Cụm rạp')).toBeInTheDocument();

    await user.type(screen.getByLabelText('Từ ngày (giờ VN)'), '2026-12-20');
    await user.type(screen.getByLabelText('Đến ngày (giờ VN)'), '2026-12-27');

    await waitFor(() => {
      const lastCall = api.listBookings.mock.calls.at(-1);
      expect(lastCall[0].from).toBe('2026-12-20');
      expect(lastCall[0].to).toBe('2026-12-27');
    });
  });

  it('manager ẩn bộ lọc Cụm rạp và không gửi cinemaId lên API', async () => {
    const { api } = renderBookingsPage({
      role: 'manager',
      cinemaId: CINEMAS[0].id,
      initialEntry: `/admin/bookings?cinemaId=${CINEMAS[1].id}`,
    });

    await screen.findByText('CB7K9Q2M');
    expect(screen.queryByLabelText('Cụm rạp')).not.toBeInTheDocument();
    expect(api.listCinemas).not.toHaveBeenCalled();
    expect(api.listBookings).toHaveBeenCalledWith(
      expect.not.objectContaining({ cinemaId: CINEMAS[1].id }),
      expect.objectContaining({ includeCinemaId: false }),
    );
  });

  it('chi tiết gộp contact*/refundAmount từ danh sách và response cũ không ghi đè đơn khác', async () => {
    const user = userEvent.setup();
    const firstDetail = createDeferred();
    const secondDetail = createDeferred();
    const getBooking = vi
      .fn()
      .mockImplementationOnce(() => firstDetail.promise)
      .mockImplementationOnce(() => secondDetail.promise);

    renderBookingsPage({ api: { getBooking } });
    await screen.findByText('CB7K9Q2M');

    const detailButtons = screen.getAllByRole('button', { name: 'Chi tiết' });
    await user.click(detailButtons[0]);
    const dialog1 = screen.getByRole('dialog');
    expect(within(dialog1).getByText('an@example.com')).toBeInTheDocument();

    // Đóng đơn 1 rồi mở đơn 2 khi request đơn 1 chưa trả về.
    await user.click(within(dialog1).getByRole('button', { name: 'Đóng' }));
    await user.click(screen.getAllByRole('button', { name: 'Chi tiết' })[1]);

    // Đơn 2 trả về trước, đơn 1 trả về muộn -> tuyệt đối không được ghi đè!
    secondDetail.resolve(DETAIL_PENDING);
    await screen.findByText('Biên Giới Sao Hỏa');

    firstDetail.resolve(DETAIL_CONFIRMED);
    await new Promise((r) => setTimeout(r, 25));

    const dialog2 = screen.getByRole('dialog');
    expect(within(dialog2).getByText('PD123456')).toBeInTheDocument();
    expect(within(dialog2).getByText('Biên Giới Sao Hỏa')).toBeInTheDocument();
    expect(within(dialog2).queryByText('Mùa Hè Trên Phố Cổ')).not.toBeInTheDocument();
  });

  it('hủy hộ confirmed: chặn bấm đúp và cập nhật thẳng từ response (đang xử lý hoàn tiền)', async () => {
    const user = userEvent.setup();
    const cancelDeferred = createDeferred();
    const cancelBooking = vi.fn(() => cancelDeferred.promise);

    renderBookingsPage({ api: { cancelBooking } });
    await screen.findByText('CB7K9Q2M');

    await user.click(screen.getAllByRole('button', { name: 'Chi tiết' })[0]);
    const dialog = await screen.findByRole('dialog');
    await screen.findByText('Mùa Hè Trên Phố Cổ');

    await user.click(within(dialog).getByRole('button', { name: 'Hủy hộ đặt chỗ' }));
    const confirmBtn = within(dialog).getByRole('button', { name: 'Xác nhận hủy' });
    await user.click(confirmBtn);
    await user.click(confirmBtn);
    expect(cancelBooking).toHaveBeenCalledTimes(1);

    cancelDeferred.resolve({
      ...DETAIL_CONFIRMED,
      status: 'cancelled',
      refundAmount: 0,
      cancelledAt: '2026-12-27T08:00:00.000Z',
      tickets: [],
    });

    expect(await within(dialog).findByText(/Đang xử lý hoàn tiền/i)).toBeInTheDocument();
  });

  it('hủy hộ pending_payment hiển thị thông báo không hoàn tiền và chuyển expired', async () => {
    const user = userEvent.setup();
    const cancelBooking = vi.fn().mockResolvedValue({
      ...DETAIL_PENDING,
      status: 'expired',
      refundAmount: 0,
      cancelledAt: '2026-12-27T08:00:00.000Z',
      tickets: [],
    });

    renderBookingsPage({ api: { cancelBooking } });
    await screen.findByText('PD123456');

    await user.click(screen.getAllByRole('button', { name: 'Chi tiết' })[1]);
    const dialog = await screen.findByRole('dialog');
    await screen.findByText('Biên Giới Sao Hỏa');

    await user.click(within(dialog).getByRole('button', { name: 'Hủy giữ chỗ' }));
    expect(within(dialog).getByText(/không phát sinh hoàn tiền/i)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Xác nhận hủy' }));

    expect(await within(dialog).findByText('Đã hết hạn')).toBeInTheDocument();
  });

  it('hủy hộ gặp 409 CANCELLATION_NOT_ALLOWED giữ chi tiết mở và hiện cảnh báo rõ', async () => {
    const user = userEvent.setup();
    const cancelBooking = vi.fn().mockRejectedValue(
      Object.assign(new Error('Chỉ có thể hủy đặt chỗ trước giờ chiếu ít nhất 4 giờ.'), {
        status: 409,
        code: 'CANCELLATION_NOT_ALLOWED',
      }),
    );

    renderBookingsPage({ api: { cancelBooking } });
    await screen.findByText('CB7K9Q2M');

    await user.click(screen.getAllByRole('button', { name: 'Chi tiết' })[0]);
    const dialog = await screen.findByRole('dialog');
    await screen.findByText('Mùa Hè Trên Phố Cổ');

    await user.click(within(dialog).getByRole('button', { name: 'Hủy hộ đặt chỗ' }));
    await user.click(within(dialog).getByRole('button', { name: 'Xác nhận hủy' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('ít nhất 4 giờ');
    expect(within(dialog).getByText('Mùa Hè Trên Phố Cổ')).toBeInTheDocument();
  });

  it('buildAdminBookingsSearchParams quy đổi ngày lọc theo giờ VN (+07:00) và bỏ cinemaId khi manager', () => {
    const adminParams = buildAdminBookingsSearchParams({
      code: 'cb7k9q2m',
      cinemaId: CINEMAS[0].id,
      from: '2026-12-20',
      to: '2026-12-27',
    });
    expect(adminParams.get('code')).toBe('CB7K9Q2M');
    expect(adminParams.get('cinemaId')).toBe(CINEMAS[0].id);
    expect(adminParams.get('from')).toBe('2026-12-20T00:00:00+07:00');
    expect(adminParams.get('to')).toBe('2026-12-27T23:59:59.999+07:00');

    const managerParams = buildAdminBookingsSearchParams(
      { cinemaId: CINEMAS[1].id, status: 'confirmed' },
      { includeCinemaId: false },
    );
    expect(managerParams.get('cinemaId')).toBeNull();
    expect(managerParams.get('status')).toBe('confirmed');
  });

  it('hủy hộ xong không còn hiện vé cũ kể cả khi response hủy không trả trường tickets', async () => {
    const user = userEvent.setup();
    const cancelBooking = vi.fn().mockResolvedValue({
      id: ROW_CONFIRMED.id,
      code: ROW_CONFIRMED.code,
      status: 'cancelled',
      refundAmount: 0,
      cancelledAt: '2026-12-27T08:00:00.000Z',
    });

    renderBookingsPage({ api: { cancelBooking } });
    await screen.findByText('CB7K9Q2M');

    await user.click(screen.getAllByRole('button', { name: 'Chi tiết' })[0]);
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByText('TKT00000000000000001')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Hủy hộ đặt chỗ' }));
    await user.click(within(dialog).getByRole('button', { name: 'Xác nhận hủy' }));

    expect(await within(dialog).findByText(/Đang xử lý hoàn tiền/i)).toBeInTheDocument();
    expect(within(dialog).queryByText('TKT00000000000000001')).not.toBeInTheDocument();
  });

  it('khóa nút Đóng trong lúc đang hủy hộ để danh sách luôn được cập nhật', async () => {
    const user = userEvent.setup();
    const cancelDeferred = createDeferred();
    const cancelBooking = vi.fn(() => cancelDeferred.promise);

    renderBookingsPage({ api: { cancelBooking } });
    await screen.findByText('CB7K9Q2M');

    await user.click(screen.getAllByRole('button', { name: 'Chi tiết' })[0]);
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Mùa Hè Trên Phố Cổ');

    await user.click(within(dialog).getByRole('button', { name: 'Hủy hộ đặt chỗ' }));
    await user.click(within(dialog).getByRole('button', { name: 'Xác nhận hủy' }));

    const closeBtn = within(dialog).getByRole('button', { name: 'Đóng' });
    expect(closeBtn).toBeDisabled();

    cancelDeferred.resolve({
      ...DETAIL_CONFIRMED,
      status: 'cancelled',
      refundAmount: 0,
      cancelledAt: '2026-12-27T08:00:00.000Z',
      tickets: [],
    });

    await within(dialog).findByText(/Đang xử lý hoàn tiền/i);
    expect(closeBtn).toBeEnabled();
  });

  it('khóa nút hủy và hiện "Tải lại chi tiết" khi GET chi tiết lỗi 500', async () => {
    const user = userEvent.setup();
    const getBooking = vi
      .fn()
      .mockRejectedValueOnce(Object.assign(new Error('Lỗi máy chủ'), { status: 500 }))
      .mockResolvedValueOnce(DETAIL_CONFIRMED);
    const cancelBooking = vi.fn();

    renderBookingsPage({ api: { getBooking, cancelBooking } });
    await screen.findByText('CB7K9Q2M');

    await user.click(screen.getAllByRole('button', { name: 'Chi tiết' })[0]);
    const dialog = await screen.findByRole('dialog');

    const reloadBtn = await within(dialog).findByRole('button', { name: 'Tải lại chi tiết' });
    const cancelBtn = within(dialog).getByRole('button', { name: 'Hủy hộ đặt chỗ' });
    expect(cancelBtn).toBeDisabled();
    expect(cancelBooking).not.toHaveBeenCalled();

    await user.click(reloadBtn);
    await within(dialog).findByText('Mùa Hè Trên Phố Cổ');
    expect(within(dialog).getByRole('button', { name: 'Hủy hộ đặt chỗ' })).toBeEnabled();
  });

  it('pending_payment đổi thành confirmed trước khi xác nhận hủy thì cập nhật, đóng xác nhận cũ và không gọi POST', async () => {
    const user = userEvent.setup();
    const getBooking = vi
      .fn()
      .mockResolvedValueOnce(DETAIL_PENDING)
      .mockResolvedValueOnce({
        ...DETAIL_PENDING,
        status: 'confirmed',
        tickets: [{ ticketCode: 'TKT-NEW-01', seatLabel: 'A1', status: 'valid' }],
      });
    const cancelBooking = vi.fn();

    renderBookingsPage({ api: { getBooking, cancelBooking } });
    await screen.findByText('PD123456');

    await user.click(screen.getAllByRole('button', { name: 'Chi tiết' })[1]);
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Biên Giới Sao Hỏa');

    await user.click(within(dialog).getByRole('button', { name: 'Hủy giữ chỗ' }));
    expect(within(dialog).getByText(/không phát sinh hoàn tiền/i)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Xác nhận hủy' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      /đã đổi sang.*xác nhận lại/i,
    );
    expect(within(dialog).queryByText(/không phát sinh hoàn tiền/i)).not.toBeInTheDocument();
    expect(within(dialog).getByText('TKT-NEW-01')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Hủy hộ đặt chỗ' })).toBeEnabled();
    expect(cancelBooking).not.toHaveBeenCalled();
  });

  it('không gọi POST hủy khi GET lại chi tiết bị lỗi 500 lúc xác nhận hủy', async () => {
    const user = userEvent.setup();
    const getBooking = vi
      .fn()
      .mockResolvedValueOnce(DETAIL_CONFIRMED)
      .mockRejectedValueOnce(Object.assign(new Error('Lỗi mạng'), { status: 500 }));
    const cancelBooking = vi.fn();

    renderBookingsPage({ api: { getBooking, cancelBooking } });
    await screen.findByText('CB7K9Q2M');

    await user.click(screen.getAllByRole('button', { name: 'Chi tiết' })[0]);
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Mùa Hè Trên Phố Cổ');

    await user.click(within(dialog).getByRole('button', { name: 'Hủy hộ đặt chỗ' }));
    await user.click(within(dialog).getByRole('button', { name: 'Xác nhận hủy' }));

    expect(
      await within(dialog).findByRole('button', { name: 'Tải lại chi tiết' }),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Hủy hộ đặt chỗ' })).toBeDisabled();
    expect(cancelBooking).not.toHaveBeenCalled();
  });

  it('gửi expectedStatus khi hủy hộ và khi POST trả 409 INVALID_STATE thì tải lại chi tiết và yêu cầu xác nhận lại', async () => {
    const user = userEvent.setup();
    const getBooking = vi
      .fn()
      .mockResolvedValueOnce(DETAIL_PENDING)
      .mockResolvedValueOnce(DETAIL_PENDING)
      .mockResolvedValueOnce({
        ...DETAIL_PENDING,
        status: 'confirmed',
        tickets: [{ ticketCode: 'TKT-RACE-01', seatLabel: 'A1', status: 'valid' }],
      });
    const cancelBooking = vi.fn().mockRejectedValueOnce(
      Object.assign(new Error('Trạng thái đặt chỗ đã thay đổi.'), {
        status: 409,
        code: 'INVALID_STATE',
      }),
    );

    renderBookingsPage({ api: { getBooking, cancelBooking } });
    await screen.findByText('PD123456');

    await user.click(screen.getAllByRole('button', { name: 'Chi tiết' })[1]);
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('Biên Giới Sao Hỏa');

    await user.click(within(dialog).getByRole('button', { name: 'Hủy giữ chỗ' }));
    await user.click(within(dialog).getByRole('button', { name: 'Xác nhận hủy' }));

    await waitFor(() =>
      expect(cancelBooking).toHaveBeenCalledWith(
        ROW_PENDING.id,
        expect.objectContaining({ expectedStatus: 'pending_payment' }),
      ),
    );
    expect(await within(dialog).findByRole('alert')).toHaveTextContent(
      /đã đổi sang.*xác nhận lại/i,
    );
    expect(within(dialog).queryByText(/không phát sinh hoàn tiền/i)).not.toBeInTheDocument();
    expect(within(dialog).getByText('TKT-RACE-01')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Hủy hộ đặt chỗ' })).toBeEnabled();
  });
});
