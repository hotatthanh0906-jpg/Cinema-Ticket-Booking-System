import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  listCinemas,
  listGenres,
  listMovies,
  listShowtimes,
} from '@/features/catalog/catalog-api.js';

function makeItems(prefix, count) {
  return Array.from({ length: count }, (_, index) => ({
    id: `${prefix}-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
    name: `Mục ${index + 1}`,
  }));
}

beforeEach(() => {
  vi.stubGlobal('fetch', vi.fn());
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('catalog-api multi-page fetching and guards', () => {
  it('fetches all pages sequentially for genres, cinemas, and showtimes (101 items incl. page 2) and deduplicates', async () => {
    const genres101 = makeItems('10000000', 101);
    const cinemas101 = makeItems('30000000', 101);
    const showtimes101 = Array.from({ length: 101 }, (_, index) => ({
      id: `50000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      movieId: '20000000-0000-4000-8000-000000000002',
      cinemaId: cinemas101[0].id,
      roomId: '40000000-0000-4000-8000-000000000001',
      startsAt: '2026-12-21T03:00:00.000Z',
      endsAt: '2026-12-21T05:18:00.000Z',
      format: '2D',
      languageMode: 'subtitled',
      status: 'on_sale',
    }));

    const requestedUrls = [];
    fetch.mockImplementation((input) => {
      const url = new URL(String(input), 'http://localhost');
      requestedUrls.push(`${url.pathname}${url.search}`);
      const page = Number(url.searchParams.get('page') ?? 1);
      const pageSize = Number(url.searchParams.get('pageSize') ?? 100);

      const pool =
        url.pathname === '/api/v1/genres'
          ? genres101
          : url.pathname === '/api/v1/cinemas'
            ? cinemas101
            : showtimes101;
      const start = (page - 1) * pageSize;
      const slice = pool.slice(start, start + pageSize);
      // Include a duplicate boundary item on page 2 to verify deduplication.
      const data = page === 2 ? [pool[99], ...slice] : slice;

      return Promise.resolve(
        Response.json({
          data,
          meta: { page, pageSize, total: pool.length, totalPages: 2 },
        }),
      );
    });

    const genres = await listGenres();
    expect(genres).toHaveLength(101);
    expect(genres[100].id).toBe(genres101[100].id);

    const cinemas = await listCinemas();
    expect(cinemas).toHaveLength(101);
    expect(cinemas[100].id).toBe(cinemas101[100].id);

    const shows = await listShowtimes({
      movieId: '20000000-0000-4000-8000-000000000002',
      date: '2026-12-21',
      format: '2D',
    });
    expect(shows.data).toHaveLength(101);
    expect(shows.data[100].id).toBe(showtimes101[100].id);

    // Filters and pageSize=100 must be preserved on page 2 as well.
    expect(requestedUrls).toContain('/api/v1/genres?page=2&pageSize=100');
    expect(requestedUrls).toContain('/api/v1/cinemas?sort=name%3Aasc&page=2&pageSize=100');
    expect(requestedUrls).toContain(
      '/api/v1/showtimes?sort=startsAt%3Aasc&movieId=20000000-0000-4000-8000-000000000002&date=2026-12-21&format=2D&page=2&pageSize=100',
    );
  });

  it('keeps listMovies single-page paginated and does not auto-fetch page 2', async () => {
    fetch.mockResolvedValueOnce(
      Response.json({
        data: makeItems('20000000', 12),
        meta: { page: 1, pageSize: 12, total: 25, totalPages: 3 },
      }),
    );

    const result = await listMovies({ page: 1, pageSize: 12 });
    expect(result.data).toHaveLength(12);
    expect(result.meta.totalPages).toBe(3);
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('guards against missing meta, page mismatch, non-progress empty pages, and signal abort', async () => {
    // Missing meta stops cleanly after page 1.
    fetch.mockResolvedValueOnce(Response.json({ data: makeItems('10000000', 2) }));
    expect(await listGenres()).toHaveLength(2);
    expect(fetch).toHaveBeenCalledTimes(1);

    // Page mismatch on page 2 stops instead of looping.
    fetch.mockReset();
    fetch
      .mockResolvedValueOnce(
        Response.json({
          data: makeItems('30000000', 2),
          meta: { page: 1, pageSize: 100, total: 200, totalPages: 5 },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          data: makeItems('30000000', 2),
          meta: { page: 1, pageSize: 100, total: 200, totalPages: 5 },
        }),
      );
    expect(await listCinemas()).toHaveLength(2);
    expect(fetch).toHaveBeenCalledTimes(2);

    // Empty page 2 stops instead of fetching page 3..5.
    fetch.mockReset();
    fetch
      .mockResolvedValueOnce(
        Response.json({
          data: makeItems('10000000', 2),
          meta: { page: 1, pageSize: 100, total: 500, totalPages: 5 },
        }),
      )
      .mockResolvedValueOnce(
        Response.json({
          data: [],
          meta: { page: 2, pageSize: 100, total: 500, totalPages: 5 },
        }),
      );
    expect(await listGenres()).toHaveLength(2);
    expect(fetch).toHaveBeenCalledTimes(2);

    // AbortSignal before page 2 cancels sequentially.
    fetch.mockReset();
    const controller = new AbortController();
    fetch.mockImplementationOnce(() => {
      controller.abort(new DOMException('Đã hủy', 'AbortError'));
      return Promise.resolve(
        Response.json({
          data: makeItems('10000000', 2),
          meta: { page: 1, pageSize: 100, total: 200, totalPages: 2 },
        }),
      );
    });

    await expect(listGenres({ signal: controller.signal })).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(fetch).toHaveBeenCalledTimes(1);
  });
});
