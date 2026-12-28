import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/lib/query-client';
import { clearAccessToken, setAccessToken } from '@/lib/auth';
import { Component as ShowtimesPage } from '@/features/admin/showtimes/showtimes-page.jsx';
import { adminShowtimeKeys } from '@/features/admin/showtimes/showtime-admin-queries.js';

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
            data: [ROOM_A1, { ...ROOM_A2, status: 'active' }],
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
            data: [ROOM_A1, { ...ROOM_A2, status: 'active' }],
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

  it('vô hiệu hóa phòng ngừng hoạt động khi tạo suất, chặn gửi lựa chọn phòng cũ đã ngừng hoạt động và hiển thị rõ lỗi 409 INVALID_STATE từ backend', async () => {
    const user = userEvent.setup();
    let roomsCinemaA = [ROOM_A1, ROOM_A2];
    const roomBInactive = {
      id: 'bbbb2222-2222-4222-8222-222222222222',
      cinemaId: CINEMA_B.id,
      name: 'Phòng Bảo Trì',
      status: 'inactive',
    };
    let roomsCinemaB = [roomBInactive];
    const postBodies = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        const parsed = new URL(url, 'http://localhost');

        if (parsed.pathname === '/api/v1/movies' && method === 'GET') {
          return jsonResponse({
            data: [MOVIE_1],
            meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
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
            data: [...roomsCinemaA],
            meta: { page: 1, pageSize: 100, total: roomsCinemaA.length, totalPages: 1 },
          });
        }
        if (parsed.pathname === `/api/v1/cinemas/${CINEMA_B.id}/rooms` && method === 'GET') {
          return jsonResponse({
            data: [...roomsCinemaB],
            meta: { page: 1, pageSize: 100, total: roomsCinemaB.length, totalPages: 1 },
          });
        }
        if (parsed.pathname === '/api/v1/showtimes' && method === 'GET') {
          return jsonResponse({
            data: [],
            meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
          });
        }
        if (parsed.pathname === '/api/v1/showtimes' && method === 'POST') {
          postBodies.push(JSON.parse(init.body));
          return jsonResponse(
            {
              error: {
                code: 'INVALID_STATE',
                message: 'Không thể tạo suất chiếu cho phòng đang ngừng hoạt động.',
              },
            },
            409,
          );
        }
        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    const { queryClient } = renderShowtimesPage();
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Suất chiếu' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Thêm suất chiếu/i }));
    const dialog = await screen.findByRole('dialog', { name: 'Thêm suất chiếu mới' });

    // Select Cinema A: active room enabled, inactive room disabled with Vietnamese status label.
    await user.selectOptions(within(dialog).getByLabelText(/Cụm rạp/i), CINEMA_A.id);
    const activeOpt = await within(dialog).findByRole('option', { name: 'Phòng 1' });
    const inactiveOpt = within(dialog).getByRole('option', {
      name: 'Phòng 2 (Ngừng hoạt động)',
    });
    expect(activeOpt).not.toBeDisabled();
    expect(inactiveOpt).toBeDisabled();
    expect(
      within(dialog).getByText('Các phòng ngừng hoạt động đã bị vô hiệu hóa và không thể chọn.'),
    ).toBeInTheDocument();

    // Select active room A1, movie, and start time; then room A1 becomes inactive before submit.
    await user.selectOptions(within(dialog).getByLabelText(/Phòng chiếu/i), ROOM_A1.id);
    await user.selectOptions(within(dialog).getByLabelText(/Phim/i), MOVIE_1.id);
    fireEvent.change(within(dialog).getByLabelText(/Giờ bắt đầu/i), {
      target: { value: '2026-12-28T20:00' },
    });

    roomsCinemaA = [{ ...ROOM_A1, status: 'inactive' }, ROOM_A2];
    await act(async () => {
      await queryClient.invalidateQueries({
        queryKey: adminShowtimeKeys.cinemaRoomsLookup(CINEMA_A.id),
      });
    });

    expect(
      await within(dialog).findByRole('option', { name: 'Phòng 1 (Ngừng hoạt động)' }),
    ).toBeDisabled();
    expect(
      within(dialog).getByText(
        'Phòng "Phòng 1" hiện đang ngừng hoạt động và cụm rạp này chưa có phòng đang hoạt động nào khác.',
      ),
    ).toBeInTheDocument();

    // Submitting stale inactive selection is rejected client-side before POST.
    await user.click(within(dialog).getByRole('button', { name: 'Tạo suất chiếu nháp' }));
    expect(
      await within(dialog).findByText(
        'Không thể lưu suất chiếu với phòng "Phòng 1" vì phòng đang ngừng hoạt động. Vui lòng chọn phòng đang hoạt động.',
      ),
    ).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Phòng chiếu/i)).toHaveAttribute('aria-invalid', 'true');
    expect(postBodies).toHaveLength(0);

    // Cinema with only inactive rooms displays clear Vietnamese empty-active state.
    await user.selectOptions(within(dialog).getByLabelText(/Cụm rạp/i), CINEMA_B.id);
    expect(
      await within(dialog).findByRole('option', { name: 'Không có phòng đang hoạt động' }),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole('option', { name: 'Phòng Bảo Trì (Ngừng hoạt động)' }),
    ).toBeDisabled();
    expect(
      within(dialog).getByText(
        'Cụm rạp này hiện không có phòng đang hoạt động. Các phòng ngừng hoạt động không thể dùng để lập lịch suất chiếu.',
      ),
    ).toBeInTheDocument();

    // Backend race condition: room looks active in client cache, server returns 409 INVALID_STATE.
    roomsCinemaB = [ROOM_B1];
    await act(async () => {
      await queryClient.invalidateQueries({
        queryKey: adminShowtimeKeys.cinemaRoomsLookup(CINEMA_B.id),
      });
    });
    await within(dialog).findByRole('option', { name: 'Phòng IMAX' });
    await user.selectOptions(within(dialog).getByLabelText(/Phòng chiếu/i), ROOM_B1.id);

    await user.click(within(dialog).getByRole('button', { name: 'Tạo suất chiếu nháp' }));
    expect(
      await within(dialog).findByText('Không thể tạo suất chiếu cho phòng đang ngừng hoạt động.'),
    ).toBeInTheDocument();
    expect(postBodies).toHaveLength(1);
    expect(within(dialog).getByLabelText(/Giờ bắt đầu/i)).toHaveValue('2026-12-28T20:00');
  });

  it('chỉnh sửa suất nháp đang gán phòng ngừng hoạt động: hiển thị cảnh báo, chặn lưu khi chưa đổi phòng, cho phép chuyển sang phòng đang hoạt động và hiển thị 409 INVALID_STATE', async () => {
    const user = userEvent.setup();
    const draftOnInactiveRoom = {
      ...SHOWTIME_DRAFT,
      id: '55555555-5555-4555-8555-555555555588',
      roomId: ROOM_A2.id,
      cinemaId: CINEMA_A.id,
      format: '2D',
    };
    let showtimes = [draftOnInactiveRoom];
    const patchBodies = [];
    let patchAttempt = 0;
    let roomFetchCount = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        const parsed = new URL(url, 'http://localhost');

        if (parsed.pathname === '/api/v1/movies' && method === 'GET') {
          return jsonResponse({
            data: [MOVIE_1],
            meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
          });
        }
        if (parsed.pathname === '/api/v1/cinemas' && method === 'GET') {
          return jsonResponse({
            data: [CINEMA_A, CINEMA_B],
            meta: { page: 1, pageSize: 100, total: 2, totalPages: 1 },
          });
        }
        if (parsed.pathname === `/api/v1/cinemas/${CINEMA_A.id}/rooms` && method === 'GET') {
          roomFetchCount += 1;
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
        if (
          parsed.pathname === `/api/v1/showtimes/${draftOnInactiveRoom.id}` &&
          method === 'PATCH'
        ) {
          patchAttempt += 1;
          const body = JSON.parse(init.body);
          patchBodies.push(body);
          if (patchAttempt === 1) {
            return jsonResponse(
              {
                error: {
                  code: 'INVALID_STATE',
                  message: 'Phòng chiếu vừa ngừng hoạt động, không thể cập nhật suất chiếu.',
                },
              },
              409,
            );
          }
          showtimes = showtimes.map((item) =>
            item.id === draftOnInactiveRoom.id ? { ...item, ...body } : item,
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

    renderShowtimesPage();

    const editBtn = await screen.findByRole('button', {
      name: 'Sửa Biên Giới Sao Hỏa (19:30 · 27/12/2026 · Lumia Quận 1 · Phòng 2 · 2D)',
    });
    await user.click(editBtn);

    const dialog = await screen.findByRole('dialog', { name: 'Chỉnh sửa suất chiếu nháp' });
    const roomSelect = within(dialog).getByLabelText(/Phòng chiếu/i);
    await waitFor(() => expect(roomSelect).toHaveValue(ROOM_A2.id));

    expect(
      within(dialog).getByRole('option', { name: 'Phòng 2 (Ngừng hoạt động)' }),
    ).toBeDisabled();
    expect(within(dialog).getByRole('option', { name: 'Phòng 1' })).not.toBeDisabled();
    expect(
      within(dialog).getByText(
        'Phòng "Phòng 2" hiện đang ngừng hoạt động. Hãy chuyển sang phòng đang hoạt động khác.',
      ),
    ).toBeInTheDocument();

    // Unchanged submit on inactive room is rejected before PATCH.
    await user.click(within(dialog).getByRole('button', { name: 'Lưu thay đổi' }));
    expect(
      await within(dialog).findByText(
        'Không thể lưu suất chiếu với phòng "Phòng 2" vì phòng đang ngừng hoạt động. Vui lòng chọn phòng đang hoạt động.',
      ),
    ).toBeInTheDocument();
    expect(patchBodies).toHaveLength(0);

    // Editing another field while keeping inactive room is still rejected before PATCH.
    await user.selectOptions(within(dialog).getByLabelText(/Định dạng/i), '3D');
    await user.click(within(dialog).getByRole('button', { name: 'Lưu thay đổi' }));
    expect(
      await within(dialog).findByText(
        'Không thể lưu suất chiếu với phòng "Phòng 2" vì phòng đang ngừng hoạt động. Vui lòng chọn phòng đang hoạt động.',
      ),
    ).toBeInTheDocument();
    expect(patchBodies).toHaveLength(0);

    // Switch from inactive room A2 to active room A1 -> warning & room error clear.
    await user.selectOptions(roomSelect, ROOM_A1.id);
    expect(
      within(dialog).queryByText(
        'Không thể lưu suất chiếu với phòng "Phòng 2" vì phòng đang ngừng hoạt động. Vui lòng chọn phòng đang hoạt động.',
      ),
    ).toBeNull();
    expect(
      within(dialog).queryByText(
        'Phòng "Phòng 2" hiện đang ngừng hoạt động. Hãy chuyển sang phòng đang hoạt động khác.',
      ),
    ).toBeNull();

    // First PATCH returns 409 INVALID_STATE -> dialog stays open, shows error, refreshes room lookup without auto-retry.
    const roomFetchesBefore409 = roomFetchCount;
    const saveBtn = within(dialog).getByRole('button', { name: 'Lưu thay đổi' });
    await user.click(saveBtn);
    expect(
      await within(dialog).findByText(
        'Phòng chiếu vừa ngừng hoạt động, không thể cập nhật suất chiếu.',
      ),
    ).toBeInTheDocument();
    await waitFor(() => expect(roomFetchCount).toBeGreaterThan(roomFetchesBefore409));
    expect(patchBodies).toEqual([{ roomId: ROOM_A1.id, format: '3D' }]);

    // After room lookup finishes verifying ROOM_A1 is still active, manual retry succeeds cleanly.
    await waitFor(() => expect(saveBtn).toBeEnabled());
    await user.click(saveBtn);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(patchBodies).toEqual([
      { roomId: ROOM_A1.id, format: '3D' },
      { roomId: ROOM_A1.id, format: '3D' },
    ]);
    expect(await screen.findByRole('status')).toHaveTextContent('Đã cập nhật suất chiếu');
  });

  it('giữ phạm vi cụm rạp của manager khi xử lý phòng ngừng hoạt động (vô hiệu hóa Mở bán, tạo và chuyển phòng nháp sang phòng hoạt động)', async () => {
    const user = userEvent.setup();
    authState.current = {
      isAuthenticated: true,
      user: { id: 'mgr-1', role: 'manager', fullName: 'Quản lý Q1', cinemaId: CINEMA_A.id },
      isPending: false,
      recoveryError: false,
      error: null,
      refetch: vi.fn(),
    };

    const managerDraftInactiveRoom = {
      ...SHOWTIME_DRAFT,
      id: '55555555-5555-4555-8555-555555555577',
      roomId: ROOM_A2.id,
      cinemaId: CINEMA_A.id,
    };
    let showtimes = [managerDraftInactiveRoom];
    const requestedPaths = [];
    const patchBodies = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        const parsed = new URL(url, 'http://localhost');
        requestedPaths.push(`${method} ${parsed.pathname}`);

        if (parsed.pathname === '/api/v1/movies' && method === 'GET') {
          return jsonResponse({
            data: [MOVIE_1],
            meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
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
        if (parsed.pathname === '/api/v1/showtimes' && method === 'GET') {
          return jsonResponse({
            data: [...showtimes],
            meta: { page: 1, pageSize: 20, total: showtimes.length, totalPages: 1 },
          });
        }
        if (
          parsed.pathname === `/api/v1/showtimes/${managerDraftInactiveRoom.id}` &&
          method === 'PATCH'
        ) {
          const body = JSON.parse(init.body);
          patchBodies.push(body);
          showtimes = showtimes.map((item) =>
            item.id === managerDraftInactiveRoom.id ? { ...item, ...body } : item,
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

    renderShowtimesPage();

    const rowLabel = 'Biên Giới Sao Hỏa (19:30 · 27/12/2026 · Lumia Quận 1 · Phòng 2 · 2D)';

    // 1. Draft on known inactive room disables Mở bán with visible Vietnamese reason while keeping edit/cancel/delete.
    const openBtn = await screen.findByRole('button', { name: `Mở bán ${rowLabel}` });
    await waitFor(() => expect(openBtn).toBeDisabled());
    expect(screen.getByText('Không thể mở bán vì phòng đang ngừng hoạt động.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Sửa ${rowLabel}` })).toBeEnabled();
    expect(screen.getByRole('button', { name: `Hủy suất ${rowLabel}` })).toBeEnabled();
    expect(screen.getByRole('button', { name: `Xóa ${rowLabel}` })).toBeEnabled();
    expect(requestedPaths.some((entry) => entry.endsWith('/status'))).toBe(false);

    // 2. Create dialog preserves manager cinema lock & disables inactive room in manager's cinema.
    await user.click(screen.getByRole('button', { name: /Thêm suất chiếu/i }));
    const createDialog = await screen.findByRole('dialog', { name: 'Thêm suất chiếu mới' });
    expect(within(createDialog).getByLabelText(/Cụm rạp/i)).toBeDisabled();
    expect(within(createDialog).getByLabelText(/Cụm rạp/i)).toHaveValue(CINEMA_A.id);
    expect(
      await within(createDialog).findByRole('option', { name: 'Phòng 2 (Ngừng hoạt động)' }),
    ).toBeDisabled();
    expect(within(createDialog).getByRole('option', { name: 'Phòng 1' })).not.toBeDisabled();
    await user.click(within(createDialog).getByRole('button', { name: 'Hủy' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // 3. Edit dialog keeps manager cinema locked, rejects inactive room submit, and switches to active room A1.
    await user.click(screen.getByRole('button', { name: `Sửa ${rowLabel}` }));
    const editDialog = await screen.findByRole('dialog', { name: 'Chỉnh sửa suất chiếu nháp' });
    const cinemaSelect = within(editDialog).getByLabelText(/Cụm rạp/i);
    const roomSelect = within(editDialog).getByLabelText(/Phòng chiếu/i);
    expect(cinemaSelect).toBeDisabled();
    expect(cinemaSelect).toHaveValue(CINEMA_A.id);
    await waitFor(() => expect(roomSelect).toHaveValue(ROOM_A2.id));

    await user.click(within(editDialog).getByRole('button', { name: 'Lưu thay đổi' }));
    expect(
      await within(editDialog).findByText(
        'Không thể lưu suất chiếu với phòng "Phòng 2" vì phòng đang ngừng hoạt động. Vui lòng chọn phòng đang hoạt động.',
      ),
    ).toBeInTheDocument();
    expect(patchBodies).toHaveLength(0);

    await user.selectOptions(roomSelect, ROOM_A1.id);
    await user.click(within(editDialog).getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    expect(patchBodies).toEqual([{ roomId: ROOM_A1.id }]);
    expect(Object.hasOwn(patchBodies[0], 'cinemaId')).toBe(false);
    expect(requestedPaths.some((entry) => entry.includes(CINEMA_B.id))).toBe(false);
    const activeRowLabel = 'Biên Giới Sao Hỏa (19:30 · 27/12/2026 · Lumia Quận 1 · Phòng 1 · 2D)';
    expect(await screen.findByRole('button', { name: `Mở bán ${activeRowLabel}` })).toBeEnabled();
  });

  it('vô hiệu hóa nút Mở bán cho phòng ngừng hoạt động với lý do tiếng Việt, giữ Sửa/Hủy/Xóa và chặn xác nhận nếu phòng ngừng hoạt động khi hộp thoại đang mở', async () => {
    const user = userEvent.setup();
    const draftActive = {
      ...SHOWTIME_DRAFT,
      id: '55555555-5555-4555-8555-555555555561',
      roomId: ROOM_A1.id,
    };
    const draftInactive = {
      ...SHOWTIME_DRAFT,
      id: '55555555-5555-4555-8555-555555555562',
      roomId: ROOM_A2.id,
    };
    let roomsCinemaA = [ROOM_A1, ROOM_A2];
    let statusPatchCalls = 0;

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
            data: [...roomsCinemaA],
            meta: { page: 1, pageSize: 100, total: roomsCinemaA.length, totalPages: 1 },
          });
        }
        if (parsed.pathname === '/api/v1/showtimes' && method === 'GET') {
          return jsonResponse({
            data: [draftActive, draftInactive],
            meta: { page: 1, pageSize: 20, total: 2, totalPages: 1 },
          });
        }
        if (parsed.pathname.endsWith('/status') && method === 'PATCH') {
          statusPatchCalls += 1;
          return jsonResponse({ data: draftActive });
        }
        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    const { queryClient } = renderShowtimesPage();

    const activeLabel = 'Biên Giới Sao Hỏa (19:30 · 27/12/2026 · Lumia Quận 1 · Phòng 1 · 2D)';
    const inactiveLabel = 'Biên Giới Sao Hỏa (19:30 · 27/12/2026 · Lumia Quận 1 · Phòng 2 · 2D)';

    const inactiveOpenBtn = await screen.findByRole('button', { name: `Mở bán ${inactiveLabel}` });
    await waitFor(() => expect(inactiveOpenBtn).toBeDisabled());
    expect(screen.getByText('Không thể mở bán vì phòng đang ngừng hoạt động.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `Sửa ${inactiveLabel}` })).toBeEnabled();
    expect(screen.getByRole('button', { name: `Hủy suất ${inactiveLabel}` })).toBeEnabled();
    expect(screen.getByRole('button', { name: `Xóa ${inactiveLabel}` })).toBeEnabled();

    // Open confirmation dialog while Room 1 is active, then deactivate Room 1 while dialog is open.
    const activeOpenBtn = screen.getByRole('button', { name: `Mở bán ${activeLabel}` });
    expect(activeOpenBtn).toBeEnabled();
    await user.click(activeOpenBtn);

    const openDialog = await screen.findByRole('alertdialog');
    const confirmBtn = within(openDialog).getByRole('button', { name: 'Mở bán ngay' });
    expect(confirmBtn).toBeEnabled();

    roomsCinemaA = [{ ...ROOM_A1, status: 'inactive' }, ROOM_A2];
    await act(async () => {
      await queryClient.invalidateQueries({
        queryKey: adminShowtimeKeys.cinemaRoomsLookup(CINEMA_A.id),
      });
    });

    expect(
      await within(openDialog).findByText(
        'Không thể mở bán vì phòng "Phòng 1" hiện đang ngừng hoạt động.',
      ),
    ).toBeInTheDocument();
    expect(confirmBtn).toBeDisabled();
    expect(statusPatchCalls).toBe(0);
  });

  it('làm mới danh sách phòng khi nhận ApiError 409 INVALID_STATE cho tạo/sửa/mở bán mà không khớp thông báo tiếng Việt và không tự gửi lại mutation', async () => {
    const user = userEvent.setup();
    let roomsCinemaA = [ROOM_A1, ROOM_A2];
    let roomFetchCount = 0;
    let postCount = 0;
    let patchCount = 0;
    let openCount = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        const parsed = new URL(url, 'http://localhost');

        if (parsed.pathname === '/api/v1/movies' && method === 'GET') {
          return jsonResponse({
            data: [MOVIE_1],
            meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
          });
        }
        if (parsed.pathname === '/api/v1/cinemas' && method === 'GET') {
          return jsonResponse({
            data: [CINEMA_A],
            meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
          });
        }
        if (parsed.pathname === `/api/v1/cinemas/${CINEMA_A.id}/rooms` && method === 'GET') {
          roomFetchCount += 1;
          return jsonResponse({
            data: [...roomsCinemaA],
            meta: { page: 1, pageSize: 100, total: roomsCinemaA.length, totalPages: 1 },
          });
        }
        if (parsed.pathname === '/api/v1/showtimes' && method === 'GET') {
          return jsonResponse({
            data: [SHOWTIME_DRAFT],
            meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
          });
        }
        if (
          parsed.pathname === `/api/v1/showtimes/${SHOWTIME_DRAFT.id}/status` &&
          method === 'PATCH'
        ) {
          openCount += 1;
          roomsCinemaA = [{ ...ROOM_A1, status: 'inactive' }, ROOM_A2];
          return jsonResponse(
            { error: { code: 'INVALID_STATE', message: 'Conflict state.' } },
            409,
          );
        }
        if (parsed.pathname === '/api/v1/showtimes' && method === 'POST') {
          postCount += 1;
          roomsCinemaA = [{ ...ROOM_A1, status: 'inactive' }, ROOM_A2];
          return jsonResponse(
            { error: { code: 'INVALID_STATE', message: 'Conflict state.' } },
            409,
          );
        }
        if (parsed.pathname === `/api/v1/showtimes/${SHOWTIME_DRAFT.id}` && method === 'PATCH') {
          patchCount += 1;
          roomsCinemaA = [{ ...ROOM_A1, status: 'inactive' }, ROOM_A2];
          return jsonResponse(
            { error: { code: 'INVALID_STATE', message: 'Conflict state.' } },
            409,
          );
        }
        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    const { queryClient } = renderShowtimesPage();
    const rowLabel = 'Biên Giới Sao Hỏa (19:30 · 27/12/2026 · Lumia Quận 1 · Phòng 1 · 2D)';

    // 1. Open stale 409 INVALID_STATE refreshes room lookup & blocks confirm without retrying PATCH.
    const openBtn = await screen.findByRole('button', { name: `Mở bán ${rowLabel}` });
    await user.click(openBtn);
    const openDialog = await screen.findByRole('alertdialog');
    const fetchesBeforeOpen = roomFetchCount;
    await user.click(within(openDialog).getByRole('button', { name: 'Mở bán ngay' }));

    expect(await within(openDialog).findByText('Conflict state.')).toBeInTheDocument();
    await waitFor(() => expect(roomFetchCount).toBeGreaterThan(fetchesBeforeOpen));
    expect(
      await within(openDialog).findByText(
        'Không thể mở bán vì phòng "Phòng 1" hiện đang ngừng hoạt động.',
      ),
    ).toBeInTheDocument();
    expect(within(openDialog).getByRole('button', { name: 'Mở bán ngay' })).toBeDisabled();
    expect(openCount).toBe(1);
    await user.click(within(openDialog).getByRole('button', { name: 'Hủy' }));
    await waitFor(() => expect(screen.queryByRole('alertdialog')).toBeNull());
    expect(screen.getByRole('button', { name: `Mở bán ${rowLabel}` })).toBeDisabled();

    // 2. Create stale 409 INVALID_STATE refreshes room lookup without retrying POST.
    roomsCinemaA = [ROOM_A1, ROOM_A2];
    await act(async () => {
      await queryClient.invalidateQueries({
        queryKey: adminShowtimeKeys.cinemaRoomsLookup(CINEMA_A.id),
      });
    });

    await user.click(screen.getByRole('button', { name: /Thêm suất chiếu/i }));
    const createDialog = await screen.findByRole('dialog', { name: 'Thêm suất chiếu mới' });
    await user.selectOptions(within(createDialog).getByLabelText(/Cụm rạp/i), CINEMA_A.id);
    await within(createDialog).findByRole('option', { name: 'Phòng 1' });
    await user.selectOptions(within(createDialog).getByLabelText(/Phòng chiếu/i), ROOM_A1.id);
    await user.selectOptions(within(createDialog).getByLabelText(/Phim/i), MOVIE_1.id);
    fireEvent.change(within(createDialog).getByLabelText(/Giờ bắt đầu/i), {
      target: { value: '2026-12-28T20:00' },
    });

    const fetchesBeforeCreate = roomFetchCount;
    await user.click(within(createDialog).getByRole('button', { name: 'Tạo suất chiếu nháp' }));
    expect(await within(createDialog).findByText('Conflict state.')).toBeInTheDocument();
    await waitFor(() => expect(roomFetchCount).toBeGreaterThan(fetchesBeforeCreate));
    expect(
      await within(createDialog).findByRole('option', { name: 'Phòng 1 (Ngừng hoạt động)' }),
    ).toBeDisabled();
    expect(postCount).toBe(1);
    await user.click(within(createDialog).getByRole('button', { name: 'Hủy' }));
    await user.click(await within(createDialog).findByRole('button', { name: 'Bỏ thay đổi' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());

    // 3. Update stale 409 INVALID_STATE refreshes room lookup without retrying PATCH.
    roomsCinemaA = [ROOM_A1, ROOM_A2];
    await act(async () => {
      await queryClient.invalidateQueries({
        queryKey: adminShowtimeKeys.cinemaRoomsLookup(CINEMA_A.id),
      });
    });

    await user.click(screen.getByRole('button', { name: `Sửa ${rowLabel}` }));
    const editDialog = await screen.findByRole('dialog', { name: 'Chỉnh sửa suất chiếu nháp' });
    await waitFor(() => {
      expect(within(editDialog).getByLabelText(/Phòng chiếu/i)).toHaveValue(ROOM_A1.id);
    });
    await user.selectOptions(within(editDialog).getByLabelText(/Định dạng/i), '3D');

    const fetchesBeforeUpdate = roomFetchCount;
    await user.click(within(editDialog).getByRole('button', { name: 'Lưu thay đổi' }));
    expect(await within(editDialog).findByText('Conflict state.')).toBeInTheDocument();
    await waitFor(() => expect(roomFetchCount).toBeGreaterThan(fetchesBeforeUpdate));
    expect(
      await within(editDialog).findByRole('option', { name: 'Phòng 1 (Ngừng hoạt động)' }),
    ).toBeDisabled();
    expect(patchCount).toBe(1);
  });

  it('chặn lưu biểu mẫu khi truy vấn phòng đang tải lại hoặc lỗi kể cả khi có cache phòng ngừng hoạt động, chống gửi trùng và phục hồi sau khi thử lại', async () => {
    const user = userEvent.setup();
    const draftOnInactive = {
      ...SHOWTIME_DRAFT,
      id: '55555555-5555-4555-8555-555555555591',
      roomId: ROOM_A2.id,
    };
    let roomFetchAttempt = 0;
    let resolvePendingRooms;
    let resolvePatch;
    const patchBodies = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        const parsed = new URL(url, 'http://localhost');

        if (parsed.pathname === '/api/v1/movies' && method === 'GET') {
          return jsonResponse({
            data: [MOVIE_1],
            meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
          });
        }
        if (parsed.pathname === '/api/v1/cinemas' && method === 'GET') {
          return jsonResponse({
            data: [CINEMA_A],
            meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
          });
        }
        if (parsed.pathname === `/api/v1/cinemas/${CINEMA_A.id}/rooms` && method === 'GET') {
          roomFetchAttempt += 1;
          if (roomFetchAttempt === 2) {
            return new Promise((resolve) => {
              resolvePendingRooms = () =>
                resolve(
                  jsonResponse(
                    {
                      error: { code: 'INTERNAL_ERROR', message: 'Không thể tải danh sách phòng.' },
                    },
                    500,
                  ),
                );
            });
          }
          return jsonResponse({
            data: [ROOM_A1, ROOM_A2],
            meta: { page: 1, pageSize: 100, total: 2, totalPages: 1 },
          });
        }
        if (parsed.pathname === '/api/v1/showtimes' && method === 'GET') {
          return jsonResponse({
            data: [draftOnInactive],
            meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
          });
        }
        if (parsed.pathname === `/api/v1/showtimes/${draftOnInactive.id}` && method === 'PATCH') {
          const body = JSON.parse(init.body);
          patchBodies.push(body);
          return new Promise((resolve) => {
            resolvePatch = () =>
              resolve(
                jsonResponse({
                  data: {
                    ...draftOnInactive,
                    ...body,
                    movie: { id: MOVIE_1.id, title: MOVIE_1.title },
                  },
                }),
              );
          });
        }
        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    const { queryClient } = renderShowtimesPage();
    const editBtn = await screen.findByRole('button', {
      name: 'Sửa Biên Giới Sao Hỏa (19:30 · 27/12/2026 · Lumia Quận 1 · Phòng 2 · 2D)',
    });
    await user.click(editBtn);

    const dialog = await screen.findByRole('dialog', { name: 'Chỉnh sửa suất chiếu nháp' });
    const roomSelect = within(dialog).getByLabelText(/Phòng chiếu/i);
    await waitFor(() => expect(roomSelect).toHaveValue(ROOM_A2.id));

    // Change format so PATCH would have a diff if not blocked.
    await user.selectOptions(within(dialog).getByLabelText(/Định dạng/i), '3D');

    // Trigger refetch that stays pending first, then fails with 500 while cached inactive ROOM_A2 remains.
    void queryClient.invalidateQueries({
      queryKey: adminShowtimeKeys.cinemaRoomsLookup(CINEMA_A.id),
    });

    const saveBtn = within(dialog).getByRole('button', { name: 'Lưu thay đổi' });
    await waitFor(() => expect(saveBtn).toBeDisabled());
    expect(within(dialog).getByText('Đang xác minh danh sách phòng chiếu…')).toBeInTheDocument();

    const form = dialog.querySelector('form');
    fireEvent.submit(form);
    expect(
      await within(dialog).findByText(
        'Đang xác minh danh sách phòng chiếu. Vui lòng chờ trong giây lát rồi thử lại.',
      ),
    ).toBeInTheDocument();
    expect(patchBodies).toHaveLength(0);

    // Refetch fails with 500 while stale cached inactive ROOM_A2 is still in QueryClient.
    resolvePendingRooms();
    expect(await within(dialog).findByText('Không thể tải danh sách phòng.')).toBeInTheDocument();
    expect(saveBtn).toBeDisabled();
    expect(roomSelect).toBeDisabled();

    fireEvent.submit(form);
    expect(
      await within(dialog).findByText(
        'Không thể xác minh trạng thái phòng chiếu. Vui lòng tải lại danh sách phòng trước khi lưu.',
      ),
    ).toBeInTheDocument();
    expect(patchBodies).toHaveLength(0);

    // Click Retry -> recovers room lookup, keeps inactive guard, then switching to active room prevents double submit.
    await user.click(within(dialog).getByRole('button', { name: 'Thử lại' }));
    await waitFor(() => expect(roomSelect).toBeEnabled());
    expect(
      within(dialog).getByText(
        'Phòng "Phòng 2" hiện đang ngừng hoạt động. Hãy chuyển sang phòng đang hoạt động khác.',
      ),
    ).toBeInTheDocument();

    await user.click(saveBtn);
    expect(
      await within(dialog).findByText(
        'Không thể lưu suất chiếu với phòng "Phòng 2" vì phòng đang ngừng hoạt động. Vui lòng chọn phòng đang hoạt động.',
      ),
    ).toBeInTheDocument();
    expect(patchBodies).toHaveLength(0);

    await user.selectOptions(roomSelect, ROOM_A1.id);
    fireEvent.click(saveBtn);
    fireEvent.click(saveBtn);
    await waitFor(() => expect(patchBodies).toEqual([{ roomId: ROOM_A1.id, format: '3D' }]));
    expect(saveBtn).toBeDisabled();

    resolvePatch();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(patchBodies).toHaveLength(1);
  });
});
