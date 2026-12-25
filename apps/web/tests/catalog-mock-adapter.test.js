import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api-error';
import { CINEMAS, GENRES, MOVIES } from '@/mocks/catalog/catalog-fixtures.js';
import { handleMockCatalogRequest } from '@/mocks/catalog/catalog-mock-adapter.js';
import { getVietnamShowtimeParts } from '@/features/catalog/showtime-filters.js';

describe('catalog-mock-adapter', () => {
  it('enriches sample movies with Vietnamese synopses without mutating fixtures', async () => {
    const response = await handleMockCatalogRequest('/movies?page=1&pageSize=12');

    expect(response.meta).toEqual({ page: 1, pageSize: 12, total: 12, totalPages: 1 });
    expect(response.data).toHaveLength(12);
    for (const movie of response.data) {
      expect(typeof movie.synopsis).toBe('string');
      expect(movie.synopsis.trim().length).toBeGreaterThan(20);
    }

    // Fixtures stay untouched.
    expect(MOVIES.every((movie) => movie.synopsis === null)).toBe(true);
  });

  it('returns genres, cinemas, and accent-insensitive movie suggestions', async () => {
    const genres = await handleMockCatalogRequest('/genres?page=1&pageSize=100');
    expect(genres.data).toHaveLength(GENRES.length);

    const cinemas = await handleMockCatalogRequest('/cinemas?page=1&pageSize=100&sort=name:asc');
    expect(cinemas.data.map((cinema) => cinema.name)).toEqual(['Cinema Cầu Giấy', 'Cinema Quận 1']);

    const suggestions = await handleMockCatalogRequest('/search/suggestions?q=sao%20hoa');
    expect(suggestions.data).toEqual([
      expect.objectContaining({
        title: 'Biên Giới Sao Hỏa',
      }),
    ]);

    await expect(handleMockCatalogRequest('/search/suggestions?q=a')).rejects.toMatchObject({
      name: 'ApiError',
      status: 422,
      code: 'VALIDATION_ERROR',
    });
  });

  it('handles movie detail lookup, 404 not found, and 422 invalid uuid', async () => {
    const target = MOVIES[1];
    const detail = await handleMockCatalogRequest(`/movies/${target.id}`);
    expect(detail.data.id).toBe(target.id);
    expect(detail.data.title).toBe('Biên Giới Sao Hỏa');
    expect(detail.data.synopsis).toBeTruthy();

    await expect(
      handleMockCatalogRequest('/movies/99999999-0000-4000-8000-000000000099'),
    ).rejects.toMatchObject({
      status: 404,
      code: 'NOT_FOUND',
    });

    await expect(handleMockCatalogRequest('/movies/not-a-uuid')).rejects.toBeInstanceOf(ApiError);
  });

  it('returns only future on_sale showtimes in Vietnam dates and validates filters', async () => {
    const clock = new Date('2026-12-20T05:00:00.000Z'); // 12:00 VN on 2026-12-20
    const marsMovie = MOVIES.find((movie) => movie.title === 'Biên Giới Sao Hỏa');

    const response = await handleMockCatalogRequest(
      `/showtimes?movieId=${marsMovie.id}&cinemaId=${CINEMAS[0].id}&date=2026-12-21&format=IMAX&timeFrom=10:00&timeTo=17:00&page=1&pageSize=100`,
      { now: clock },
    );

    expect(response.data.length).toBeGreaterThan(0);
    for (const show of response.data) {
      expect(show.status).toBe('on_sale');
      expect(show.format).toBe('IMAX');
      expect(Date.parse(show.startsAt)).toBeGreaterThan(clock.getTime());
      expect(getVietnamShowtimeParts(show.startsAt).date).toBe('2026-12-21');
    }

    await expect(
      handleMockCatalogRequest('/showtimes?timeFrom=20:00&timeTo=10:00', { now: clock }),
    ).rejects.toMatchObject({
      status: 422,
      code: 'VALIDATION_ERROR',
    });
  });

  it('respects AbortSignal cancellation', async () => {
    const controller = new AbortController();
    controller.abort(new DOMException('Đã hủy', 'AbortError'));

    await expect(
      handleMockCatalogRequest('/movies', { signal: controller.signal }),
    ).rejects.toMatchObject({ name: 'AbortError' });
  });
});
