import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { CheckInPage } from '@/features/operations/check-in-page.jsx';
import { ApiError } from '@/lib/api-error';

function renderCheckInPage({ api }) {
  const queryClient = new QueryClient({
    defaultOptions: {
      queries: { retry: false },
      mutations: { retry: false },
    },
  });

  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter>
        <CheckInPage api={api} />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

function createSampleShowtimes() {
  return {
    data: [
      {
        id: 'st-1',
        movieTitle: 'Biên Giới Sao Hỏa',
        roomName: 'Phòng 1',
        cinemaName: 'Lumia Quận 1',
        startsAt: '2026-12-20T13:30:00.000Z',
      },
      {
        id: 'st-2',
        movieTitle: 'Đêm Rạp Chiếu',
        roomName: 'Phòng 2',
        cinemaName: 'Lumia Quận 1',
        startsAt: '2026-12-20T16:00:00.000Z',
      },
    ],
    meta: { page: 1, pageSize: 50, total: 2, totalPages: 1 },
  };
}

describe('Màn hình soát vé cho staff (/admin/check-in)', () => {
  it('báo lỗi khi gửi mã vé rỗng và giữ focus ở ô nhập mã', async () => {
    const api = {
      listShowtimes: vi
        .fn()
        .mockResolvedValue({ data: [], meta: { page: 1, pageSize: 50, total: 0, totalPages: 0 } }),
      listShowtimeAttendees: vi.fn(),
      checkIn: vi.fn(),
    };

    renderCheckInPage({ api });

    const input = await screen.findByLabelText('Mã vé');
    fireEvent.click(screen.getByRole('button', { name: /Xác nhận soát vé/i }));

    expect(await screen.findByText('Vui lòng quét hoặc nhập mã vé.')).toBeInTheDocument();
    expect(api.checkIn).not.toHaveBeenCalled();
    expect(document.activeElement).toBe(input);
  });

  it('soát vé thành công, hiển thị giờ Việt Nam, làm mới danh sách và reset ô nhập', async () => {
    const api = {
      listShowtimes: vi.fn().mockResolvedValue(createSampleShowtimes()),
      listShowtimeAttendees: vi.fn().mockResolvedValue({
        data: [
          {
            ticketCode: 'TK1234567890ABCDEFGH',
            bookingCode: 'AB12CD34',
            seatLabel: 'F7',
            contactName: 'N*** V*** An',
            contactEmail: 'a***@example.com',
            contactPhone: '*******789',
            status: 'valid',
            checkedInAt: null,
          },
        ],
        meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
      }),
      checkIn: vi.fn().mockResolvedValue({
        ticketCode: 'TK1234567890ABCDEFGH',
        seatLabel: 'F7',
        movieTitle: 'Biên Giới Sao Hỏa',
        roomName: 'Phòng 1',
        startsAt: '2026-12-20T13:30:00.000Z',
        checkedInAt: '2026-12-20T13:02:11.000Z',
      }),
    };

    renderCheckInPage({ api });

    const input = await screen.findByLabelText('Mã vé');
    await screen.findByText('N*** V*** An');

    fireEvent.change(input, { target: { value: '  TK1234567890ABCDEFGH  ' } });
    fireEvent.click(screen.getByRole('button', { name: /Xác nhận soát vé/i }));

    expect(await screen.findByText(/Soát vé thành công — Ghế F7/i)).toBeInTheDocument();
    expect(api.checkIn).toHaveBeenCalledWith('TK1234567890ABCDEFGH');
    expect(screen.getByText(/Biên Giới Sao Hỏa • Phòng 1/)).toBeInTheDocument();
    expect(screen.getByText(/Vé vừa soát trong phiên \(1\)/)).toBeInTheDocument();

    await waitFor(() => {
      expect(input.value).toBe('');
      expect(api.listShowtimeAttendees).toHaveBeenCalledTimes(2);
    });
    expect(document.activeElement).toBe(input);
  });

  it('hiển thị đúng cảnh báo cho 409 TICKET_ALREADY_USED, 409 INVALID_STATE và 404 NOT_FOUND', async () => {
    const api = {
      listShowtimes: vi
        .fn()
        .mockResolvedValue({ data: [], meta: { page: 1, pageSize: 50, total: 0, totalPages: 0 } }),
      listShowtimeAttendees: vi.fn(),
      checkIn: vi
        .fn()
        .mockRejectedValueOnce(
          new ApiError({
            message: 'Vé đã được soát trước đó lúc 2026-12-20T13:02:11.000Z',
            status: 409,
            code: 'TICKET_ALREADY_USED',
          }),
        )
        .mockRejectedValueOnce(
          new ApiError({
            message: 'Chỉ được soát vé từ 60 phút trước giờ chiếu đến hết suất',
            status: 409,
            code: 'INVALID_STATE',
          }),
        )
        .mockRejectedValueOnce(
          new ApiError({
            message: 'Không tìm thấy vé',
            status: 404,
            code: 'NOT_FOUND',
          }),
        ),
    };

    renderCheckInPage({ api });

    const input = await screen.findByLabelText('Mã vé');
    const submitBtn = screen.getByRole('button', { name: /Xác nhận soát vé/i });

    fireEvent.change(input, { target: { value: 'TK-USED' } });
    fireEvent.click(submitBtn);
    expect(await screen.findByText('Vé đã được soát trước đó')).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'TK-EARLY' } });
    fireEvent.click(submitBtn);
    expect(await screen.findByText('Chưa thể soát vé')).toBeInTheDocument();

    fireEvent.change(input, { target: { value: 'TK-MISSING' } });
    fireEvent.click(submitBtn);
    expect(await screen.findByText('Không tìm thấy vé')).toBeInTheDocument();
  });

  it('lọc trạng thái vé, đổi suất chiếu và phân trang danh sách khán giả', async () => {
    const api = {
      listShowtimes: vi.fn().mockResolvedValue(createSampleShowtimes()),
      listShowtimeAttendees: vi.fn(async (showtimeId, { page, status }) => ({
        data: [
          {
            ticketCode: `${showtimeId}-${status || 'all'}-p${page}`,
            bookingCode: 'BK999999',
            seatLabel: 'A1',
            contactName: 'T*** Thị Bình',
            contactEmail: 'b***@example.com',
            contactPhone: '*******123',
            status: status === 'checked_in' ? 'checked_in' : 'valid',
            checkedInAt: status === 'checked_in' ? '2026-12-20T13:10:00.000Z' : null,
          },
        ],
        meta: { page, pageSize: 20, total: 25, totalPages: 2 },
      })),
      checkIn: vi.fn(),
    };

    renderCheckInPage({ api });

    expect(await screen.findByText('st-1-all-p1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Đã soát vé' }));
    expect(await screen.findByText('st-1-checked_in-p1')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }));
    expect(await screen.findByText('st-1-checked_in-p2')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText('Danh sách khán giả theo suất chiếu'), {
      target: { value: 'st-2' },
    });
    expect(await screen.findByText('st-2-checked_in-p1')).toBeInTheDocument();
  });

  it('hiển thị lỗi tải danh sách khán giả và cho phép thử lại', async () => {
    const api = {
      listShowtimes: vi.fn().mockResolvedValue(createSampleShowtimes()),
      listShowtimeAttendees: vi
        .fn()
        .mockRejectedValueOnce(new ApiError({ message: 'Không thể tải danh sách', status: 500 }))
        .mockResolvedValueOnce({
          data: [
            {
              ticketCode: 'TK-RETRY-OK',
              bookingCode: 'BK000001',
              seatLabel: 'C3',
              contactName: 'L*** Văn Cường',
              contactEmail: 'c***@example.com',
              contactPhone: '*******456',
              status: 'valid',
              checkedInAt: null,
            },
          ],
          meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
        }),
      checkIn: vi.fn(),
    };

    renderCheckInPage({ api });

    expect(await screen.findByText('Không thể tải danh sách')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    expect(await screen.findByText('TK-RETRY-OK')).toBeInTheDocument();
  });
});
