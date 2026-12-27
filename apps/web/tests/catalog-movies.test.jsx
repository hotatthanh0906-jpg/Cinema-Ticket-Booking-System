import { createElement } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/app/App.jsx';
import { routes } from '@/app/router.jsx';
import { createQueryClient } from '@/lib/query-client.js';
import { GENRES, MOVIES } from '@/mocks/catalog/catalog-fixtures.js';
import { filterMovies, getMovieSuggestions } from '@/features/catalog/movie-filters.js';

const activeRouters = [];

function createCatalogFetchMock(moviePool = MOVIES) {
  return vi.fn((input) => {
    const url = new URL(String(input), 'http://localhost');
    if (url.pathname === '/api/v1/genres') {
      return Promise.resolve(
        Response.json({
          data: GENRES,
          meta: { page: 1, pageSize: 100, total: GENRES.length, totalPages: 1 },
        }),
      );
    }
    if (url.pathname === '/api/v1/search/suggestions') {
      const q = url.searchParams.get('q') ?? '';
      return Promise.resolve(Response.json({ data: getMovieSuggestions(moviePool, q) }));
    }
    if (url.pathname === '/api/v1/movies') {
      const result = filterMovies(moviePool, {
        q: url.searchParams.get('q') ?? undefined,
        genreId: url.searchParams.get('genreId') ?? undefined,
        status: url.searchParams.get('status') ?? undefined,
        sort: url.searchParams.get('sort') ?? undefined,
        page: Number(url.searchParams.get('page') ?? 1),
        pageSize: Number(url.searchParams.get('pageSize') ?? 12),
      });
      return Promise.resolve(Response.json(result));
    }
    const detailMatch = /^\/api\/v1\/movies\/([^/]+)$/.exec(url.pathname);
    if (detailMatch) {
      const movie = moviePool.find((item) => item.id === detailMatch[1]);
      if (movie) {
        return Promise.resolve(Response.json({ data: movie }));
      }
      return Promise.resolve(
        Response.json(
          { error: { code: 'NOT_FOUND', message: 'Không tìm thấy phim.' } },
          { status: 404 },
        ),
      );
    }
    if (url.pathname === '/api/v1/cinemas' || url.pathname === '/api/v1/showtimes') {
      return Promise.resolve(
        Response.json({ data: [], meta: { page: 1, pageSize: 100, total: 0, totalPages: 0 } }),
      );
    }
    return Promise.resolve(
      Response.json({ error: { code: 'NOT_FOUND', message: 'Không tìm thấy.' } }, { status: 404 }),
    );
  });
}

function renderMoviesRoute(initialEntry = '/movies') {
  const queryClient = createQueryClient();
  const router = createMemoryRouter(routes, { initialEntries: [initialEntry] });
  activeRouters.push(router);
  render(createElement(App, { router, queryClient }));
  return { router, queryClient };
}

beforeEach(() => {
  vi.stubGlobal('fetch', createCatalogFetchMock());
});

afterEach(() => {
  vi.useRealTimers();
  for (const router of activeRouters.splice(0)) {
    router.dispose();
  }
  vi.unstubAllGlobals();
});

describe('Trang danh sách phim (/movies)', () => {
  it('đồng bộ bộ lọc trạng thái, thể loại, sắp xếp với URL và tự đặt lại trang về 1', async () => {
    const manyMovies = Array.from({ length: 15 }, (_, index) => ({
      ...MOVIES[index % MOVIES.length],
      id: `20000000-0000-4000-8000-${String(index + 100).padStart(12, '0')}`,
      title: `Phim Mẫu ${String(index + 1).padStart(2, '0')}`,
      status: index < 14 ? 'now_showing' : 'coming_soon',
    }));
    vi.stubGlobal('fetch', createCatalogFetchMock(manyMovies));

    const { router } = renderMoviesRoute('/movies?page=2');

    await screen.findByRole('heading', { name: 'Phim Mẫu 13' });
    expect(screen.getByRole('button', { name: '2' })).toHaveAttribute('aria-current', 'page');

    // Switching genre resets page back to 1 and updates URL.
    const genreSelect = screen.getByLabelText('Thể loại');
    await waitFor(() => {
      expect(genreSelect.options.length).toBeGreaterThan(1);
    });

    await act(async () => {
      fireEvent.change(genreSelect, { target: { value: GENRES[0].id } });
    });

    await waitFor(() => {
      const params = new URLSearchParams(router.state.location.search);
      expect(params.get('genreId')).toBe(GENRES[0].id);
      expect(params.has('page')).toBe(false);
    });

    // Switching status & sort updates URL.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Sắp chiếu' }));
    });
    expect(new URLSearchParams(router.state.location.search).get('status')).toBe('coming_soon');

    await act(async () => {
      fireEvent.change(screen.getByLabelText('Sắp xếp'), { target: { value: 'title:asc' } });
    });
    expect(new URLSearchParams(router.state.location.search).get('sort')).toBe('title:asc');
  });

  it('debounce tìm kiếm 300ms, hiện gợi ý không dấu và điều hướng bằng bàn phím + Escape', async () => {
    const { router } = renderMoviesRoute('/movies');
    const searchInput = await screen.findByRole('combobox', { name: 'Tìm kiếm phim' });

    fireEvent.focus(searchInput);
    fireEvent.change(searchInput, { target: { value: 'dem truoc' } });

    // Wait for debounce (300ms) and suggestions query to resolve.
    const option = await screen.findByRole('option', { name: 'Đêm Trước Bình Minh' });
    expect(option).toBeInTheDocument();

    // Escape closes suggestions listbox.
    fireEvent.keyDown(searchInput, { key: 'Escape' });
    expect(screen.queryByRole('listbox')).toBeNull();

    // Reopen, navigate with ArrowDown + Enter to open movie detail page.
    fireEvent.focus(searchInput);
    await screen.findByRole('option', { name: 'Đêm Trước Bình Minh' });
    fireEvent.keyDown(searchInput, { key: 'ArrowDown' });
    fireEvent.keyDown(searchInput, { key: 'Enter' });

    const targetMovie = MOVIES.find((movie) => movie.title === 'Đêm Trước Bình Minh');
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/movies/${targetMovie.id}`);
    });
  });

  it('không bỏ sót lần nhập mới sau khi debounce rồi nhấn Enter và không ghi đè URL khi quay lại (Back)', async () => {
    vi.useFakeTimers();

    const { router } = renderMoviesRoute('/movies');
    for (let i = 0; i < 5; i += 1) {
      await act(async () => {
        await vi.advanceTimersByTimeAsync(0);
      });
    }

    const searchInput = screen.getByRole('combobox', { name: 'Tìm kiếm phim' });

    // Type "sao" and wait 300ms debounce to commit to URL.
    fireEvent.focus(searchInput);
    fireEvent.change(searchInput, { target: { value: 'sao' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(new URLSearchParams(router.state.location.search).get('q')).toBe('sao');

    // Press Enter with no highlighted suggestion (must not break subsequent debounce or add duplicate history).
    fireEvent.keyDown(searchInput, { key: 'Enter' });
    expect(new URLSearchParams(router.state.location.search).get('q')).toBe('sao');

    // Replace text with "mua" and wait 300ms: must commit "mua" (regression for skipNextDebounceRef bug).
    fireEvent.change(searchInput, { target: { value: 'mua' } });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(300);
    });
    expect(new URLSearchParams(router.state.location.search).get('q')).toBe('mua');

    // Start typing "tam", then navigate Back before 300ms: stale timer must NOT overwrite URL.
    fireEvent.change(searchInput, { target: { value: 'tam' } });
    await act(async () => {
      await router.navigate(-1);
    });
    await act(async () => {
      await vi.advanceTimersByTimeAsync(350);
    });
    expect(new URLSearchParams(router.state.location.search).get('q')).toBe('sao');
    expect(searchInput).toHaveValue('sao');

    // One more Back lands directly on initial empty search (proves Enter added no duplicate history entry).
    await act(async () => {
      await router.navigate(-1);
    });
    expect(router.state.location.search).toBe('');
    expect(searchInput).toHaveValue('');
  });

  it('hiển thị trạng thái rỗng khi không có phim khớp và cho phép xóa bộ lọc', async () => {
    const { router } = renderMoviesRoute('/movies?q=khong%20ton%20tai');

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Không tìm thấy phim phù hợp' }),
    ).toBeInTheDocument();

    const resetButtons = screen.getAllByRole('button', { name: 'Xóa bộ lọc' });
    await act(async () => {
      fireEvent.click(resetButtons[0]);
    });

    await waitFor(() => {
      expect(router.state.location.search).toBe('');
    });
    expect(await screen.findByRole('heading', { name: 'Biên Giới Sao Hỏa' })).toBeInTheDocument();
  });

  it('cho phép quay về trang đầu khi vượt quá số trang (kể cả không có bản ghi) và giới hạn số nút phân trang', async () => {
    fetch.mockImplementation((input) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === '/api/v1/genres') {
        return Promise.resolve(
          Response.json({
            data: GENRES,
            meta: { page: 1, pageSize: 100, total: GENRES.length, totalPages: 1 },
          }),
        );
      }
      if (url.pathname === '/api/v1/movies') {
        const page = Number(url.searchParams.get('page') ?? 1);
        if (page > 1) {
          return Promise.resolve(
            Response.json({
              data: [],
              meta: { page, pageSize: 12, total: 0, totalPages: 0 },
            }),
          );
        }
        return Promise.resolve(
          Response.json({
            data: MOVIES.slice(0, 12),
            meta: { page: 1, pageSize: 12, total: 600, totalPages: 50 },
          }),
        );
      }
      return Promise.resolve(Response.json({ data: [] }));
    });

    const { router } = renderMoviesRoute('/movies?page=9');

    const backToFirst = await screen.findByRole('button', { name: 'Về trang đầu' });
    await act(async () => {
      fireEvent.click(backToFirst);
    });

    await waitFor(() => {
      expect(new URLSearchParams(router.state.location.search).has('page')).toBe(false);
    });

    const nav = await screen.findByRole('navigation', { name: 'Phân trang danh sách phim' });
    const pageButtons = nav.querySelectorAll('button');
    // Bounded window + prev/next stays compact instead of rendering 50 page buttons.
    expect(pageButtons.length).toBeLessThanOrEqual(9);
    expect(screen.getByRole('button', { name: '50' })).toBeInTheDocument();
  });

  it('hiển thị lỗi và nút Thử lại khi API lỗi', async () => {
    let calls = 0;
    fetch.mockImplementation((input) => {
      const url = new URL(String(input), 'http://localhost');
      if (url.pathname === '/api/v1/genres') {
        return Promise.resolve(
          Response.json({
            data: GENRES,
            meta: { page: 1, pageSize: 100, total: GENRES.length, totalPages: 1 },
          }),
        );
      }
      if (url.pathname === '/api/v1/movies') {
        calls += 1;
        if (calls === 1) {
          return Promise.resolve(
            Response.json(
              { error: { code: 'INTERNAL_ERROR', message: 'Không thể kết nối danh mục phim.' } },
              { status: 500 },
            ),
          );
        }
        return Promise.resolve(Response.json(filterMovies(MOVIES)));
      }
      return Promise.resolve(Response.json({ data: [] }));
    });

    renderMoviesRoute('/movies');

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Không thể kết nối danh mục phim.');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    });

    expect(await screen.findByRole('heading', { name: 'Biên Giới Sao Hỏa' })).toBeInTheDocument();
  });
});
