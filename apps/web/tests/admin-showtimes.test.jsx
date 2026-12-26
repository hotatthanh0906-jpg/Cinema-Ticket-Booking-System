import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/lib/query-client';
import { clearAccessToken, setAccessToken } from '@/lib/auth';
import { Component as ShowtimesPage } from '@/features/admin/showtimes/showtimes-page.jsx';

const authState = vi.hoisted(() => ({ current: null }));
vi.mock('@/features/auth/use-auth', () => ({ useAuth: () => authState.current }));

const CINEMA_A = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Lumia Quận 1',
  address: '123 Lê Lợi',
  city: 'TP. Hồ Chí Minh',
};

const CINEMA_B = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Lumia Hoàn Kiếm',
  address: '45 Tràng Tiền',
  city: 'Hà Nội',
};

const ROOM_A1 = {
  id: 'aaaa1111-1111-4111-8111-111111111111',
  cinemaId: CINEMA_A.id,
  name: 'Phòng 1',
  status: 'active',
};

const ROOM_A2 = {
  id: 'aaaa2222-2222-4222-8222-222222222222',
  cinemaId: CINEMA_A.id,
  name: 'Phòng 2',
  status: 'inactive',
};

const ROOM_B1 = {
  id: 'bbbb1111-1111-4111-8111-111111111111',
  cinemaId: CINEMA_B.id,
  name: 'Phòng IMAX',
  status: 'active',
};

const MOVIE_1 = {
  id: '33333333-3333-4333-8333-333333333333',
  title: 'Biên Giới Sao Hỏa',
  durationMinutes: 120,
  status: 'now_showing',
};

const MOVIE_2 = {
  id: '44444444-4444-4444-8444-444444444444',
  title: 'Mùa Hè Trên Phố Cổ',
  durationMinutes: 105,
  status: 'now_showing',
};

const SHOWTIME_DRAFT = {
  id: '55555555-5555-4555-8555-555555555551',
  movieId: MOVIE_1.id,
  roomId: ROOM_A1.id,
  cinemaId: CINEMA_A.id,
  startsAt: '2026-12-27T12:30:00.000Z', // 19:30 VN
  endsAt: '2026-12-27T14:30:00.000Z', // 21:30 VN, cleanup -> 21:45 VN
  format: '2D',
  languageMode: 'subtitled',
  status: 'draft',
};

const SHOWTIME_ON_SALE = {
  id: '55555555-5555-4555-8555-555555555552',
  movieId: MOVIE_2.id,
  roomId: ROOM_B1.id,
  cinemaId: CINEMA_B.id,
  startsAt: '2026-12-27T14:00:00.000Z', // 21:00 VN
  endsAt: '2026-12-27T15:45:00.000Z', // 22:45 VN
  format: 'IMAX',
  languageMode: 'dubbed',
  status: 'on_sale',
};

const SHOWTIME_STARTED = {
  id: '55555555-5555-4555-8555-555555555553',
  movieId: MOVIE_1.id,
  roomId: ROOM_A1.id,
  cinemaId: CINEMA_A.id,
  startsAt: '2026-12-26T10:00:00.000Z',
  endsAt: '2026-12-26T12:00:00.000Z',
  format: '3D',
  languageMode: 'subtitled',
  status: 'started',
};

const SHOWTIME_COMPLETED = {
  id: '55555555-5555-4555-8555-555555555554',
  movieId: MOVIE_1.id,
  roomId: ROOM_A1.id,
  cinemaId: CINEMA_A.id,
  startsAt: '2026-12-25T10:00:00.000Z',
  endsAt: '2026-12-25T12:00:00.000Z',
  format: '2D',
  languageMode: 'subtitled',
  status: 'completed',
};

const SHOWTIME_CANCELLED = {
  id: '55555555-5555-4555-8555-555555555555',
  movieId: MOVIE_2.id,
  roomId: ROOM_B1.id,
  cinemaId: CINEMA_B.id,
  startsAt: '2026-12-28T08:00:00.000Z',
  endsAt: '2026-12-28T09:45:00.000Z',
  format: '2D',
  languageMode: 'subtitled',
  status: 'cancelled',
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderShowtimesPage(initialEntry = '/admin/showtimes') {
  const queryClient = createQueryClient();
  const router = createMemoryRouter([{ path: '/admin/showtimes', Component: ShowtimesPage }], {
    initialEntries: [initialEntry],
  });

  const view = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  return { ...view, router, queryClient };
}

beforeEach(() => {
  setAccessToken('test-only-admin-token');
  authState.current = {
    isAuthenticated: true,
    user: { id: 'admin-1', role: 'admin', fullName: 'Quản trị viên', cinemaId: null },
    isPending: false,
    recoveryError: false,
    error: null,
    refetch: vi.fn(),
  };
});

afterEach(() => {
  clearAccessToken();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Trang quản trị Suất chiếu (/admin/showtimes)', () => {
  it('tải đủ trang danh mục phim/rạp/phòng, hiển thị đúng mọi trạng thái, thao tác hợp lệ và đồng bộ bộ lọc + tab + Back qua URL', async () => {
    const user = userEvent.setup();
    const requestedUrls = [];
    const allShowtimes = [
      SHOWTIME_DRAFT,
      SHOWTIME_ON_SALE,
      SHOWTIME_STARTED,
      SHOWTIME_COMPLETED,
      SHOWTIME_CANCELLED,
    ];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input) => {
        const url = typeof input === 'string' ? input : input.url;
        requestedUrls.push(url);
        const parsed = new URL(url, 'http://localhost');

        // Paginated movies lookup across 2 pages to verify all pages are loaded.
        if (parsed.pathname === '/api/v1/movies') {
          const page = Number(parsed.searchParams.get('page') ?? '1');
          return jsonResponse({
            data: page === 1 ? [MOVIE_1] : [MOVIE_2],
            meta: { page, pageSize: 100, total: 2, totalPages: 2 },
          });
        }
        if (parsed.pathname === '/api/v1/cinemas') {
          return jsonResponse({
            data: [CINEMA_A, CINEMA_B],
            meta: { page: 1, pageSize: 100, total: 2, totalPages: 1 },
          });
        }
        if (parsed.pathname === `/api/v1/cinemas/${CINEMA_A.id}/rooms`) {
          return jsonResponse({
            data: [ROOM_A1, ROOM_A2],
            meta: { page: 1, pageSize: 100, total: 2, totalPages: 1 },
          });
        }
        if (parsed.pathname === `/api/v1/cinemas/${CINEMA_B.id}/rooms`) {
          return jsonResponse({
            data: [ROOM_B1],
            meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
          });
        }
        if (parsed.pathname === '/api/v1/showtimes') {
          const status = parsed.searchParams.get('status');
          const filtered = status
            ? allShowtimes.filter((item) => item.status === status)
            : allShowtimes;
          return jsonResponse({
            data: filtered,
            meta: { page: 1, pageSize: 20, total: filtered.length, totalPages: 1 },
          });
        }
        throw new Error(`Unexpected GET ${url}`);
      }),
    );

    const { router } = renderShowtimesPage('/admin/showtimes');

    // Exact H1 matching admin-navigation label.
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Suất chiếu' }),
    ).toBeInTheDocument();

    // Multi-page movies & rooms resolved into table rows.
    const table = await screen.findByRole('table', { name: 'Danh sách suất chiếu' });
    expect(await within(table).findAllByText('Biên Giới Sao Hỏa')).not.toHaveLength(0);
    expect(await within(table).findAllByText('Mùa Hè Trên Phố Cổ')).not.toHaveLength(0);
    expect(await within(table).findAllByText('Phòng 1')).not.toHaveLength(0);
    expect(await within(table).findAllByText('Phòng IMAX')).not.toHaveLength(0);

    // Vietnam time display + 15m cleanup window.
    expect(within(table).getByText('19:30 – 21:30')).toBeInTheDocument();
    expect(within(table).getByText('Dọn phòng (+15p) đến 21:45')).toBeInTheDocument();

    // Verify all 5 status badges & valid-only row actions.
    const bodyRows = within(table).getAllByRole('row').slice(1);
    expect(bodyRows).toHaveLength(5);

    // Row 0: draft -> Mở bán, Sửa, Hủy suất, Xóa
    expect(within(bodyRows[0]).getByText('Nháp')).toBeInTheDocument();
    expect(within(bodyRows[0]).getByRole('button', { name: /Mở bán/i })).toBeInTheDocument();
    expect(within(bodyRows[0]).getByRole('button', { name: /Sửa/i })).toBeInTheDocument();
    expect(within(bodyRows[0]).getByRole('button', { name: /Hủy suất/i })).toBeInTheDocument();
    expect(within(bodyRows[0]).getByRole('button', { name: /Xóa/i })).toBeInTheDocument();

    // Row 1: on_sale -> ONLY Hủy suất
    expect(within(bodyRows[1]).getByText('Đang mở bán')).toBeInTheDocument();
    expect(within(bodyRows[1]).queryByRole('button', { name: /Mở bán/i })).toBeNull();
    expect(within(bodyRows[1]).queryByRole('button', { name: /Sửa/i })).toBeNull();
    expect(within(bodyRows[1]).queryByRole('button', { name: /Xóa/i })).toBeNull();
    expect(within(bodyRows[1]).getByRole('button', { name: /Hủy suất/i })).toBeInTheDocument();

    // Rows 2, 3, 4: started, completed, cancelled -> NO action buttons
    expect(within(bodyRows[2]).getByText('Đang chiếu')).toBeInTheDocument();
    expect(within(bodyRows[3]).getByText('Đã kết thúc')).toBeInTheDocument();
    expect(within(bodyRows[4]).getByText('Đã hủy')).toBeInTheDocument();
    for (const lockedRow of [bodyRows[2], bodyRows[3], bodyRows[4]]) {
      expect(within(lockedRow).queryAllByRole('button')).toHaveLength(0);
      expect(within(lockedRow).getByText('Không khả dụng')).toBeInTheDocument();
    }

    // Status segmented tab updates URL & supports browser Back.
    const statusGroup = screen.getByRole('group', { name: 'Lọc theo trạng thái suất chiếu' });
    const draftTab = within(statusGroup).getByRole('button', { name: 'Nháp' });
    await user.click(draftTab);

    await waitFor(() => {
      expect(router.state.location.search).toBe('?status=draft');
    });
    expect(draftTab).toHaveAttribute('aria-pressed', 'true');
    await waitFor(() => {
      expect(within(table).getAllByRole('row').slice(1)).toHaveLength(1);
    });

    await act(async () => {
      await router.navigate(-1);
    });
    await waitFor(() => {
      expect(router.state.location.search).toBe('');
    });

    // Apply movie, cinema, date, format, timeFrom, timeTo and sort via URL.
    await user.selectOptions(screen.getByLabelText('Lọc theo phim'), MOVIE_2.id);
    await user.selectOptions(screen.getByLabelText('Lọc theo cụm rạp'), CINEMA_B.id);
    fireEvent.change(screen.getByLabelText('Lọc theo ngày chiếu'), {
      target: { value: '2026-12-27' },
    });
    await user.selectOptions(screen.getByLabelText('Lọc theo định dạng'), 'IMAX');
    fireEvent.change(screen.getByLabelText('Giờ bắt đầu từ'), { target: { value: '18:00' } });
    fireEvent.change(screen.getByLabelText('Giờ bắt đầu đến'), { target: { value: '22:00' } });

    await waitFor(() => {
      const search = router.state.location.search;
      expect(search).toContain(`movieId=${MOVIE_2.id}`);
      expect(search).toContain(`cinemaId=${CINEMA_B.id}`);
      expect(search).toContain('date=2026-12-27');
      expect(search).toContain('format=IMAX');
      expect(search).toContain('timeFrom=18%3A00');
      expect(search).toContain('timeTo=22%3A00');
    });

    // Sort by startsAt desc.
    const timeHeader = within(table).getByRole('columnheader', { name: /Thời gian/i });
    fireEvent.click(within(timeHeader).getByRole('button'));
    await waitFor(() => {
      expect(router.state.location.search).toContain('sort=startsAt%3Adesc');
    });

    // Invalid time range shows inline warning and stops calling /showtimes.
    const callsBeforeInvalidRange = requestedUrls.filter((u) =>
      u.startsWith('/api/v1/showtimes'),
    ).length;
    fireEvent.change(screen.getByLabelText('Giờ bắt đầu đến'), { target: { value: '10:00' } });
    expect(
      await screen.findByText('Giờ kết thúc phải lớn hơn hoặc bằng giờ bắt đầu.'),
    ).toBeInTheDocument();
    expect(requestedUrls.filter((u) => u.startsWith('/api/v1/showtimes'))).toHaveLength(
      callsBeforeInvalidRange,
    );
  });

  it('khóa quyền manager về đúng cụm rạp của mình ở cả bộ lọc, API lẫn biểu mẫu tạo suất', async () => {
    const user = userEvent.setup();
    authState.current = {
      isAuthenticated: true,
      user: { id: 'mgr-1', role: 'manager', fullName: 'Quản lý Q1', cinemaId: CINEMA_A.id },
      isPending: false,
      recoveryError: false,
      error: null,
      refetch: vi.fn(),
    };

    const showtimeUrls = [];
    const roomUrls = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input) => {
        const url = typeof input === 'string' ? input : input.url;
        const parsed = new URL(url, 'http://localhost');
        if (parsed.pathname === '/api/v1/movies') {
          return jsonResponse({
            data: [MOVIE_1],
            meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
          });
        }
        if (parsed.pathname === '/api/v1/cinemas') {
          return jsonResponse({
            data: [CINEMA_A, CINEMA_B],
            meta: { page: 1, pageSize: 100, total: 2, totalPages: 1 },
          });
        }
        if (parsed.pathname.endsWith('/rooms')) {
          roomUrls.push(parsed.pathname);
          return jsonResponse({
            data: [ROOM_A1],
            meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
          });
        }
        if (parsed.pathname === '/api/v1/showtimes') {
          showtimeUrls.push(url);
          return jsonResponse({
            data: [SHOWTIME_DRAFT],
            meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
          });
        }
        throw new Error(`Unexpected ${url}`);
      }),
    );

    // Manager opens URL with spoofed cinemaId=CINEMA_B -> must still lock to CINEMA_A!
    renderShowtimesPage(`/admin/showtimes?cinemaId=${CINEMA_B.id}`);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Suất chiếu' }),
    ).toBeInTheDocument();
    const lockedFilterSelect = screen.getByLabelText('Cụm rạp (đã khóa theo quyền quản lý)');
    expect(lockedFilterSelect).toBeDisabled();
    expect(lockedFilterSelect).toHaveValue(CINEMA_A.id);

    await waitFor(() => {
      expect(showtimeUrls.length).toBeGreaterThan(0);
    });
    expect(showtimeUrls[0]).toContain(`cinemaId=${CINEMA_A.id}`);
    expect(showtimeUrls[0]).not.toContain(CINEMA_B.id);
    expect(roomUrls.every((path) => path === `/api/v1/cinemas/${CINEMA_A.id}/rooms`)).toBe(true);

    // Open Create dialog -> cinema locked to CINEMA_A and rooms pre-loaded for CINEMA_A.
    await user.click(screen.getByRole('button', { name: /Thêm suất chiếu/i }));
    const dialog = await screen.findByRole('dialog', { name: 'Thêm suất chiếu mới' });
    const dialogCinemaSelect = within(dialog).getByLabelText(/Cụm rạp/i);
    expect(dialogCinemaSelect).toBeDisabled();
    expect(dialogCinemaSelect).toHaveValue(CINEMA_A.id);
    expect(await within(dialog).findByRole('option', { name: 'Phòng 1' })).toBeInTheDocument();
  });

  it('vẫn hiển thị tiêu đề Suất chiếu và cảnh báo khi tài khoản manager thiếu cinemaId', async () => {
    authState.current = {
      isAuthenticated: true,
      user: { id: 'mgr-broken', role: 'manager', fullName: 'Quản lý lỗi', cinemaId: null },
      isPending: false,
      recoveryError: false,
      error: null,
      refetch: vi.fn(),
    };
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    renderShowtimesPage();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Suất chiếu' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Tài khoản quản lý chưa được gán cụm rạp');
    expect(screen.getByRole('button', { name: /Thêm suất chiếu/i })).toBeDisabled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('tạo và sửa suất chiếu nháp, hiển thị dự kiến +15p dọn phòng, xử lý 409 SHOWTIME_OVERLAP/422, chống gửi trùng và xóa cache đúng prefix', async () => {
    const user = userEvent.setup();
    let showtimes = [SHOWTIME_DRAFT];
    const postBodies = [];
    const patchBodies = [];
    let postAttempt = 0;
    let resolveFirstPost;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        const parsed = new URL(url, 'http://localhost');

        if (parsed.pathname === '/api/v1/movies' && method === 'GET') {
          return jsonResponse({
            data: [MOVIE_1, MOVIE_2],
            meta: { page: 1, pageSize: 100, total: 2, totalPages: 1 },
          });
        }
        if (parsed.pathname === '/api/v1/cinemas' && method === 'GET') {
          return jsonResponse({
            data: [CINEMA_A, CINEMA_B],
            meta: { page: 1, pageSize: 100, total: 2, totalPages: 1 },
          });
        }
        if (parsed.pathname === `/api/v1/cinemas/${CINEMA_A.id}/rooms` && method === 'GET') {
          return jsonResponse({
            data: [ROOM_A1, ROOM_A2],
            meta: { page: 1, pageSize: 100, total: 2, totalPages: 1 },
          });
        }
        if (parsed.pathname === `/api/v1/cinemas/${CINEMA_B.id}/rooms` && method === 'GET') {
          return jsonResponse({
            data: [ROOM_B1],
            meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
          });
        }
        if (parsed.pathname === '/api/v1/showtimes' && method === 'GET') {
          return jsonResponse({
            data: [...showtimes],
            meta: { page: 1, pageSize: 20, total: showtimes.length, totalPages: 1 },
          });
        }
        if (parsed.pathname === '/api/v1/showtimes' && method === 'POST') {
          postAttempt += 1;
          const body = JSON.parse(init.body);
          postBodies.push(body);
          if (postAttempt === 1) {
            return new Promise((resolve) => {
              resolveFirstPost = () =>
                resolve(
                  jsonResponse(
                    {
                      error: {
                        code: 'SHOWTIME_OVERLAP',
                        message: 'Phòng chiếu đã có suất khác trong khung giờ này.',
                      },
                    },
                    409,
                  ),
                );
            });
          }
          if (postAttempt === 2) {
            return jsonResponse(
              {
                error: {
                  code: 'VALIDATION_ERROR',
                  message: 'Dữ liệu suất chiếu không hợp lệ.',
                  details: [{ field: 'body.startsAt', message: 'Giờ chiếu không hợp lệ.' }],
                },
              },
              422,
            );
          }
          const created = {
            id: '66666666-6666-4666-8666-666666666666',
            ...body,
            cinemaId: CINEMA_B.id,
            endsAt: '2026-12-28T15:00:00.000Z',
            status: 'draft',
            movie: { id: MOVIE_1.id, title: MOVIE_1.title },
            cinema: { id: CINEMA_B.id, name: CINEMA_B.name },
            room: { id: ROOM_B1.id, name: ROOM_B1.name },
            minPrice: null,
          };
          showtimes = [...showtimes, created];
          return jsonResponse({ data: created }, 201);
        }
        if (parsed.pathname === `/api/v1/showtimes/${SHOWTIME_DRAFT.id}` && method === 'PATCH') {
          const body = JSON.parse(init.body);
          patchBodies.push(body);
          showtimes = showtimes.map((item) =>
            item.id === SHOWTIME_DRAFT.id ? { ...item, ...body } : item,
          );
          return jsonResponse({
            data: {
              ...showtimes[0],
              movie: { id: MOVIE_1.id, title: MOVIE_1.title },
              cinema: { id: CINEMA_A.id, name: CINEMA_A.name },
              room: { id: ROOM_A1.id, name: ROOM_A1.name },
              minPrice: null,
            },
          });
        }
        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    const { queryClient } = renderShowtimesPage();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const table = await screen.findByRole('table', { name: 'Danh sách suất chiếu' });
    await within(table).findByText('Biên Giới Sao Hỏa');

    // Open Create dialog.
    await user.click(screen.getByRole('button', { name: /Thêm suất chiếu/i }));
    const dialog = await screen.findByRole('dialog', { name: 'Thêm suất chiếu mới' });

    // Submit empty -> Zod validation errors.
    await user.click(within(dialog).getByRole('button', { name: 'Tạo suất chiếu nháp' }));
    expect(await within(dialog).findByText('Vui lòng chọn cụm rạp.')).toBeInTheDocument();
    expect(within(dialog).getByText('Vui lòng chọn phim.')).toBeInTheDocument();
    expect(within(dialog).getByText('Vui lòng chọn thời gian bắt đầu.')).toBeInTheDocument();

    // Select Cinema B -> loads Room B1, select Movie 1 + VN time -> projected schedule preview appears.
    await user.selectOptions(within(dialog).getByLabelText(/Cụm rạp/i), CINEMA_B.id);
    await within(dialog).findByRole('option', { name: 'Phòng IMAX' });
    await user.selectOptions(within(dialog).getByLabelText(/Phòng chiếu/i), ROOM_B1.id);
    await user.selectOptions(within(dialog).getByLabelText(/Phim/i), MOVIE_1.id);

    const startInput = within(dialog).getByLabelText(/Giờ bắt đầu/i);
    fireEvent.change(startInput, { target: { value: '2026-12-28T20:00' } });
    await user.selectOptions(within(dialog).getByLabelText(/Định dạng/i), 'IMAX');
    await user.selectOptions(within(dialog).getByLabelText(/Chế độ ngôn ngữ/i), 'dubbed');

    // Projected preview: 20:00 + 120m = 22:00, +15m cleanup = 22:15.
    const preview = within(dialog).getByLabelText('Dự kiến khung giờ suất chiếu');
    expect(preview).toHaveTextContent('20:00');
    expect(preview).toHaveTextContent('22:00');
    expect(preview).toHaveTextContent('22:15');

    // Rapid double click triggers only 1 POST.
    const submitBtn = within(dialog).getByRole('button', { name: 'Tạo suất chiếu nháp' });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);
    await waitFor(() => expect(postAttempt).toBe(1));
    expect(submitBtn).toBeDisabled();

    // Resolve with 409 SHOWTIME_OVERLAP -> retains form and shows error.
    resolveFirstPost();
    expect(
      await within(dialog).findByText('Phòng chiếu đã có suất khác trong khung giờ này.'),
    ).toBeInTheDocument();
    expect(startInput).toHaveValue('2026-12-28T20:00');

    // Second submit -> 422 field error retains form.
    await user.click(within(dialog).getByRole('button', { name: 'Tạo suất chiếu nháp' }));
    expect(await within(dialog).findByText('Giờ chiếu không hợp lệ.')).toBeInTheDocument();
    expect(startInput).toHaveValue('2026-12-28T20:00');

    // Third submit succeeds with exact +07:00 ISO and NO cinemaId in body.
    await user.click(within(dialog).getByRole('button', { name: 'Tạo suất chiếu nháp' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    expect(postBodies[2]).toEqual({
      movieId: MOVIE_1.id,
      roomId: ROOM_B1.id,
      startsAt: '2026-12-28T20:00:00+07:00',
      format: 'IMAX',
      languageMode: 'dubbed',
    });
    expect(Object.hasOwn(postBodies[2], 'cinemaId')).toBe(false);

    // Invalidates both ['catalog'] and ['admin', 'catalog'] prefixes.
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['catalog'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['admin', 'catalog'] });

    // Edit draft showtime: pre-fills VN time & async room, guards no-op, sends only changed field.
    await user.click(
      screen.getByRole('button', {
        name: 'Sửa Biên Giới Sao Hỏa (19:30 · 27/12/2026 · Lumia Quận 1 · Phòng 1 · 2D)',
      }),
    );
    const editDialog = await screen.findByRole('dialog', { name: 'Chỉnh sửa suất chiếu nháp' });
    expect(within(editDialog).getByLabelText(/Giờ bắt đầu/i)).toHaveValue('2026-12-27T19:30');
    await waitFor(() => {
      expect(within(editDialog).getByLabelText(/Phòng chiếu/i)).toHaveValue(ROOM_A1.id);
    });

    // Submitting unchanged draft avoids no-op PATCH.
    await user.click(within(editDialog).getByRole('button', { name: 'Lưu thay đổi' }));
    expect(await within(editDialog).findByText('Chưa có thay đổi nào để lưu.')).toBeInTheDocument();
    expect(patchBodies).toHaveLength(0);

    // Change only format -> PATCH sends only { format: '3D' }.
    await user.selectOptions(within(editDialog).getByLabelText(/Định dạng/i), '3D');
    await user.click(within(editDialog).getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(patchBodies).toEqual([{ format: '3D' }]);

    // Verify dirty warning when closing modified form.
    await user.click(screen.getByRole('button', { name: /Thêm suất chiếu/i }));
    const dirtyDialog = await screen.findByRole('dialog', { name: 'Thêm suất chiếu mới' });
    await user.selectOptions(within(dirtyDialog).getByLabelText(/Phim/i), MOVIE_2.id);
    await user.click(within(dirtyDialog).getByRole('button', { name: 'Hủy' }));
    expect(
      within(dirtyDialog).getByText(
        'Bạn có thay đổi chưa lưu. Bạn có chắc muốn đóng biểu mẫu không?',
      ),
    ).toBeInTheDocument();
    await user.click(within(dirtyDialog).getByRole('button', { name: 'Bỏ thay đổi' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('xác nhận mở bán, hủy suất và xóa suất nháp (xử lý lỗi 409 INVALID_STATE và 204 No Content)', async () => {
    const user = userEvent.setup();
    let showtimes = [SHOWTIME_DRAFT, SHOWTIME_ON_SALE];
    let openAttempt = 0;
    let cancelAttempt = 0;
    let deleteAttempt = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        const parsed = new URL(url, 'http://localhost');

        if (parsed.pathname === '/api/v1/movies') {
          return jsonResponse({
            data: [MOVIE_1, MOVIE_2],
            meta: { page: 1, pageSize: 100, total: 2, totalPages: 1 },
          });
        }
        if (parsed.pathname === '/api/v1/cinemas') {
          return jsonResponse({
            data: [CINEMA_A, CINEMA_B],
            meta: { page: 1, pageSize: 100, total: 2, totalPages: 1 },
          });
        }
        if (parsed.pathname.endsWith('/rooms')) {
          return jsonResponse({
            data: [ROOM_A1, ROOM_B1],
            meta: { page: 1, pageSize: 100, total: 2, totalPages: 1 },
          });
        }
        if (parsed.pathname === '/api/v1/showtimes' && method === 'GET') {
          return jsonResponse({
            data: [...showtimes],
            meta: { page: 1, pageSize: 20, total: showtimes.length, totalPages: 1 },
          });
        }
        if (
          parsed.pathname === `/api/v1/showtimes/${SHOWTIME_DRAFT.id}/status` &&
          method === 'PATCH'
        ) {
          openAttempt += 1;
          if (openAttempt === 1) {
            return jsonResponse(
              {
                error: {
                  code: 'INVALID_STATE',
                  message: 'Chưa cấu hình đủ quy tắc giá cho định dạng 2D.',
                },
              },
              409,
            );
          }
          const { status } = JSON.parse(init.body);
          showtimes = showtimes.map((item) =>
            item.id === SHOWTIME_DRAFT.id ? { ...item, status } : item,
          );
          return jsonResponse({ data: showtimes[0] });
        }
        if (
          parsed.pathname === `/api/v1/showtimes/${SHOWTIME_ON_SALE.id}/status` &&
          method === 'PATCH'
        ) {
          cancelAttempt += 1;
          if (cancelAttempt === 1) {
            return jsonResponse(
              {
                error: {
                  code: 'INVALID_STATE',
                  message: 'Không thể hủy suất chiếu đã có vé bán ra.',
                },
              },
              409,
            );
          }
          const { status } = JSON.parse(init.body);
          showtimes = showtimes.map((item) =>
            item.id === SHOWTIME_ON_SALE.id ? { ...item, status } : item,
          );
          return jsonResponse({ data: showtimes[1] });
        }
        if (parsed.pathname === `/api/v1/showtimes/${SHOWTIME_DRAFT.id}` && method === 'DELETE') {
          deleteAttempt += 1;
          if (deleteAttempt === 1) {
            return jsonResponse(
              {
                error: {
                  code: 'INVALID_STATE',
                  message: 'Chỉ xóa được suất chiếu ở trạng thái nháp.',
                },
              },
              409,
            );
          }
          showtimes = showtimes.filter((item) => item.id !== SHOWTIME_DRAFT.id);
          return new Response(null, { status: 204 });
        }
        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    renderShowtimesPage();
    const table = await screen.findByRole('table', { name: 'Danh sách suất chiếu' });
    await within(table).findByText('Biên Giới Sao Hỏa');

    // 1. Delete draft: 409 keeps confirm dialog open, then 204 succeeds.
    await user.click(screen.getByRole('button', { name: /Xóa Biên Giới Sao Hỏa/i }));
    const deleteDialog = await screen.findByRole('alertdialog');
    await user.click(within(deleteDialog).getByRole('button', { name: 'Xóa suất chiếu' }));
    expect(
      await within(deleteDialog).findByText('Chỉ xóa được suất chiếu ở trạng thái nháp.'),
    ).toBeInTheDocument();

    // Cancel delete dialog so we can test Open Sale first, then test Cancel on_sale!
    await user.click(within(deleteDialog).getByRole('button', { name: 'Hủy' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());

    // 2. Open sale on draft: 409 missing price rules -> retry succeeds.
    await user.click(screen.getByRole('button', { name: /Mở bán Biên Giới Sao Hỏa/i }));
    const openDialog = await screen.findByRole('alertdialog');
    await user.click(within(openDialog).getByRole('button', { name: 'Mở bán ngay' }));
    expect(
      await within(openDialog).findByText('Chưa cấu hình đủ quy tắc giá cho định dạng 2D.'),
    ).toBeInTheDocument();

    await user.click(within(openDialog).getByRole('button', { name: 'Mở bán ngay' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(await screen.findByRole('status')).toHaveTextContent('Đã mở bán suất chiếu');

    // 3. Cancel on_sale showtime: 409 tickets sold -> retry succeeds.
    await user.click(screen.getByRole('button', { name: /Hủy suất Mùa Hè Trên Phố Cổ/i }));
    const cancelDialog = await screen.findByRole('alertdialog');
    await user.click(within(cancelDialog).getByRole('button', { name: 'Xác nhận hủy suất' }));
    expect(
      await within(cancelDialog).findByText('Không thể hủy suất chiếu đã có vé bán ra.'),
    ).toBeInTheDocument();

    await user.click(within(cancelDialog).getByRole('button', { name: 'Xác nhận hủy suất' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(await screen.findByRole('status')).toHaveTextContent('Đã hủy suất chiếu');

    // 4. Restore draft to verify 204 delete completion end-to-end.
    showtimes = [SHOWTIME_DRAFT];
    await user.click(screen.getByRole('button', { name: 'Nháp' }));
    await waitFor(() => {
      expect(screen.getByRole('button', { name: /Xóa Biên Giới Sao Hỏa/i })).toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: /Xóa Biên Giới Sao Hỏa/i }));
    const deleteDialog2 = await screen.findByRole('alertdialog');
    await user.click(within(deleteDialog2).getByRole('button', { name: 'Xóa suất chiếu' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(await screen.findByRole('status')).toHaveTextContent('Đã xóa suất chiếu nháp');
  });

  it('không PATCH startsAt khi suất nháp gốc có giây/mili-giây khác 0 mà phút hiển thị không đổi, và vẫn PATCH +07:00 khi đổi phút', async () => {
    const user = userEvent.setup();
    const showtimeWithSeconds = {
      ...SHOWTIME_DRAFT,
      id: '55555555-5555-4555-8555-555555555599',
      startsAt: '2026-12-27T12:30:45.678Z', // 19:30:45.678 VN
      endsAt: '2026-12-27T14:30:45.678Z',
    };
    let currentShowtime = showtimeWithSeconds;
    const patchBodies = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        const parsed = new URL(url, 'http://localhost');

        if (parsed.pathname === '/api/v1/movies') {
          return jsonResponse({
            data: [MOVIE_1],
            meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
          });
        }
        if (parsed.pathname === '/api/v1/cinemas') {
          return jsonResponse({
            data: [CINEMA_A],
            meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
          });
        }
        if (parsed.pathname === `/api/v1/cinemas/${CINEMA_A.id}/rooms`) {
          return jsonResponse({
            data: [ROOM_A1],
            meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
          });
        }
        if (parsed.pathname === '/api/v1/showtimes' && method === 'GET') {
          return jsonResponse({
            data: [currentShowtime],
            meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
          });
        }
        if (
          parsed.pathname === `/api/v1/showtimes/${showtimeWithSeconds.id}` &&
          method === 'PATCH'
        ) {
          const body = JSON.parse(init.body);
          patchBodies.push(body);
          currentShowtime = { ...currentShowtime, ...body };
          return jsonResponse({
            data: {
              ...currentShowtime,
              movie: { id: MOVIE_1.id, title: MOVIE_1.title },
            },
          });
        }
        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    renderShowtimesPage();
    const editBtn = await screen.findByRole('button', {
      name: 'Sửa Biên Giới Sao Hỏa (19:30 · 27/12/2026 · Lumia Quận 1 · Phòng 1 · 2D)',
    });
    await user.click(editBtn);

    const dialog = await screen.findByRole('dialog', { name: 'Chỉnh sửa suất chiếu nháp' });
    expect(within(dialog).getByLabelText(/Giờ bắt đầu/i)).toHaveValue('2026-12-27T19:30');
    await waitFor(() => {
      expect(within(dialog).getByLabelText(/Phòng chiếu/i)).toHaveValue(ROOM_A1.id);
    });

    // Submitting unchanged draft must be blocked as no-op even though original ISO had :45.678.
    await user.click(within(dialog).getByRole('button', { name: 'Lưu thay đổi' }));
    expect(await within(dialog).findByText('Chưa có thay đổi nào để lưu.')).toBeInTheDocument();
    expect(patchBodies).toHaveLength(0);

    // Changing only format must NOT send startsAt in PATCH.
    await user.selectOptions(within(dialog).getByLabelText(/Định dạng/i), '3D');
    await user.click(within(dialog).getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(patchBodies).toEqual([{ format: '3D' }]);

    // Re-open and explicitly change minute -> sends startsAt in +07:00.
    const editBtnAfterFormat = await screen.findByRole('button', {
      name: 'Sửa Biên Giới Sao Hỏa (19:30 · 27/12/2026 · Lumia Quận 1 · Phòng 1 · 3D)',
    });
    await user.click(editBtnAfterFormat);
    const dialog2 = await screen.findByRole('dialog', { name: 'Chỉnh sửa suất chiếu nháp' });
    await waitFor(() => {
      expect(within(dialog2).getByLabelText(/Phòng chiếu/i)).toHaveValue(ROOM_A1.id);
    });
    fireEvent.change(within(dialog2).getByLabelText(/Giờ bắt đầu/i), {
      target: { value: '2026-12-27T20:15' },
    });
    await user.click(within(dialog2).getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(patchBodies).toEqual([{ format: '3D' }, { startsAt: '2026-12-27T20:15:00+07:00' }]);
  });

  it('phân biệt rõ nhãn nút thao tác và hộp thoại xác nhận khi cùng phim/giờ ở hai phòng khác nhau, kể cả khi danh mục tra cứu lỗi', async () => {
    const user = userEvent.setup();
    const showtimeRoom1 = {
      ...SHOWTIME_DRAFT,
      id: '55555555-5555-4555-8555-555555555511',
      roomId: ROOM_A1.id,
      format: '2D',
    };
    const showtimeRoom2 = {
      ...SHOWTIME_DRAFT,
      id: '55555555-5555-4555-8555-555555555512',
      roomId: ROOM_A2.id,
      format: '2D',
    };

    let showtimes = [showtimeRoom1, showtimeRoom2];
    const mutations = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        const parsed = new URL(url, 'http://localhost');

        if (parsed.pathname === '/api/v1/movies') {
          return jsonResponse({
            data: [MOVIE_1],
            meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
          });
        }
        if (parsed.pathname === '/api/v1/cinemas') {
          return jsonResponse({
            data: [CINEMA_A],
            meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
          });
        }
        if (parsed.pathname === `/api/v1/cinemas/${CINEMA_A.id}/rooms`) {
          return jsonResponse({
            data: [ROOM_A1, ROOM_A2],
            meta: { page: 1, pageSize: 100, total: 2, totalPages: 1 },
          });
        }
        if (parsed.pathname === '/api/v1/showtimes' && method === 'GET') {
          return jsonResponse({
            data: [...showtimes],
            meta: { page: 1, pageSize: 20, total: showtimes.length, totalPages: 1 },
          });
        }
        if (parsed.pathname.endsWith('/status') && method === 'PATCH') {
          const id = parsed.pathname.split('/')[4];
          const body = JSON.parse(init.body);
          mutations.push({ method, id, body });
          showtimes = showtimes.map((item) =>
            item.id === id ? { ...item, status: body.status } : item,
          );
          return jsonResponse({ data: showtimes.find((item) => item.id === id) });
        }
        if (parsed.pathname.startsWith('/api/v1/showtimes/') && method === 'DELETE') {
          const id = parsed.pathname.split('/')[4];
          mutations.push({ method, id });
          showtimes = showtimes.filter((item) => item.id !== id);
          return new Response(null, { status: 204 });
        }
        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    const view1 = renderShowtimesPage();

    const labelRoom1 = 'Biên Giới Sao Hỏa (19:30 · 27/12/2026 · Lumia Quận 1 · Phòng 1 · 2D)';
    const labelRoom2 = 'Biên Giới Sao Hỏa (19:30 · 27/12/2026 · Lumia Quận 1 · Phòng 2 · 2D)';

    // Distinct action buttons for both rooms at the exact same movie/date/time/cinema/format.
    expect(await screen.findByRole('button', { name: `Mở bán ${labelRoom1}` })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Mở bán ${labelRoom2}` })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Sửa ${labelRoom1}` })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Sửa ${labelRoom2}` })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Hủy suất ${labelRoom1}` })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Hủy suất ${labelRoom2}` })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Xóa ${labelRoom1}` })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Xóa ${labelRoom2}` })).toBeInTheDocument();

    // Open sale specifically on Room 2 -> confirmation displays Room 2 and patches Room 2 ID.
    await user.click(screen.getByRole('button', { name: `Mở bán ${labelRoom2}` }));
    const openDialog = await screen.findByRole('alertdialog');
    expect(openDialog).toHaveTextContent(labelRoom2);
    expect(openDialog).not.toHaveTextContent('Phòng 1');
    await user.click(within(openDialog).getByRole('button', { name: 'Mở bán ngay' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());

    // Cancel specifically on Room 2 -> confirmation displays Room 2 and patches Room 2 ID.
    await user.click(screen.getByRole('button', { name: `Hủy suất ${labelRoom2}` }));
    const cancelDialog = await screen.findByRole('alertdialog');
    expect(cancelDialog).toHaveTextContent(labelRoom2);
    expect(cancelDialog).not.toHaveTextContent('Phòng 1');
    await user.click(within(cancelDialog).getByRole('button', { name: 'Xác nhận hủy suất' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());

    // Delete specifically on Room 1 -> confirmation displays Room 1 and deletes Room 1 ID.
    await user.click(screen.getByRole('button', { name: `Xóa ${labelRoom1}` }));
    const deleteDialog = await screen.findByRole('alertdialog');
    expect(deleteDialog).toHaveTextContent(labelRoom1);
    expect(deleteDialog).not.toHaveTextContent('Phòng 2');
    await user.click(within(deleteDialog).getByRole('button', { name: 'Xóa suất chiếu' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());

    expect(mutations).toEqual([
      { method: 'PATCH', id: showtimeRoom2.id, body: { status: 'on_sale' } },
      { method: 'PATCH', id: showtimeRoom2.id, body: { status: 'cancelled' } },
      { method: 'DELETE', id: showtimeRoom1.id },
    ]);

    view1.unmount();

    // Lookup endpoints fail (500): fallback distinguishing IDs still keep Room 1 & Room 2 unambiguous.
    let fallbackShowtimes = [showtimeRoom1, showtimeRoom2];
    const fallbackDeletes = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        const parsed = new URL(url, 'http://localhost');

        if (
          parsed.pathname === '/api/v1/movies' ||
          parsed.pathname === '/api/v1/cinemas' ||
          parsed.pathname.endsWith('/rooms')
        ) {
          return jsonResponse(
            { error: { code: 'INTERNAL_ERROR', message: 'Lỗi tải danh mục.' } },
            500,
          );
        }
        if (parsed.pathname === '/api/v1/showtimes' && method === 'GET') {
          return jsonResponse({
            data: [...fallbackShowtimes],
            meta: { page: 1, pageSize: 20, total: fallbackShowtimes.length, totalPages: 1 },
          });
        }
        if (parsed.pathname === `/api/v1/showtimes/${showtimeRoom2.id}` && method === 'DELETE') {
          fallbackDeletes.push(showtimeRoom2.id);
          fallbackShowtimes = fallbackShowtimes.filter((item) => item.id !== showtimeRoom2.id);
          return new Response(null, { status: 204 });
        }
        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    renderShowtimesPage();

    const fallbackLabel1 = `Phim ${MOVIE_1.id} (19:30 · 27/12/2026 · Cụm rạp ${CINEMA_A.id} · Phòng ${ROOM_A1.id} · 2D)`;
    const fallbackLabel2 = `Phim ${MOVIE_1.id} (19:30 · 27/12/2026 · Cụm rạp ${CINEMA_A.id} · Phòng ${ROOM_A2.id} · 2D)`;

    expect(
      await screen.findByRole('button', { name: `Xóa ${fallbackLabel1}` }),
    ).toBeInTheDocument();
    const deleteRoom2Btn = screen.getByRole('button', { name: `Xóa ${fallbackLabel2}` });
    await user.click(deleteRoom2Btn);

    const fallbackDialog = await screen.findByRole('alertdialog');
    expect(fallbackDialog).toHaveTextContent(fallbackLabel2);
    expect(fallbackDialog).not.toHaveTextContent(ROOM_A1.id);
    await user.click(within(fallbackDialog).getByRole('button', { name: 'Xóa suất chiếu' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(fallbackDeletes).toEqual([showtimeRoom2.id]);
  });
});
