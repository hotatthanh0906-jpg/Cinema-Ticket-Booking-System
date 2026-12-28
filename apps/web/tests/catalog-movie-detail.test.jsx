import { createElement } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/app/App.jsx';
import { routes } from '@/app/router.jsx';
import { createQueryClient } from '@/lib/query-client.js';
import {
  CINEMAS,
  MOVIES,
  ROOMS,
  createCatalogShowtimes,
} from '@/mocks/catalog/catalog-fixtures.js';
import { filterPublicShowtimes } from '@/features/catalog/showtime-filters.js';
import { getVietnamDateRange } from '@/features/catalog/catalog-utils.js';

const activeRouters = [];

function renderDetailRoute(path) {
  const queryClient = createQueryClient();
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  activeRouters.push(router);
  render(createElement(App, { router, queryClient }));
  return { router, queryClient };
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  for (const router of activeRouters.splice(0)) {
    router.dispose();
  }
  vi.unstubAllGlobals();
});

describe('Trang chi tiết phim và lịch chiếu (/movies/:movieId)', () => {
  it('hiển thị đầy đủ chi tiết, ẩn trailer không an toàn, hiện link chia sẻ và lọc lịch chiếu theo ngày/rạp/định dạng/khung giờ', async () => {
    const dates = getVietnamDateRange(7);
    const tomorrow = dates[1].date;
    const shows = createCatalogShowtimes(dates[0].date);
    const marsBase = MOVIES.find((movie) => movie.title === 'Biên Giới Sao Hỏa');
    const marsDetail = {
      ...marsBase,
      originalTitle: 'Mars Frontier',
      synopsis: 'Cuộc giải cứu nghẹt thở giữa cơn bão bụi trên sao Hỏa.',
      releaseDate: '2026-12-10',
      trailerUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    };

    fetch.mockImplementation((input) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === `/api/v1/movies/${marsDetail.id}`) {
        return Promise.resolve(Response.json({ data: marsDetail }));
      }
      if (url.pathname === '/api/v1/cinemas') {
        return Promise.resolve(
          Response.json({
            data: CINEMAS,
            meta: { page: 1, pageSize: 100, total: CINEMAS.length, totalPages: 1 },
          }),
        );
      }
      if (url.pathname === '/api/v1/showtimes') {
        const filtered = filterPublicShowtimes(
          shows,
          {
            movieId: url.searchParams.get('movieId'),
            cinemaId: url.searchParams.get('cinemaId'),
            date: url.searchParams.get('date'),
            format: url.searchParams.get('format'),
            timeFrom: url.searchParams.get('timeFrom'),
            timeTo: url.searchParams.get('timeTo'),
          },
          { rooms: ROOMS },
        );
        return Promise.resolve(
          Response.json({
            data: filtered,
            meta: {
              page: 1,
              pageSize: 100,
              total: filtered.length,
              totalPages: filtered.length ? 1 : 0,
            },
          }),
        );
      }
      return Promise.resolve(
        Response.json(
          { error: { code: 'NOT_FOUND', message: 'Không tìm thấy.' } },
          { status: 404 },
        ),
      );
    });

    renderDetailRoute(`/movies/${marsDetail.id}#showtimes`);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Biên Giới Sao Hỏa' }),
    ).toBeInTheDocument();
    expect(screen.getByText('Mars Frontier')).toBeInTheDocument();
    expect(screen.getByText('10/12/2026')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Xem trailer/i })).toHaveAttribute(
      'href',
      marsDetail.trailerUrl,
    );
    expect(screen.getByRole('link', { name: /Chia sẻ/i })).toHaveAttribute(
      'href',
      `/share/movies/${marsDetail.id}`,
    );

    // Date strip has 8 clickable VN dates (today + 7 days).
    const dateGroup = screen.getByRole('group', { name: 'Chọn ngày chiếu' });
    const dateButtons = dateGroup.querySelectorAll('button');
    expect(dateButtons).toHaveLength(8);

    // Switch to tomorrow to see grouped cinemas and showtime links.
    await act(async () => {
      fireEvent.click(dateButtons[1]);
    });

    expect(
      await screen.findByRole('heading', { level: 3, name: 'Cinema Quận 1' }),
    ).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 3, name: 'Cinema Cầu Giấy' })).toBeInTheDocument();

    // Filter by cinema + IMAX + inclusive time window 10:00..16:45.
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Cụm rạp'), { target: { value: CINEMAS[0].id } });
      fireEvent.click(screen.getByRole('button', { name: 'IMAX' }));
      fireEvent.change(screen.getByLabelText('Từ giờ (HH:mm)'), { target: { value: '10:00' } });
      fireEvent.change(screen.getByLabelText('Đến giờ (HH:mm)'), { target: { value: '16:45' } });
    });

    await waitFor(() => {
      expect(screen.queryByRole('heading', { level: 3, name: 'Cinema Cầu Giấy' })).toBeNull();
    });

    const expectedTomorrowImax = filterPublicShowtimes(
      shows,
      {
        movieId: marsDetail.id,
        cinemaId: CINEMAS[0].id,
        date: tomorrow,
        format: 'IMAX',
        timeFrom: '10:00',
        timeTo: '16:45',
      },
      { rooms: ROOMS },
    );
    expect(expectedTomorrowImax.length).toBeGreaterThan(0);

    const firstSeatLink = screen
      .getAllByRole('link')
      .find(
        (link) => link.getAttribute('href') === `/showtimes/${expectedTomorrowImax[0].id}/seats`,
      );
    expect(firstSeatLink).toBeDefined();

    // Invalid time window (timeFrom > timeTo) shows validation alert and blocks request.
    const callsBeforeInvalid = fetch.mock.calls.length;
    await act(async () => {
      fireEvent.change(screen.getByLabelText('Từ giờ (HH:mm)'), { target: { value: '20:00' } });
      fireEvent.change(screen.getByLabelText('Đến giờ (HH:mm)'), { target: { value: '10:00' } });
    });

    expect(screen.getByRole('alert')).toHaveTextContent(
      'Giờ kết thúc phải lớn hơn hoặc bằng giờ bắt đầu.',
    );
    expect(fetch.mock.calls.length).toBe(callsBeforeInvalid);
  });

  it('chặn URL trailer không an toàn (javascript:) và hiển thị thông báo cho phim sắp chiếu', async () => {
    const comingSoonMovie = {
      ...MOVIES.find((movie) => movie.status === 'coming_soon'),
      trailerUrl: 'javascript:alert(1)',
    };

    fetch.mockImplementation((input) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === `/api/v1/movies/${comingSoonMovie.id}`) {
        return Promise.resolve(Response.json({ data: comingSoonMovie }));
      }
      return Promise.resolve(
        Response.json({ data: [], meta: { page: 1, pageSize: 100, total: 0, totalPages: 0 } }),
      );
    });

    renderDetailRoute(`/movies/${comingSoonMovie.id}`);

    expect(
      await screen.findByRole('heading', { level: 1, name: comingSoonMovie.title }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /Xem trailer/i })).toBeNull();
    expect(
      screen.getByRole('heading', { level: 3, name: 'Phim sắp khởi chiếu' }),
    ).toBeInTheDocument();
  });

  it('xử lý mã phim không hợp lệ mà không gọi API', async () => {
    renderDetailRoute('/movies/khong-phai-uuid');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Liên kết phim không hợp lệ' }),
    ).toBeInTheDocument();
    expect(fetch).not.toHaveBeenCalled();
  });

  it('xử lý lỗi 404 khi không tìm thấy phim', async () => {
    const missingId = '20000000-0000-4000-8000-999999999999';
    fetch.mockResolvedValueOnce(
      Response.json(
        { error: { code: 'NOT_FOUND', message: 'Không tìm thấy phim.' } },
        { status: 404 },
      ),
    );
    renderDetailRoute(`/movies/${missingId}`);

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Không tìm thấy phim' }),
    ).toBeInTheDocument();
  });

  it('chỉ hiển thị suất on_sale còn ở tương lai và không gửi tham số status lên API', async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-20T05:00:00.000Z')); // 12:00 VN

    const marsMovie = MOVIES.find((movie) => movie.title === 'Biên Giới Sao Hỏa');
    const mixedShows = [
      {
        id: '50000000-2026-4120-8200-000001000001',
        movieId: marsMovie.id,
        roomId: ROOMS[0].id,
        cinemaId: CINEMAS[0].id,
        startsAt: '2026-12-20T04:30:00.000Z', // past on_sale (11:30 VN)
        endsAt: '2026-12-20T06:48:00.000Z',
        format: '2D',
        languageMode: 'subtitled',
        status: 'on_sale',
      },
      {
        id: '50000000-2026-4120-8200-000001000002',
        movieId: marsMovie.id,
        roomId: ROOMS[0].id,
        cinemaId: CINEMAS[0].id,
        startsAt: '2026-12-20T06:00:00.000Z', // future draft (13:00 VN)
        endsAt: '2026-12-20T08:18:00.000Z',
        format: '2D',
        languageMode: 'subtitled',
        status: 'draft',
      },
      {
        id: '50000000-2026-4120-8200-000001000003',
        movieId: marsMovie.id,
        roomId: ROOMS[0].id,
        cinemaId: CINEMAS[0].id,
        startsAt: '2026-12-20T07:00:00.000Z', // future cancelled (14:00 VN)
        endsAt: '2026-12-20T09:18:00.000Z',
        format: '2D',
        languageMode: 'subtitled',
        status: 'cancelled',
      },
      {
        id: '50000000-2026-4120-8200-000001000004',
        movieId: marsMovie.id,
        roomId: ROOMS[0].id,
        cinemaId: CINEMAS[0].id,
        startsAt: '2026-12-20T08:00:00.000Z', // future on_sale (15:00 VN) - ONLY bookable slot
        endsAt: '2026-12-20T10:18:00.000Z',
        format: 'IMAX',
        languageMode: 'subtitled',
        status: 'on_sale',
      },
    ];

    const showtimeUrls = [];
    fetch.mockImplementation((input) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === `/api/v1/movies/${marsMovie.id}`) {
        return Promise.resolve(Response.json({ data: marsMovie }));
      }
      if (url.pathname === '/api/v1/cinemas') {
        return Promise.resolve(
          Response.json({
            data: CINEMAS,
            meta: { page: 1, pageSize: 100, total: CINEMAS.length, totalPages: 1 },
          }),
        );
      }
      if (url.pathname === '/api/v1/showtimes') {
        showtimeUrls.push(url);
        return Promise.resolve(
          Response.json({
            data: mixedShows,
            meta: { page: 1, pageSize: 100, total: mixedShows.length, totalPages: 1 },
          }),
        );
      }
      return Promise.resolve(Response.json({ data: [] }));
    });

    renderDetailRoute(`/movies/${marsMovie.id}`);
    for (let i = 0; i < 5; i += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10);
      });
    }

    expect(showtimeUrls.length).toBeGreaterThan(0);
    expect(showtimeUrls.every((url) => !url.searchParams.has('status'))).toBe(true);

    const seatLinks = screen
      .getAllByRole('link')
      .filter((link) => link.getAttribute('href')?.startsWith('/showtimes/'));
    expect(seatLinks.map((link) => link.getAttribute('href'))).toEqual([
      '/showtimes/50000000-2026-4120-8200-000001000004/seats',
    ]);
  });

  it('tự động loại suất khi đến giờ chiếu, chuyển ngày lúc nửa đêm VN và làm mới khi lấy lại focus', async () => {
    vi.useFakeTimers();
    // 23:59:30 VN on 2026-12-20
    vi.setSystemTime(new Date('2026-12-20T16:59:30.000Z'));

    const marsMovie = MOVIES.find((movie) => movie.title === 'Biên Giới Sao Hỏa');
    const expiringShow = {
      id: '50000000-2026-4120-8200-000002000001',
      movieId: marsMovie.id,
      roomId: ROOMS[0].id,
      cinemaId: CINEMAS[0].id,
      startsAt: '2026-12-20T16:59:45.000Z', // starts in 15s (23:59 VN)
      endsAt: '2026-12-20T19:17:45.000Z',
      format: '2D',
      languageMode: 'subtitled',
      status: 'on_sale',
    };

    let showtimeFetchCount = 0;
    fetch.mockImplementation((input) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === `/api/v1/movies/${marsMovie.id}`) {
        return Promise.resolve(Response.json({ data: marsMovie }));
      }
      if (url.pathname === '/api/v1/cinemas') {
        return Promise.resolve(
          Response.json({
            data: CINEMAS,
            meta: { page: 1, pageSize: 100, total: CINEMAS.length, totalPages: 1 },
          }),
        );
      }
      if (url.pathname === '/api/v1/showtimes') {
        showtimeFetchCount += 1;
        const date = url.searchParams.get('date');
        const data = date === '2026-12-20' ? [expiringShow] : [];
        return Promise.resolve(
          Response.json({
            data,
            meta: { page: 1, pageSize: 100, total: data.length, totalPages: data.length ? 1 : 0 },
          }),
        );
      }
      return Promise.resolve(Response.json({ data: [] }));
    });

    const { router } = renderDetailRoute(`/movies/${marsMovie.id}?date=2026-12-20`);
    for (let i = 0; i < 5; i += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10);
      });
    }

    expect(screen.getByRole('link', { name: /23:59/i })).toHaveAttribute(
      'href',
      `/showtimes/${expiringShow.id}/seats`,
    );

    // 15 seconds pass -> startsAt arrives -> slot is automatically removed without manual rerender.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    expect(screen.queryByRole('link', { name: /23:59/i })).toBeNull();

    // 15 more seconds -> crosses VN midnight (2026-12-21 00:00 +07:00) -> date strip rolls over and expired date param is cleared.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(15_000);
    });
    const dateButtons = screen
      .getByRole('group', { name: 'Chọn ngày chiếu' })
      .querySelectorAll('button');
    expect(dateButtons[0]).toHaveTextContent('Hôm nay');
    expect(dateButtons[0]).toHaveTextContent('21/12');
    expect(new URLSearchParams(router.state.location.search).has('date')).toBe(false);

    // Window focus triggers fresh availability refetch.
    const callsBeforeFocus = showtimeFetchCount;
    await act(async () => {
      window.dispatchEvent(new Event('focus'));
      await vi.advanceTimersByTimeAsync(10);
    });
    expect(showtimeFetchCount).toBeGreaterThan(callsBeforeFocus);
  });

  it('không dựng tên rạp giả, không mở nút chọn ghế cho rạp chưa xác định và cho phép thử lại khi lỗi cụm rạp', async () => {
    const dates = getVietnamDateRange(7);
    const tomorrow = dates[1].date;
    const marsMovie = MOVIES.find((movie) => movie.title === 'Biên Giới Sao Hỏa');
    const knownSlot = {
      id: '50000000-2026-4121-8210-000003000001',
      movieId: marsMovie.id,
      roomId: ROOMS[0].id,
      cinemaId: CINEMAS[0].id,
      startsAt: `${tomorrow}T03:00:00.000Z`,
      endsAt: `${tomorrow}T05:18:00.000Z`,
      format: '2D',
      languageMode: 'subtitled',
      status: 'on_sale',
    };
    const unknownCinemaSlot = {
      id: '50000000-2026-4121-8210-000003000002',
      movieId: marsMovie.id,
      roomId: '40000000-0000-4000-8000-000000000099',
      cinemaId: '30000000-0000-4000-8000-000000000099',
      startsAt: `${tomorrow}T06:00:00.000Z`,
      endsAt: `${tomorrow}T08:18:00.000Z`,
      format: 'IMAX',
      languageMode: 'subtitled',
      status: 'on_sale',
    };

    let cinemaAttempt = 0;
    fetch.mockImplementation((input) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === `/api/v1/movies/${marsMovie.id}`) {
        return Promise.resolve(Response.json({ data: marsMovie }));
      }
      if (url.pathname === '/api/v1/cinemas') {
        cinemaAttempt += 1;
        if (cinemaAttempt === 1) {
          return Promise.resolve(
            Response.json(
              { error: { code: 'INTERNAL_ERROR', message: 'Lỗi tải cụm rạp.' } },
              { status: 500 },
            ),
          );
        }
        // Retry succeeds with only Cinema Quận 1 (missing the unknown cinema).
        return Promise.resolve(
          Response.json({
            data: [CINEMAS[0]],
            meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
          }),
        );
      }
      if (url.pathname === '/api/v1/showtimes') {
        return Promise.resolve(
          Response.json({
            data: [knownSlot, unknownCinemaSlot],
            meta: { page: 1, pageSize: 100, total: 2, totalPages: 1 },
          }),
        );
      }
      return Promise.resolve(Response.json({ data: [] }));
    });

    renderDetailRoute(`/movies/${marsMovie.id}?date=${tomorrow}`);

    // First load: cinemas 500 -> error retry shown, no fabricated name, no clickable slot links.
    const errorAlert = await screen.findByRole('alert');
    expect(errorAlert).toHaveTextContent('Lỗi tải cụm rạp.');
    expect(screen.queryByText('Cụm rạp Lumia')).toBeNull();
    expect(
      screen
        .queryAllByRole('link')
        .filter((link) => link.getAttribute('href')?.startsWith('/showtimes/')),
    ).toHaveLength(0);

    // Retry: Cinema Quận 1 slot renders safely; unknown cinema slot stays hidden with warning + retry.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    });

    expect(
      await screen.findByRole('heading', { level: 3, name: 'Cinema Quận 1' }),
    ).toBeInTheDocument();
    expect(screen.queryByText('Cụm rạp Lumia')).toBeNull();

    const visibleSeatLinks = screen
      .getAllByRole('link')
      .filter((link) => link.getAttribute('href')?.startsWith('/showtimes/'));
    expect(visibleSeatLinks.map((link) => link.getAttribute('href'))).toEqual([
      `/showtimes/${knownSlot.id}/seats`,
    ]);
    expect(screen.getByRole('alert')).toHaveTextContent('thiếu thông tin cụm rạp');
  });

  it('lưu bộ lọc lịch chiếu trên URL bằng replace, giữ tham số khác & hash và khôi phục khi quay lại từ trang chọn ghế', async () => {
    const originalScrollIntoView = Element.prototype.scrollIntoView;
    const scrollSpy = vi.fn();
    Element.prototype.scrollIntoView = scrollSpy;

    try {
      const dates = getVietnamDateRange(7);
      const tomorrow = dates[1].date;
      const shows = createCatalogShowtimes(dates[0].date);
      const marsMovie = MOVIES.find((movie) => movie.title === 'Biên Giới Sao Hỏa');

      fetch.mockImplementation((input) => {
        const url = new URL(String(input), 'http://localhost');
        if (url.pathname === `/api/v1/movies/${marsMovie.id}`) {
          return Promise.resolve(Response.json({ data: marsMovie }));
        }
        if (url.pathname === '/api/v1/cinemas') {
          return Promise.resolve(
            Response.json({
              data: CINEMAS,
              meta: { page: 1, pageSize: 100, total: CINEMAS.length, totalPages: 1 },
            }),
          );
        }
        if (url.pathname === '/api/v1/showtimes') {
          const filtered = filterPublicShowtimes(
            shows,
            {
              movieId: url.searchParams.get('movieId'),
              cinemaId: url.searchParams.get('cinemaId'),
              date: url.searchParams.get('date'),
              format: url.searchParams.get('format'),
              timeFrom: url.searchParams.get('timeFrom'),
              timeTo: url.searchParams.get('timeTo'),
            },
            { rooms: ROOMS },
          );
          return Promise.resolve(
            Response.json({
              data: filtered,
              meta: {
                page: 1,
                pageSize: 100,
                total: filtered.length,
                totalPages: filtered.length ? 1 : 0,
              },
            }),
          );
        }
        return Promise.resolve(Response.json({ data: [] }));
      });

      // Arrive with malformed filter values + unrelated query param + #showtimes hash.
      const { router } = renderDetailRoute(
        `/movies/${marsMovie.id}?utm=promo&date=invalid-date&cinemaId=bad&format=4DX&timeFrom=99:99#showtimes`,
      );

      await screen.findByRole('heading', { level: 1, name: 'Biên Giới Sao Hỏa' });
      expect(scrollSpy).toHaveBeenCalledTimes(1);

      const dateButtons = screen
        .getByRole('group', { name: 'Chọn ngày chiếu' })
        .querySelectorAll('button');

      // Apply all 5 filters including partial HH:mm typing first.
      await act(async () => {
        fireEvent.click(dateButtons[1]);
      });
      await screen.findByRole('heading', { level: 3, name: 'Cinema Quận 1' });

      await act(async () => {
        fireEvent.change(screen.getByLabelText('Cụm rạp'), { target: { value: CINEMAS[0].id } });
      });
      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'IMAX' }));
      });
      await act(async () => {
        fireEvent.change(screen.getByLabelText('Từ giờ (HH:mm)'), { target: { value: '10:' } });
      });

      // Partial HH:mm shows validation alert without writing invalid time to URL.
      expect(screen.getByRole('alert')).toBeInTheDocument();
      expect(new URLSearchParams(router.state.location.search).has('timeFrom')).toBe(false);

      await act(async () => {
        fireEvent.change(screen.getByLabelText('Từ giờ (HH:mm)'), { target: { value: '10:00' } });
      });
      await act(async () => {
        fireEvent.change(screen.getByLabelText('Đến giờ (HH:mm)'), { target: { value: '16:45' } });
      });

      // URL keeps unrelated param + hash, uses replace (no scroll jump).
      const params = new URLSearchParams(router.state.location.search);
      expect(params.get('utm')).toBe('promo');
      expect(params.get('date')).toBe(tomorrow);
      expect(params.get('cinemaId')).toBe(CINEMAS[0].id);
      expect(params.get('format')).toBe('IMAX');
      expect(params.get('timeFrom')).toBe('10:00');
      expect(params.get('timeTo')).toBe('16:45');
      expect(router.state.location.hash).toBe('#showtimes');
      expect(router.state.historyAction).toBe('REPLACE');
      expect(scrollSpy).toHaveBeenCalledTimes(1);

      // Click a showtime link to enter seat page, then navigate Back -> all filters restored.
      const seatLink = await waitFor(() => {
        const link = screen
          .getAllByRole('link')
          .find((item) => item.getAttribute('href')?.startsWith('/showtimes/'));
        expect(link).toBeDefined();
        return link;
      });

      await act(async () => {
        fireEvent.click(seatLink);
      });
      await screen.findByRole('heading', { level: 1, name: 'Chọn ghế' });

      await act(async () => {
        await router.navigate(-1);
      });

      await screen.findByRole('heading', { level: 1, name: 'Biên Giới Sao Hỏa' });
      expect(screen.getByLabelText('Cụm rạp')).toHaveValue(CINEMAS[0].id);
      expect(screen.getByRole('button', { name: 'IMAX' })).toHaveAttribute('aria-pressed', 'true');
      expect(screen.getByLabelText('Từ giờ (HH:mm)')).toHaveValue('10:00');
      expect(screen.getByLabelText('Đến giờ (HH:mm)')).toHaveValue('16:45');
      expect(router.state.location.hash).toBe('#showtimes');
    } finally {
      Element.prototype.scrollIntoView = originalScrollIntoView;
    }
  });
});
