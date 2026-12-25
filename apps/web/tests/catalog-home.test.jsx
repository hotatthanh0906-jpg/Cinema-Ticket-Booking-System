import { createElement } from 'react';
import { act, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/app/App.jsx';
import { routes } from '@/app/router.jsx';
import { createQueryClient } from '@/lib/query-client.js';
import MoviePoster from '@/features/catalog/components/movie-poster.jsx';
import { MOVIES } from '@/mocks/catalog/catalog-fixtures.js';

const activeRouters = [];

function renderHome() {
  const queryClient = createQueryClient();
  const router = createMemoryRouter(routes, { initialEntries: ['/'] });
  activeRouters.push(router);
  render(createElement(App, { router, queryClient }));
  return { router, queryClient };
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
});

afterEach(() => {
  for (const router of activeRouters.splice(0)) {
    router.dispose();
  }
  vi.unstubAllGlobals();
});

describe('Trang chủ danh mục phim (/)', () => {
  it('hiển thị hero Biên Giới Sao Hỏa mặc định, chuyển slide và hai khu Đang chiếu / Sắp chiếu', async () => {
    const nowShowing = MOVIES.filter((movie) => movie.status === 'now_showing');
    const comingSoon = MOVIES.filter((movie) => movie.status === 'coming_soon');

    fetch.mockImplementation((input) => {
      const url = new URL(String(input), 'http://localhost');
      const status = url.searchParams.get('status');
      if (status === 'now_showing') {
        return Promise.resolve(
          Response.json({
            data: nowShowing,
            meta: { page: 1, pageSize: 12, total: nowShowing.length, totalPages: 1 },
          }),
        );
      }
      if (status === 'coming_soon') {
        return Promise.resolve(
          Response.json({
            data: comingSoon,
            meta: { page: 1, pageSize: 12, total: comingSoon.length, totalPages: 1 },
          }),
        );
      }
      return Promise.resolve(
        Response.json({ data: [], meta: { page: 1, pageSize: 12, total: 0, totalPages: 0 } }),
      );
    });

    renderHome();

    const hero = await screen.findByRole('region', { name: 'Phim nổi bật' });
    expect(hero).toHaveTextContent('Biên Giới Sao Hỏa');
    expect(hero.querySelector('[data-hero-backdrop="mars"]')).not.toBeNull();

    const bookLink = hero.querySelector('a[href$="#showtimes"]');
    expect(bookLink).toHaveTextContent('Đặt vé ngay');
    expect(bookLink.getAttribute('href')).toBe(`/movies/${nowShowing[1].id}#showtimes`);

    // Next slide switches away from Mars backdrop to poster backdrop.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Phim nổi bật tiếp theo' }));
    });
    expect(hero).toHaveTextContent('Mùa Hè Trên Phố Cổ');
    expect(hero.querySelector('[data-hero-backdrop="poster"]')).not.toBeNull();

    // Previous slide returns to Biên Giới Sao Hỏa.
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Phim nổi bật trước' }));
    });
    expect(hero).toHaveTextContent('Biên Giới Sao Hỏa');

    // Sections and Xem tất cả links.
    expect(screen.getByRole('heading', { level: 2, name: 'Đang chiếu' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { level: 2, name: 'Sắp chiếu' })).toBeInTheDocument();
    const viewAllLinks = screen.getAllByRole('link', { name: /Xem tất cả/i });
    expect(viewAllLinks.map((link) => link.getAttribute('href'))).toEqual([
      '/movies?status=now_showing',
      '/movies?status=coming_soon',
    ]);
  });

  it('hiển thị lỗi và cho phép thử lại khi tải danh sách thất bại', async () => {
    const nowShowing = MOVIES.filter((movie) => movie.status === 'now_showing');
    let nowShowingCalls = 0;

    fetch.mockImplementation((input) => {
      const url = new URL(String(input), 'http://localhost');
      const status = url.searchParams.get('status');
      if (status === 'now_showing') {
        nowShowingCalls += 1;
        if (nowShowingCalls === 1) {
          return Promise.resolve(
            Response.json(
              { error: { code: 'INTERNAL_ERROR', message: 'Lỗi máy chủ tạm thời.' } },
              { status: 500 },
            ),
          );
        }
        return Promise.resolve(
          Response.json({
            data: nowShowing,
            meta: { page: 1, pageSize: 12, total: nowShowing.length, totalPages: 1 },
          }),
        );
      }
      return Promise.resolve(
        Response.json({ data: [], meta: { page: 1, pageSize: 12, total: 0, totalPages: 0 } }),
      );
    });

    renderHome();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Lỗi máy chủ tạm thời.');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
    });

    expect(await screen.findByRole('region', { name: 'Phim nổi bật' })).toHaveTextContent(
      'Biên Giới Sao Hỏa',
    );
  });
});

describe('MoviePoster CSS sprite & fallback', () => {
  it('dùng ảnh thật trước, chuyển sang sprite khi ảnh lỗi hoặc placehold.co, và fallback icon cho phim lạ', () => {
    const { rerender, container } = render(
      createElement(MoviePoster, {
        title: 'Biên Giới Sao Hỏa',
        posterUrl: 'https://cdn.example.com/posters/mars.webp',
      }),
    );

    const img = screen.getByRole('img', { name: 'Áp phích phim Biên Giới Sao Hỏa' });
    expect(img.tagName).toBe('IMG');
    expect(img.getAttribute('src')).toBe('https://cdn.example.com/posters/mars.webp');

    // When real image errors, falls back to sprite index 1 (col 1, row 0 -> 33.3333% 0%).
    fireEvent.error(img);
    const spriteAfterError = container.querySelector('[data-poster-source="sprite"]');
    expect(spriteAfterError).not.toBeNull();
    expect(spriteAfterError.getAttribute('data-sprite-index')).toBe('1');
    expect(spriteAfterError.style.backgroundPosition).toBe('33.3333% 0%');

    // Placeholder URL maps directly to sprite index 11 (col 3, row 2 -> 100% 100%).
    rerender(
      createElement(MoviePoster, {
        title: 'Cú Nhảy Mùa Đông',
        posterUrl: 'https://placehold.co/400x600/172033/ffffff?text=Demo',
      }),
    );
    const spritePlaceholder = container.querySelector('[data-poster-source="sprite"]');
    expect(spritePlaceholder.getAttribute('data-sprite-index')).toBe('11');
    expect(spritePlaceholder.style.backgroundPosition).toBe('100% 100%');

    // Unknown movie without real poster shows fallback icon.
    rerender(
      createElement(MoviePoster, {
        title: 'Phim Mới Chưa Có Áp Phích',
        posterUrl: null,
      }),
    );
    expect(container.querySelector('[data-poster-source="fallback"]')).not.toBeNull();
  });
});
