import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LookupPage } from '../src/features/booking/lookup-page.jsx';

function makeBooking(overrides = {}) {
  return {
    id: '60000000-0000-4000-8000-000000000001',
    code: 'CB7K9Q2M',
    status: 'confirmed',
    expiresAt: '2026-12-26T10:10:00.000Z',
    cancelledAt: null,
    contactEmail: 'n***@gmail.com',
    contactPhone: '*********567',
    showtime: {
      id: '30000000-0000-4000-8000-000000000001',
      movieTitle: 'Mùa Hè Trên Phố Cổ',
      cinemaName: 'Cinema Quận 1',
      roomName: 'Phòng 1',
      startsAt: '2026-12-26T13:30:00.000Z',
      format: '2D',
    },
    seats: [
      { label: 'A1', type: 'standard', price: 80000 },
      { label: 'A2', type: 'standard', price: 80000 },
    ],
    combos: [],
    seatAmount: 160000,
    comboAmount: 0,
    totalAmount: 160000,
    refundAmount: 0,
    tickets: [
      { ticketCode: 'TICKETCODE0000000001', seatLabel: 'A1', status: 'valid' },
      { ticketCode: 'TICKETCODE0000000002', seatLabel: 'A2', status: 'checked_in' },
    ],
    ...overrides,
  };
}

function createDeferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function renderLookup({
  lookupGuestBooking = vi.fn().mockResolvedValue(makeBooking()),
  cancelGuestBooking = vi.fn(),
} = {}) {
  const utils = render(
    <MemoryRouter initialEntries={['/lookup']}>
      <LookupPage lookupGuestBooking={lookupGuestBooking} cancelGuestBooking={cancelGuestBooking} />
    </MemoryRouter>,
  );
  return { ...utils, lookupGuestBooking, cancelGuestBooking };
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

describe('LookupPage (5.6)', () => {
  it('kiểm tra form (code rỗng / email sai) trước khi gọi API', async () => {
    const user = userEvent.setup();
    const { lookupGuestBooking } = renderLookup();

    await user.click(screen.getByRole('button', { name: 'Tra cứu vé' }));
    expect(await screen.findByText('Vui lòng nhập mã đặt chỗ')).toBeInTheDocument();
    expect(lookupGuestBooking).not.toHaveBeenCalled();

    await user.type(screen.getByLabelText('Mã đặt chỗ'), 'CB7K9Q2M');
    await user.type(screen.getByLabelText('Email đặt vé'), 'khong-hop-le');
    await user.click(screen.getByRole('button', { name: 'Tra cứu vé' }));
    expect(lookupGuestBooking).not.toHaveBeenCalled();
  });

  it('tra cứu confirmed: hiển thị email/SĐT đã che, tiền VND, giờ VN, ticketCode và không lưu vào storage', async () => {
    const user = userEvent.setup();
    const { lookupGuestBooking } = renderLookup();

    await user.type(screen.getByLabelText('Mã đặt chỗ'), 'cb7k9q2m');
    await user.type(screen.getByLabelText('Email đặt vé'), 'nguyen@gmail.com');
    await user.click(screen.getByRole('button', { name: 'Tra cứu vé' }));

    expect(await screen.findByText('Mùa Hè Trên Phố Cổ')).toBeInTheDocument();
    expect(lookupGuestBooking).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'CB7K9Q2M', email: 'nguyen@gmail.com' }),
    );
    expect(screen.getByText('n***@gmail.com')).toBeInTheDocument();
    expect(screen.getByText('*********567')).toBeInTheDocument();
    expect(screen.getByText(/160\.000/)).toBeInTheDocument();
    expect(screen.getByText('26/12/2026 20:30')).toBeInTheDocument();
    expect(screen.getByText('TICKETCODE0000000001')).toBeInTheDocument();
    expect(screen.getByText('TICKETCODE0000000002')).toBeInTheDocument();
    expect(screen.getByText('Ghế A1')).toBeInTheDocument();
    expect(screen.getByText('Chưa soát vé')).toBeInTheDocument();
    expect(screen.getByText('Ghế A2')).toBeInTheDocument();
    expect(screen.getByText('Đã soát vé')).toBeInTheDocument();
    expect(screen.getByTestId('qr-ticket-A1')).toBeInTheDocument();
    expect(screen.getByTestId('qr-ticket-A2')).toBeInTheDocument();
    expect(await screen.findByRole('img', { name: 'Mã QR vé ghế A1' })).toBeInTheDocument();

    expect(window.location.search).toBe('');
    expect(localStorage.length).toBe(0);
    expect(sessionStorage.length).toBe(0);
  });

  it('trả 404 với thông báo trung tính duy nhất', async () => {
    const user = userEvent.setup();
    const lookupGuestBooking = vi
      .fn()
      .mockRejectedValue(Object.assign(new Error('Sai email'), { status: 404, code: 'NOT_FOUND' }));
    renderLookup({ lookupGuestBooking });

    await user.type(screen.getByLabelText('Mã đặt chỗ'), 'NOPE1234');
    await user.type(screen.getByLabelText('Email đặt vé'), 'nguyen@gmail.com');
    await user.click(screen.getByRole('button', { name: 'Tra cứu vé' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Không tìm thấy đặt chỗ.');
  });

  it('hiển thị cảnh báo kèm Retry-After khi nhận 429', async () => {
    const user = userEvent.setup();
    const lookupGuestBooking = vi.fn().mockRejectedValue(
      Object.assign(new Error('Rate limited'), {
        status: 429,
        code: 'RATE_LIMITED',
        retryAfter: 45,
      }),
    );
    renderLookup({ lookupGuestBooking });

    await user.type(screen.getByLabelText('Mã đặt chỗ'), 'CB7K9Q2M');
    await user.type(screen.getByLabelText('Email đặt vé'), 'nguyen@gmail.com');
    await user.click(screen.getByRole('button', { name: 'Tra cứu vé' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('45 giây');
  });

  it('hủy confirmed (refundAmount=0) hiện đang xử lý hoàn tiền, không tự gọi lại lookup; cập nhật thủ công hiện đã hoàn tiền', async () => {
    const user = userEvent.setup();
    const lookupGuestBooking = vi
      .fn()
      .mockResolvedValueOnce(makeBooking())
      .mockResolvedValueOnce(
        makeBooking({
          status: 'cancelled',
          cancelledAt: '2026-12-26T08:00:00.000Z',
          refundAmount: 160000,
          tickets: [],
        }),
      );
    const cancelGuestBooking = vi.fn().mockResolvedValue(
      makeBooking({
        status: 'cancelled',
        cancelledAt: '2026-12-26T08:00:00.000Z',
        refundAmount: 0,
        tickets: [],
      }),
    );

    renderLookup({ lookupGuestBooking, cancelGuestBooking });

    await user.type(screen.getByLabelText('Mã đặt chỗ'), 'CB7K9Q2M');
    await user.type(screen.getByLabelText('Email đặt vé'), 'nguyen@gmail.com');
    await user.click(screen.getByRole('button', { name: 'Tra cứu vé' }));
    await screen.findByText('Mùa Hè Trên Phố Cổ');

    await user.click(screen.getByRole('button', { name: 'Hủy vé' }));
    await user.click(screen.getByRole('button', { name: 'Xác nhận hủy' }));

    expect(await screen.findByRole('status')).toHaveTextContent(/đang xử lý hoàn tiền/i);
    // Hủy xong tuyệt đối KHÔNG tự gọi lại lookup.
    expect(lookupGuestBooking).toHaveBeenCalledTimes(1);
    expect(cancelGuestBooking).toHaveBeenCalledTimes(1);

    await user.click(screen.getByRole('button', { name: 'Cập nhật trạng thái' }));
    expect(await screen.findByRole('status')).toHaveTextContent(/Đã hoàn tiền/i);
    expect(lookupGuestBooking).toHaveBeenCalledTimes(2);
  });

  it('hủy pending_payment chuyển expired và không hiện thông báo hoàn tiền', async () => {
    const user = userEvent.setup();
    const lookupGuestBooking = vi
      .fn()
      .mockResolvedValue(makeBooking({ status: 'pending_payment', tickets: [] }));
    const cancelGuestBooking = vi.fn().mockResolvedValue(
      makeBooking({
        status: 'expired',
        cancelledAt: '2026-12-26T08:00:00.000Z',
        refundAmount: 0,
        tickets: [],
      }),
    );

    renderLookup({ lookupGuestBooking, cancelGuestBooking });
    await user.type(screen.getByLabelText('Mã đặt chỗ'), 'CB7K9Q2M');
    await user.type(screen.getByLabelText('Email đặt vé'), 'nguyen@gmail.com');
    await user.click(screen.getByRole('button', { name: 'Tra cứu vé' }));
    await screen.findByRole('button', { name: 'Hủy giữ chỗ' });

    await user.click(screen.getByRole('button', { name: 'Hủy giữ chỗ' }));
    await user.click(screen.getByRole('button', { name: 'Xác nhận hủy' }));

    expect(await screen.findByText('Đã hết hạn')).toBeInTheDocument();
    expect(screen.queryByText(/hoàn tiền/i)).not.toBeInTheDocument();
  });

  it('hủy 409 CANCELLATION_NOT_ALLOWED hiện lỗi rõ và giữ nguyên thông tin vé đang xem', async () => {
    const user = userEvent.setup();
    const cancelGuestBooking = vi.fn().mockRejectedValue(
      Object.assign(new Error('Chỉ có thể hủy đặt chỗ trước giờ chiếu ít nhất 4 giờ.'), {
        status: 409,
        code: 'CANCELLATION_NOT_ALLOWED',
      }),
    );

    renderLookup({ cancelGuestBooking });
    await user.type(screen.getByLabelText('Mã đặt chỗ'), 'CB7K9Q2M');
    await user.type(screen.getByLabelText('Email đặt vé'), 'nguyen@gmail.com');
    await user.click(screen.getByRole('button', { name: 'Tra cứu vé' }));
    await screen.findByText('TICKETCODE0000000001');

    await user.click(screen.getByRole('button', { name: 'Hủy vé' }));
    await user.click(screen.getByRole('button', { name: 'Xác nhận hủy' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('ít nhất 4 giờ');
    expect(screen.getByText('TICKETCODE0000000001')).toBeInTheDocument();
  });

  it('chặn bấm đúp khi xác nhận hủy', async () => {
    const user = userEvent.setup();
    const deferred = createDeferred();
    const cancelGuestBooking = vi.fn(() => deferred.promise);

    renderLookup({ cancelGuestBooking });
    await user.type(screen.getByLabelText('Mã đặt chỗ'), 'CB7K9Q2M');
    await user.type(screen.getByLabelText('Email đặt vé'), 'nguyen@gmail.com');
    await user.click(screen.getByRole('button', { name: 'Tra cứu vé' }));
    await screen.findByText('Mùa Hè Trên Phố Cổ');

    await user.click(screen.getByRole('button', { name: 'Hủy vé' }));
    const confirmBtn = screen.getByRole('button', { name: 'Xác nhận hủy' });
    await user.click(confirmBtn);
    await user.click(confirmBtn);
    expect(cancelGuestBooking).toHaveBeenCalledTimes(1);

    deferred.resolve(makeBooking({ status: 'cancelled', refundAmount: 0, tickets: [] }));
    expect(await screen.findByRole('status')).toHaveTextContent(/đang xử lý hoàn tiền/i);
  });

  it('đổi code/email xóa ngay kết quả cũ và response muộn của request cũ không ghi đè', async () => {
    const user = userEvent.setup();
    const stale = createDeferred();
    const lookupGuestBooking = vi.fn(() => stale.promise);

    renderLookup({ lookupGuestBooking });
    await user.type(screen.getByLabelText('Mã đặt chỗ'), 'CB7K9Q2M');
    await user.type(screen.getByLabelText('Email đặt vé'), 'nguyen@gmail.com');
    await user.click(screen.getByRole('button', { name: 'Tra cứu vé' }));

    await waitFor(() => expect(lookupGuestBooking).toHaveBeenCalledTimes(1));

    // Đổi input trong lúc request cũ đang chờ.
    await user.type(screen.getByLabelText('Mã đặt chỗ'), 'X');

    // Response cũ trả về muộn -> tuyệt đối không được hiển thị.
    stale.resolve(makeBooking());
    await new Promise((r) => setTimeout(r, 30));
    expect(screen.queryByText('Mùa Hè Trên Phố Cổ')).not.toBeInTheDocument();
  });

  it('đổi code/email khi đang hủy: response hủy về muộn không được hiển thị', async () => {
    const user = userEvent.setup();
    const lateCancel = createDeferred();
    const cancelGuestBooking = vi.fn(() => lateCancel.promise);

    renderLookup({ cancelGuestBooking });
    await user.type(screen.getByLabelText('Mã đặt chỗ'), 'CB7K9Q2M');
    await user.type(screen.getByLabelText('Email đặt vé'), 'nguyen@gmail.com');
    await user.click(screen.getByRole('button', { name: 'Tra cứu vé' }));
    await screen.findByText('Mùa Hè Trên Phố Cổ');

    await user.click(screen.getByRole('button', { name: 'Hủy vé' }));
    await user.click(screen.getByRole('button', { name: 'Xác nhận hủy' }));
    await waitFor(() => expect(cancelGuestBooking).toHaveBeenCalledTimes(1));

    // Đổi input trong lúc request hủy đang chạy (mock không ném AbortError để mô phỏng race thực tế).
    await user.type(screen.getByLabelText('Mã đặt chỗ'), 'X');

    lateCancel.resolve(
      makeBooking({
        status: 'cancelled',
        cancelledAt: '2026-12-26T08:00:00.000Z',
        refundAmount: 0,
        tickets: [],
      }),
    );
    await new Promise((r) => setTimeout(r, 30));

    expect(screen.queryByText('Mùa Hè Trên Phố Cổ')).not.toBeInTheDocument();
    expect(screen.queryByText(/đang xử lý hoàn tiền/i)).not.toBeInTheDocument();
  });

  it.each([
    [
      '429',
      Object.assign(new Error('Rate limited'), {
        status: 429,
        code: 'RATE_LIMITED',
        retryAfter: 30,
      }),
      /30 giây/,
    ],
    [
      '500',
      Object.assign(new Error('Internal error'), {
        status: 500,
        code: 'INTERNAL_ERROR',
      }),
      /Không thể/,
    ],
    ['lỗi mạng', new TypeError('Failed to fetch'), /Failed to fetch|Không thể/],
  ])(
    '"Cập nhật trạng thái" gặp %s thì giữ nguyên kết quả cũ và chỉ hiện cảnh báo',
    async (_label, error, expectedText) => {
      const user = userEvent.setup();
      const pendingBooking = makeBooking({
        status: 'cancelled',
        cancelledAt: '2026-12-26T08:00:00.000Z',
        refundAmount: 0,
        tickets: [],
      });
      const lookupGuestBooking = vi
        .fn()
        .mockResolvedValueOnce(pendingBooking)
        .mockRejectedValueOnce(error);

      renderLookup({ lookupGuestBooking });
      await user.type(screen.getByLabelText('Mã đặt chỗ'), 'CB7K9Q2M');
      await user.type(screen.getByLabelText('Email đặt vé'), 'nguyen@gmail.com');
      await user.click(screen.getByRole('button', { name: 'Tra cứu vé' }));
      await screen.findByText(/đang xử lý hoàn tiền/i);

      await user.click(screen.getByRole('button', { name: 'Cập nhật trạng thái' }));

      expect(await screen.findByRole('alert')).toHaveTextContent(expectedText);
      expect(screen.getByText('Mùa Hè Trên Phố Cổ')).toBeInTheDocument();
      expect(screen.getByText('CB7K9Q2M')).toBeInTheDocument();
      expect(screen.getByText(/đang xử lý hoàn tiền/i)).toBeInTheDocument();
    },
  );
});
