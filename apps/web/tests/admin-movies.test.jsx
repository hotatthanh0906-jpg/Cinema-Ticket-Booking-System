import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/app/App';
import { routes } from '@/app/router';
import { createQueryClient } from '@/lib/query-client';
import { clearAccessToken, setAccessToken } from '@/lib/auth';
import {
  buildCreateMoviePayload,
  buildUpdateGenrePayload,
  buildUpdateMoviePayload,
  movieFormSchema,
} from '@/features/admin/movies/movie-admin-api.js';
import { Component as MoviesAdminPage } from '@/features/admin/movies/movies-page.jsx';

const GENRE_ACTION = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Hành động',
};

const GENRE_SCIFI = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Khoa học viễn tưởng',
};

const GENRE_COMEDY = {
  id: '33333333-3333-4333-8333-333333333333',
  name: 'Hài',
};

const MOVIE_SEED = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  title: 'Biên Giới Sao Hỏa',
  originalTitle: 'Mars Frontier',
  synopsis: 'Hành trình khám phá sao Hỏa đầy kịch tính.',
  durationMinutes: 138,
  ageRating: 'T13',
  status: 'now_showing',
  releaseDate: '2026-12-10',
  posterUrl: 'https://placehold.co/400x600/172033/ffffff?text=Bien+Gioi+Sao+Hoa',
  trailerUrl: 'https://www.youtube.com/watch?v=mars123',
  genres: [GENRE_ACTION, GENRE_SCIFI],
};

const MOVIE_CUSTOM = {
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  title: 'Bầu Trời Không Mây',
  originalTitle: null,
  synopsis: null,
  durationMinutes: 95,
  ageRating: 'P',
  status: 'coming_soon',
  releaseDate: null,
  posterUrl: 'https://cdn.example.com/posters/sky.jpg',
  trailerUrl: null,
  genres: [GENRE_COMEDY],
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderMoviesAdminPage(initialEntry = '/admin/movies') {
  const queryClient = createQueryClient();
  const router = createMemoryRouter([{ path: '/admin/movies', Component: MoviesAdminPage }], {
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
});

afterEach(() => {
  clearAccessToken();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Trang quản trị Phim (/admin/movies)', () => {
  it('tải danh sách phim, nạp đủ các trang thể loại, fallback poster tin cậy và lọc/sắp xếp/phân trang theo URL', async () => {
    const requestedUrls = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input) => {
        const url = typeof input === 'string' ? input : input.url;
        requestedUrls.push(url);
        const parsed = new URL(url, 'http://localhost');

        if (parsed.pathname === '/api/v1/genres') {
          const page = Number(parsed.searchParams.get('page') ?? '1');
          const pageSize = Number(parsed.searchParams.get('pageSize') ?? '20');
          if (page === 1) {
            return jsonResponse({
              data: [GENRE_ACTION, GENRE_SCIFI],
              meta: { page: 1, pageSize, total: 3, totalPages: 2 },
            });
          }
          return jsonResponse({
            data: [GENRE_COMEDY],
            meta: { page: 2, pageSize, total: 3, totalPages: 2 },
          });
        }

        if (parsed.pathname === '/api/v1/movies') {
          const page = Number(parsed.searchParams.get('page') ?? '1');
          const pageSize = Number(parsed.searchParams.get('pageSize') ?? '20');
          return jsonResponse({
            data: page === 2 ? [MOVIE_CUSTOM] : [MOVIE_SEED, MOVIE_CUSTOM],
            meta: { page, pageSize, total: 22, totalPages: 2 },
          });
        }

        throw new Error(`Unexpected GET ${url}`);
      }),
    );

    const { router } = renderMoviesAdminPage('/admin/movies');

    expect(await screen.findByRole('heading', { level: 1, name: 'Phim' })).toBeInTheDocument();
    expect(await screen.findByText('Biên Giới Sao Hỏa')).toBeInTheDocument();
    expect(screen.getByText('Mars Frontier')).toBeInTheDocument();
    expect(screen.getByText('138 phút')).toBeInTheDocument();
    expect(screen.getByText('10/12/2026')).toBeInTheDocument();

    // Seed poster with placehold.co uses sprite fallback; custom poster uses real img then falls back on error.
    const seedPoster = screen.getByRole('img', { name: 'Áp phích phim Biên Giới Sao Hỏa' });
    expect(seedPoster).toHaveAttribute('data-poster-source', 'sprite');

    const customPosterImg = screen.getByRole('img', { name: 'Áp phích phim Bầu Trời Không Mây' });
    expect(customPosterImg).toHaveAttribute('data-poster-source', 'image');
    fireEvent.error(customPosterImg);
    expect(screen.getByRole('img', { name: 'Áp phích phim Bầu Trời Không Mây' })).toHaveAttribute(
      'data-poster-source',
      'fallback',
    );

    // Dynamic genre select contains options from BOTH page 1 and page 2 of /genres.
    const genreSelect = screen.getByLabelText('Tất cả thể loại');
    await waitFor(() => {
      expect(within(genreSelect).getByRole('option', { name: 'Hài' })).toBeInTheDocument();
    });
    expect(requestedUrls).toContain('/api/v1/genres?page=1&pageSize=100');
    expect(requestedUrls).toContain('/api/v1/genres?page=2&pageSize=100');

    // Search, filter by genre (from page 2) & status, sort by title, and paginate.
    const searchBox = screen.getByRole('searchbox');
    fireEvent.change(searchBox, { target: { value: 'sao hoa' } });
    fireEvent.submit(searchBox.closest('form'));
    await waitFor(() => {
      expect(router.state.location.search).toContain('q=sao+hoa');
    });

    fireEvent.change(genreSelect, { target: { value: GENRE_COMEDY.id } });
    await waitFor(() => {
      expect(router.state.location.search).toContain(`genreId=${GENRE_COMEDY.id}`);
    });

    fireEvent.change(screen.getByLabelText('Tất cả trạng thái'), {
      target: { value: 'now_showing' },
    });
    await waitFor(() => {
      expect(router.state.location.search).toContain('status=now_showing');
    });

    const table = screen.getByRole('table', { name: 'Danh sách phim' });
    const titleHeader = within(table).getByRole('columnheader', { name: /Phim/i });
    fireEvent.click(within(titleHeader).getByRole('button'));
    await waitFor(() => {
      expect(router.state.location.search).toContain('sort=title%3Aasc');
    });
    await waitFor(() => {
      expect(
        requestedUrls.some(
          (url) =>
            url.startsWith('/api/v1/movies?') &&
            url.includes('sort=title%3Aasc') &&
            url.includes(`genreId=${GENRE_COMEDY.id}`) &&
            url.includes('status=now_showing') &&
            url.includes('q=sao+hoa'),
        ),
      ).toBe(true);
    });

    fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }));
    await waitFor(() => {
      expect(router.state.location.search).toContain('page=2');
    });
  });

  it('chuyển tab Phim / Thể loại qua URL, xóa tham số không liên quan và hỗ trợ nút Back trình duyệt', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input) => {
        const url = typeof input === 'string' ? input : input.url;
        const parsed = new URL(url, 'http://localhost');
        if (parsed.pathname === '/api/v1/genres') {
          const page = Number(parsed.searchParams.get('page') ?? '1');
          const pageSize = Number(parsed.searchParams.get('pageSize') ?? '20');
          return jsonResponse({
            data: page === 2 ? [GENRE_COMEDY] : [GENRE_ACTION, GENRE_SCIFI],
            meta: { page, pageSize, total: 21, totalPages: 2 },
          });
        }
        return jsonResponse({
          data: [MOVIE_SEED],
          meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
        });
      }),
    );

    const { router } = renderMoviesAdminPage(
      '/admin/movies?q=sao&status=now_showing&sort=title:asc&page=2',
    );
    await screen.findByText('Biên Giới Sao Hỏa');

    const genresTab = screen.getByRole('tab', { name: 'Thể loại' });
    await user.click(genresTab);

    expect(router.state.location.search).toBe('?tab=genres');
    expect(screen.getByRole('heading', { level: 1, name: 'Phim' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Thêm thể loại/i })).toBeInTheDocument();
    expect(await screen.findByText('Khoa học viễn tưởng')).toBeInTheDocument();
    // Genres endpoint has no search or sort controls.
    expect(screen.queryByRole('searchbox')).toBeNull();

    // Pagination on genres tab keeps tab=genres.
    fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }));
    await waitFor(() => {
      expect(router.state.location.search).toBe('?tab=genres&page=2');
    });
    expect(await screen.findByText('Hài')).toBeInTheDocument();

    // Browser Back returns to genres page 1, then back to movies tab with previous filters.
    await act(async () => {
      await router.navigate(-1);
    });
    expect(router.state.location.search).toBe('?tab=genres');

    await act(async () => {
      await router.navigate(-1);
    });
    expect(router.state.location.search).toBe('?q=sao&status=now_showing&sort=title:asc&page=2');
    expect(screen.getByRole('tab', { name: 'Phim' })).toHaveAttribute('aria-selected', 'true');
  });

  it('tạo phim mới với validation Zod dùng chung, chống gửi trùng, giữ form khi lỗi 409/422, cảnh báo chưa lưu và vô hiệu hóa cache', async () => {
    const user = userEvent.setup();
    const movies = [MOVIE_SEED];
    const postBodies = [];
    let postAttempt = 0;
    let resolveDeferred;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        const parsed = new URL(url, 'http://localhost');

        if (parsed.pathname === '/api/v1/genres' && method === 'GET') {
          return jsonResponse({
            data: [GENRE_ACTION, GENRE_SCIFI],
            meta: { page: 1, pageSize: 100, total: 2, totalPages: 1 },
          });
        }
        if (parsed.pathname === '/api/v1/movies' && method === 'GET') {
          return jsonResponse({
            data: [...movies],
            meta: { page: 1, pageSize: 20, total: movies.length, totalPages: 1 },
          });
        }
        if (parsed.pathname === '/api/v1/movies' && method === 'POST') {
          postAttempt += 1;
          const body = JSON.parse(init.body);
          if (postAttempt === 1) {
            return new Promise((resolve) => {
              resolveDeferred = () =>
                resolve(
                  jsonResponse(
                    {
                      error: {
                        code: 'VALIDATION_ERROR',
                        message: 'Danh sách thể loại không hợp lệ.',
                        details: [{ field: 'body.genreIds.0', message: 'Thể loại không tồn tại.' }],
                      },
                    },
                    422,
                  ),
                );
            });
          }
          postBodies.push(body);
          const created = {
            id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
            ...body,
            originalTitle: body.originalTitle ?? null,
            synopsis: body.synopsis ?? null,
            releaseDate: body.releaseDate ?? null,
            posterUrl: body.posterUrl ?? null,
            trailerUrl: body.trailerUrl ?? null,
            genres: [GENRE_ACTION],
          };
          movies.push(created);
          return jsonResponse({ data: created }, 201);
        }
        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    const { queryClient } = renderMoviesAdminPage('/admin/movies');
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    await screen.findByText('Biên Giới Sao Hỏa');

    await user.click(screen.getByRole('button', { name: /Thêm phim/i }));
    const dialog = await screen.findByRole('dialog', { name: 'Thêm phim mới' });

    // Empty submit triggers shared Zod errors.
    await user.click(within(dialog).getByRole('button', { name: 'Tạo phim' }));
    expect(await within(dialog).findByText('Tên phim không được để trống.')).toBeInTheDocument();
    expect(within(dialog).getByText('Thời lượng phim không được để trống.')).toBeInTheDocument();
    expect(within(dialog).getByText('Phim phải có ít nhất một thể loại.')).toBeInTheDocument();

    // Fill fields and select a genre.
    const titleInput = within(dialog).getByLabelText(/Tên phim/i);
    await user.type(titleInput, '  Đêm Mưa Thành Phố  ');
    await user.type(within(dialog).getByLabelText(/Thời lượng/i), '118');
    await user.selectOptions(within(dialog).getByLabelText(/Phân loại tuổi/i), 'T16');
    await user.selectOptions(within(dialog).getByLabelText(/Trạng thái/i), 'now_showing');
    await user.click(within(dialog).getByRole('checkbox', { name: 'Hành động' }));
    await user.type(within(dialog).getByLabelText(/Đường dẫn áp phích/i), '/posters/dem-mua.webp');

    // Double-click submits once while disabled.
    const submitBtn = within(dialog).getByRole('button', { name: 'Tạo phim' });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);
    await waitFor(() => {
      expect(postAttempt).toBe(1);
    });
    expect(submitBtn).toBeDisabled();

    // 422 maps genreIds.0 error and retains input values.
    resolveDeferred();
    expect(await within(dialog).findByText('Thể loại không tồn tại.')).toBeInTheDocument();
    expect(titleInput).toHaveValue('  Đêm Mưa Thành Phố  ');

    // Dirty close triggers warning; stay keeps values.
    await user.click(within(dialog).getByRole('button', { name: 'Hủy' }));
    expect(
      within(dialog).getByText('Bạn có thay đổi chưa lưu. Bạn có chắc muốn đóng biểu mẫu không?'),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Tiếp tục sửa' }));

    // Retry succeeds and invalidates both ['admin', 'catalog'] and ['catalog'].
    await user.click(within(dialog).getByRole('button', { name: 'Tạo phim' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    expect(postBodies).toEqual([
      {
        title: 'Đêm Mưa Thành Phố',
        durationMinutes: 118,
        ageRating: 'T16',
        status: 'now_showing',
        genreIds: [GENRE_ACTION.id],
        posterUrl: '/posters/dem-mua.webp',
      },
    ]);
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['admin', 'catalog'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['catalog'] });
    expect(await screen.findByRole('status')).toHaveTextContent('Đã tạo phim "Đêm Mưa Thành Phố".');
  });

  it('sửa phim gửi PATCH tối giản (xóa trống trường tùy chọn bằng null), xử lý 409 khi đổi thời lượng và xóa phim 409/204', async () => {
    const user = userEvent.setup();
    let movies = [MOVIE_SEED];
    const patchBodies = [];
    let deleteAttempt = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        const parsed = new URL(url, 'http://localhost');

        if (parsed.pathname === '/api/v1/genres' && method === 'GET') {
          return jsonResponse({
            data: [GENRE_ACTION, GENRE_SCIFI],
            meta: { page: 1, pageSize: 100, total: 2, totalPages: 1 },
          });
        }
        if (parsed.pathname === '/api/v1/movies' && method === 'GET') {
          return jsonResponse({
            data: [...movies],
            meta: { page: 1, pageSize: 20, total: movies.length, totalPages: 1 },
          });
        }
        if (parsed.pathname === `/api/v1/movies/${MOVIE_SEED.id}` && method === 'PATCH') {
          const body = JSON.parse(init.body);
          patchBodies.push(body);
          if (body.durationMinutes !== undefined) {
            return jsonResponse(
              {
                error: {
                  code: 'INVALID_STATE',
                  message: 'Không thể đổi thời lượng phim đã có suất chiếu.',
                },
              },
              409,
            );
          }
          movies = movies.map((item) => (item.id === MOVIE_SEED.id ? { ...item, ...body } : item));
          return jsonResponse({ data: movies[0] });
        }
        if (parsed.pathname === `/api/v1/movies/${MOVIE_SEED.id}` && method === 'DELETE') {
          deleteAttempt += 1;
          if (deleteAttempt === 1) {
            return jsonResponse(
              {
                error: {
                  code: 'INVALID_STATE',
                  message: 'Không thể xóa phim đã có suất chiếu.',
                },
              },
              409,
            );
          }
          movies = [];
          return new Response(null, { status: 204 });
        }
        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    renderMoviesAdminPage('/admin/movies');
    await screen.findByText('Biên Giới Sao Hỏa');

    await user.click(screen.getByRole('button', { name: 'Sửa phim Biên Giới Sao Hỏa' }));
    const editDialog = await screen.findByRole('dialog', { name: 'Chỉnh sửa phim' });

    // No-op submit avoided.
    await user.click(within(editDialog).getByRole('button', { name: 'Lưu thay đổi' }));
    expect(await within(editDialog).findByText('Chưa có thay đổi nào để lưu.')).toBeInTheDocument();
    expect(patchBodies).toHaveLength(0);

    // Duration change returns 409 and keeps dialog open.
    const durationInput = within(editDialog).getByLabelText(/Thời lượng/i);
    await user.clear(durationInput);
    await user.type(durationInput, '150');
    await user.click(within(editDialog).getByRole('button', { name: 'Lưu thay đổi' }));
    expect(
      await within(editDialog).findByText('Không thể đổi thời lượng phim đã có suất chiếu.'),
    ).toBeInTheDocument();

    // Restore original duration, clear optional originalTitle & trailerUrl -> sends explicit null only for cleared fields.
    await user.clear(durationInput);
    await user.type(durationInput, '138');
    await user.clear(within(editDialog).getByLabelText(/Tên gốc/i));
    await user.clear(within(editDialog).getByLabelText(/Đường dẫn trailer/i));
    await user.click(within(editDialog).getByRole('button', { name: 'Lưu thay đổi' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(patchBodies[1]).toEqual({
      originalTitle: null,
      trailerUrl: null,
    });

    // Delete movie: 409 conflict stays open, retry 204 succeeds.
    await user.click(screen.getByRole('button', { name: 'Xóa phim Biên Giới Sao Hỏa' }));
    const confirmDialog = await screen.findByRole('alertdialog');
    await user.click(within(confirmDialog).getByRole('button', { name: 'Xóa phim' }));
    expect(
      await within(confirmDialog).findByText('Không thể xóa phim đã có suất chiếu.'),
    ).toBeInTheDocument();

    await user.click(within(confirmDialog).getByRole('button', { name: 'Xóa phim' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expect(await screen.findByRole('status')).toHaveTextContent('Đã xóa phim "Biên Giới Sao Hỏa".');
  });

  it('CRUD đầy đủ tab Thể loại (tạo, sửa, 409 trùng tên, 409 đang dùng khi xóa và 204)', async () => {
    const user = userEvent.setup();
    let genres = [GENRE_ACTION];
    let createAttempt = 0;
    let deleteAttempt = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        const parsed = new URL(url, 'http://localhost');

        if (parsed.pathname === '/api/v1/genres' && method === 'GET') {
          return jsonResponse({
            data: [...genres],
            meta: { page: 1, pageSize: 20, total: genres.length, totalPages: 1 },
          });
        }
        if (parsed.pathname === '/api/v1/genres' && method === 'POST') {
          createAttempt += 1;
          const body = JSON.parse(init.body);
          if (createAttempt === 1) {
            return jsonResponse(
              { error: { code: 'INVALID_STATE', message: 'Tên thể loại đã tồn tại.' } },
              409,
            );
          }
          const created = { id: GENRE_COMEDY.id, name: body.name };
          genres = [...genres, created];
          return jsonResponse({ data: created }, 201);
        }
        if (parsed.pathname === `/api/v1/genres/${GENRE_ACTION.id}` && method === 'PATCH') {
          const body = JSON.parse(init.body);
          genres = genres.map((item) =>
            item.id === GENRE_ACTION.id ? { ...item, name: body.name } : item,
          );
          return jsonResponse({ data: genres[0] });
        }
        if (parsed.pathname === `/api/v1/genres/${GENRE_COMEDY.id}` && method === 'DELETE') {
          deleteAttempt += 1;
          if (deleteAttempt === 1) {
            return jsonResponse(
              {
                error: {
                  code: 'INVALID_STATE',
                  message: 'Không thể xóa thể loại đang được phim sử dụng.',
                },
              },
              409,
            );
          }
          genres = genres.filter((item) => item.id !== GENRE_COMEDY.id);
          return new Response(null, { status: 204 });
        }
        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    const { queryClient } = renderMoviesAdminPage('/admin/movies?tab=genres');
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    await screen.findByText('Hành động');

    // Create genre -> 409 duplicate keeps input -> retry succeeds.
    await user.click(screen.getByRole('button', { name: /Thêm thể loại/i }));
    const createDialog = await screen.findByRole('dialog', { name: 'Thêm thể loại' });
    const nameInput = within(createDialog).getByLabelText(/Tên thể loại/i);
    await user.type(nameInput, 'Hành động');
    await user.click(within(createDialog).getByRole('button', { name: 'Tạo thể loại' }));
    expect(await within(createDialog).findByText('Tên thể loại đã tồn tại.')).toBeInTheDocument();
    expect(nameInput).toHaveValue('Hành động');

    await user.clear(nameInput);
    await user.type(nameInput, 'Hài');
    await user.click(within(createDialog).getByRole('button', { name: 'Tạo thể loại' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(await screen.findByText('Hài')).toBeInTheDocument();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['admin', 'catalog'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['catalog'] });

    // Edit genre.
    await user.click(screen.getByRole('button', { name: 'Sửa thể loại Hành động' }));
    const editDialog = await screen.findByRole('dialog', { name: 'Chỉnh sửa thể loại' });
    const editInput = within(editDialog).getByLabelText(/Tên thể loại/i);
    await user.clear(editInput);
    await user.type(editInput, 'Phiêu lưu');
    await user.click(within(editDialog).getByRole('button', { name: 'Lưu thay đổi' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(await screen.findByText('Phiêu lưu')).toBeInTheDocument();

    // Delete genre: 409 conflict then 204 success.
    await user.click(screen.getByRole('button', { name: 'Xóa thể loại Hài' }));
    const confirmDialog = await screen.findByRole('alertdialog');
    await user.click(within(confirmDialog).getByRole('button', { name: 'Xóa thể loại' }));
    expect(
      await within(confirmDialog).findByText('Không thể xóa thể loại đang được phim sử dụng.'),
    ).toBeInTheDocument();

    await user.click(within(confirmDialog).getByRole('button', { name: 'Xóa thể loại' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expect(await screen.findByRole('status')).toHaveTextContent('Đã xóa thể loại "Hài".');
  });

  it('kiểm tra trực tiếp schema và payload builder cho phim và thể loại', () => {
    const parsedCreate = movieFormSchema.parse({
      title: '  Phim Thử  ',
      durationMinutes: '105',
      ageRating: 'T13',
      status: 'coming_soon',
      genreIds: [GENRE_ACTION.id.toUpperCase()],
      originalTitle: '   ',
      synopsis: '',
      releaseDate: '2026-12-30',
      posterUrl: '/posters/demo.jpg',
      trailerUrl: 'https://youtu.be/abc',
    });

    expect(buildCreateMoviePayload(parsedCreate)).toEqual({
      title: 'Phim Thử',
      durationMinutes: 105,
      ageRating: 'T13',
      status: 'coming_soon',
      genreIds: [GENRE_ACTION.id],
      releaseDate: '2026-12-30',
      posterUrl: '/posters/demo.jpg',
      trailerUrl: 'https://youtu.be/abc',
    });

    expect(
      buildUpdateMoviePayload(
        {
          title: MOVIE_SEED.title,
          durationMinutes: MOVIE_SEED.durationMinutes,
          ageRating: MOVIE_SEED.ageRating,
          status: MOVIE_SEED.status,
          genreIds: [GENRE_SCIFI.id, GENRE_ACTION.id],
          originalTitle: MOVIE_SEED.originalTitle,
          synopsis: MOVIE_SEED.synopsis,
          releaseDate: MOVIE_SEED.releaseDate,
          posterUrl: MOVIE_SEED.posterUrl,
          trailerUrl: MOVIE_SEED.trailerUrl,
        },
        MOVIE_SEED,
      ),
    ).toBeNull();

    expect(
      buildUpdateMoviePayload(
        {
          title: MOVIE_SEED.title,
          durationMinutes: MOVIE_SEED.durationMinutes,
          ageRating: MOVIE_SEED.ageRating,
          status: 'ended',
          genreIds: [GENRE_ACTION.id],
          originalTitle: '',
          synopsis: MOVIE_SEED.synopsis,
          releaseDate: '',
          posterUrl: MOVIE_SEED.posterUrl,
          trailerUrl: MOVIE_SEED.trailerUrl,
        },
        MOVIE_SEED,
      ),
    ).toEqual({
      status: 'ended',
      genreIds: [GENRE_ACTION.id],
      originalTitle: null,
      releaseDate: null,
    });

    expect(buildUpdateGenrePayload({ name: '  Hành động ' }, GENRE_ACTION)).toBeNull();
    expect(buildUpdateGenrePayload({ name: '  Tâm lý ' }, GENRE_ACTION)).toEqual({
      name: 'Tâm lý',
    });
  });

  it('router gắn lazy cho movies/showtimes/pricing và giữ guard admin-only trên /admin/movies', async () => {
    const adminRoot = routes.find((route) => route.id === 'admin');
    const findRoute = (path) =>
      adminRoot.children.flatMap((child) => child.children ?? []).find((r) => r.path === path);

    expect(typeof findRoute('movies')?.lazy).toBe('function');
    expect(typeof findRoute('showtimes')?.lazy).toBe('function');
    expect(typeof findRoute('pricing')?.lazy).toBe('function');

    // Admin can open /admin/movies and sees H1 "Phim".
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input) => {
        const url = typeof input === 'string' ? input : input.url;
        const parsed = new URL(url, 'http://localhost');
        if (parsed.pathname === '/api/v1/users/me') {
          return jsonResponse({
            data: {
              id: '99999999-9999-4999-8999-999999999999',
              email: 'admin@example.test',
              fullName: 'Quản trị viên',
              phone: null,
              role: 'admin',
              cinemaId: null,
            },
          });
        }
        return jsonResponse({
          data: [],
          meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
        });
      }),
    );

    const adminRouter = createMemoryRouter(routes, { initialEntries: ['/admin/movies'] });
    const adminView = render(<App router={adminRouter} />);
    expect(await screen.findByRole('heading', { level: 1, name: 'Phim' })).toBeInTheDocument();
    adminView.unmount();
    adminRouter.dispose();

    // Manager is blocked by RequireRole guard (new token triggers fresh auth session query).
    setAccessToken('test-only-manager-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input) => {
        const url = typeof input === 'string' ? input : input.url;
        const parsed = new URL(url, 'http://localhost');
        if (parsed.pathname === '/api/v1/users/me') {
          return jsonResponse({
            data: {
              id: '88888888-8888-4888-8888-888888888888',
              email: 'manager@example.test',
              fullName: 'Quản lý rạp',
              phone: null,
              role: 'manager',
              cinemaId: '11111111-1111-4111-8111-111111111111',
            },
          });
        }
        return jsonResponse({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } });
      }),
    );

    const managerRouter = createMemoryRouter(routes, { initialEntries: ['/admin/movies'] });
    const managerView = render(<App router={managerRouter} />);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Không có quyền truy cập' }),
    ).toBeInTheDocument();
    managerView.unmount();
    managerRouter.dispose();
  });
});
