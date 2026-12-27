import { describe, expect, it } from 'vitest';
import { GENRES, MOVIES } from '../../src/mocks/catalog/catalog-fixtures.js';
import {
  DEFAULT_MOVIE_PAGE,
  DEFAULT_MOVIE_PAGE_SIZE,
  DEFAULT_MOVIE_SORT,
  buildMovieSearchParams,
  filterMovies,
  getMovieSuggestions,
  normalizeSearch,
  parseMovieSearchParams,
  updateMovieSearchParams,
} from '../../src/features/catalog/movie-filters.js';

describe('movie-filters', () => {
  it('parses empty and invalid URLSearchParams safely with defaults', () => {
    expect(parseMovieSearchParams()).toEqual({
      q: '',
      genreId: null,
      status: null,
      sort: DEFAULT_MOVIE_SORT,
      page: DEFAULT_MOVIE_PAGE,
      pageSize: DEFAULT_MOVIE_PAGE_SIZE,
    });

    const invalid =
      '?q=%20%20&genreId=not-a-uuid&status=archived&sort=duration:desc&page=0&extra=ignored';
    expect(parseMovieSearchParams(invalid)).toEqual({
      q: '',
      genreId: null,
      status: null,
      sort: 'releaseDate:desc',
      page: 1,
      pageSize: 12,
    });

    for (const badPage of ['-1', '1.5', '2px', 'abc', '9007199254740992']) {
      expect(parseMovieSearchParams(`?page=${badPage}`).page).toBe(1);
    }
  });

  it('roundtrips valid URLSearchParams and omits empty, bad, or default params', () => {
    const upperGenreId = GENRES[0].id.toUpperCase();
    const parsed = parseMovieSearchParams(
      `?q=%20Sao%20H%E1%BB%8Fa%20&genreId=${upperGenreId}&status=now_showing&sort=title:asc&page=3`,
    );

    expect(parsed).toEqual({
      q: 'Sao Hỏa',
      genreId: GENRES[0].id,
      status: 'now_showing',
      sort: 'title:asc',
      page: 3,
      pageSize: 12,
    });

    const rebuilt = buildMovieSearchParams(parsed);
    expect(parseMovieSearchParams(rebuilt)).toEqual(parsed);
    expect(rebuilt.get('genreId')).toBe(GENRES[0].id);
    expect(rebuilt.get('sort')).toBe('title:asc');
    expect(rebuilt.get('page')).toBe('3');

    const cleaned = buildMovieSearchParams({
      q: '   ',
      genreId: 'bad-uuid',
      status: 'unknown',
      sort: 'releaseDate:desc',
      page: 1,
    });
    expect(cleaned.toString()).toBe('');
  });

  it('resets page to 1 when any filter or sort changes', () => {
    const start = new URLSearchParams('status=now_showing&page=3');

    const afterQuery = updateMovieSearchParams(start, { q: '  Mùa Hè  ' });
    expect(afterQuery.get('q')).toBe('Mùa Hè');
    expect(afterQuery.get('status')).toBe('now_showing');
    expect(afterQuery.has('page')).toBe(false);

    const afterGenre = updateMovieSearchParams(start, { genreId: GENRES[1].id });
    expect(afterGenre.get('genreId')).toBe(GENRES[1].id);
    expect(afterGenre.has('page')).toBe(false);

    const afterSort = updateMovieSearchParams(start, { sort: 'title:desc' });
    expect(afterSort.get('sort')).toBe('title:desc');
    expect(afterSort.has('page')).toBe(false);

    const afterStatusWithPage = updateMovieSearchParams(start, { status: 'coming_soon', page: 4 });
    expect(afterStatusWithPage.get('status')).toBe('coming_soon');
    expect(afterStatusWithPage.has('page')).toBe(false);
  });

  it('allows page navigation while preserving active filters and ignores no-op trims', () => {
    const start = new URLSearchParams('q=sao&status=now_showing&sort=title:asc&page=2');

    const pageThree = updateMovieSearchParams(start, { page: 3 });
    expect(parseMovieSearchParams(pageThree)).toEqual({
      q: 'sao',
      genreId: null,
      status: 'now_showing',
      sort: 'title:asc',
      page: 3,
      pageSize: 12,
    });

    const pageOne = updateMovieSearchParams(pageThree, { page: 1 });
    expect(pageOne.has('page')).toBe(false);
    expect(pageOne.get('q')).toBe('sao');
    expect(pageOne.get('sort')).toBe('title:asc');

    const unchangedQuery = updateMovieSearchParams(start, { q: '  sao  ' });
    expect(unchangedQuery.get('page')).toBe('2');
  });

  it('normalizes Vietnamese diacritics, đ/Đ, and irregular whitespace', () => {
    expect(normalizeSearch('Đêm Trước Bình Minh')).toBe('dem truoc binh minh');
    expect(normalizeSearch('  đại   náo\tphố\năn vặt  ')).toBe('dai nao pho an vat');
    expect(normalizeSearch('Biên Giới Sao Hỏa')).toBe('bien gioi sao hoa');
    expect(normalizeSearch('   ')).toBe('');
    expect(normalizeSearch(null)).toBe('');
  });

  it('filters movies by Vietnamese search, status, and genreId', () => {
    expect(filterMovies(MOVIES, { q: 'dem truoc' }).data.map((m) => m.title)).toEqual([
      'Đêm Trước Bình Minh',
    ]);
    expect(filterMovies(MOVIES, { q: '  DAI   NAO  ' }).data.map((m) => m.title)).toEqual([
      'Đại Náo Phố Ăn Vặt',
    ]);
    expect(filterMovies(MOVIES, { status: 'now_showing' }).meta.total).toBe(6);
    expect(filterMovies(MOVIES, { status: 'coming_soon' }).meta.total).toBe(4);
    expect(filterMovies(MOVIES, { status: 'ended' }).meta.total).toBe(2);

    const animationGenre = GENRES.find((genre) => genre.name === 'Hoạt hình');
    const animationMovies = filterMovies(MOVIES, { genreId: animationGenre.id });
    expect(animationMovies.data.map((m) => m.title)).toEqual([
      'Tiệm Bánh Của Mây',
      'Robot Nhỏ Và Vườn Sao',
    ]);

    const combined = filterMovies(MOVIES, {
      status: 'now_showing',
      genreId: animationGenre.id,
      q: 'tiem banh',
    });
    expect(combined.data.map((m) => m.title)).toEqual(['Tiệm Bánh Của Mây']);
  });

  it('sorts releaseDate desc/asc with null dates always last and id asc tie-break', () => {
    const sample = [
      {
        id: '20000000-0000-4000-8000-000000000005',
        title: 'E',
        releaseDate: null,
        status: 'ended',
        genres: [],
      },
      {
        id: '20000000-0000-4000-8000-000000000004',
        title: 'D',
        releaseDate: '2026-05-01',
        status: 'ended',
        genres: [],
      },
      {
        id: '20000000-0000-4000-8000-000000000002',
        title: 'B',
        releaseDate: '2026-05-01',
        status: 'ended',
        genres: [],
      },
      {
        id: '20000000-0000-4000-8000-000000000003',
        title: 'C',
        releaseDate: null,
        status: 'ended',
        genres: [],
      },
      {
        id: '20000000-0000-4000-8000-000000000001',
        title: 'A',
        releaseDate: '2026-01-10',
        status: 'ended',
        genres: [],
      },
    ];

    expect(filterMovies(sample, { sort: 'releaseDate:desc' }).data.map((m) => m.title)).toEqual([
      'B',
      'D',
      'A',
      'C',
      'E',
    ]);

    expect(filterMovies(sample, { sort: 'releaseDate:asc' }).data.map((m) => m.title)).toEqual([
      'A',
      'B',
      'D',
      'C',
      'E',
    ]);
  });

  it('sorts by title asc/desc using Vietnamese collation and id asc tie-break', () => {
    const sample = [
      {
        id: '20000000-0000-4000-8000-000000000003',
        title: 'Trùng Tên',
        releaseDate: null,
        status: 'ended',
        genres: [],
      },
      {
        id: '20000000-0000-4000-8000-000000000001',
        title: 'Trùng Tên',
        releaseDate: null,
        status: 'ended',
        genres: [],
      },
      {
        id: '20000000-0000-4000-8000-000000000002',
        title: 'Đại Náo',
        releaseDate: null,
        status: 'ended',
        genres: [],
      },
      {
        id: '20000000-0000-4000-8000-000000000004',
        title: 'Bản Nhạc',
        releaseDate: null,
        status: 'ended',
        genres: [],
      },
    ];

    expect(filterMovies(sample, { sort: 'title:asc' }).data.map((m) => m.id)).toEqual([
      '20000000-0000-4000-8000-000000000004',
      '20000000-0000-4000-8000-000000000002',
      '20000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000003',
    ]);

    expect(filterMovies(sample, { sort: 'title:desc' }).data.map((m) => m.id)).toEqual([
      '20000000-0000-4000-8000-000000000001',
      '20000000-0000-4000-8000-000000000003',
      '20000000-0000-4000-8000-000000000002',
      '20000000-0000-4000-8000-000000000004',
    ]);
  });

  it('paginates results accurately including empty matches and out-of-range pages', () => {
    const full = filterMovies(MOVIES);
    expect(full.meta).toEqual({ page: 1, pageSize: 12, total: 12, totalPages: 1 });
    expect(full.data).toHaveLength(12);

    const page3 = filterMovies(MOVIES, { page: 3, pageSize: 5 });
    expect(page3.meta).toEqual({ page: 3, pageSize: 5, total: 12, totalPages: 3 });
    expect(page3.data).toHaveLength(2);

    const pastEnd = filterMovies(MOVIES, { page: 4, pageSize: 5 });
    expect(pastEnd.meta).toEqual({ page: 4, pageSize: 5, total: 12, totalPages: 3 });
    expect(pastEnd.data).toEqual([]);

    const empty = filterMovies(MOVIES, { q: 'khong ton tai' });
    expect(empty).toEqual({ data: [], meta: { page: 1, pageSize: 12, total: 0, totalPages: 0 } });

    expect(filterMovies(MOVIES, { pageSize: 101 }).meta.pageSize).toBe(12);
    expect(filterMovies(MOVIES, { pageSize: 0 }).meta.pageSize).toBe(12);
  });

  it('does not mutate input arrays during filtering, sorting, or suggestions', () => {
    const snapshot = MOVIES.map((movie) => movie.id);
    const frozenCopy = Object.freeze([...MOVIES]);

    filterMovies(frozenCopy, { sort: 'title:desc' });
    getMovieSuggestions(frozenCopy, 'mua');

    expect(frozenCopy.map((movie) => movie.id)).toEqual(snapshot);
  });

  it('requires at least 2 normalized characters for search suggestions', () => {
    expect(getMovieSuggestions(MOVIES, '')).toEqual([]);
    expect(getMovieSuggestions(MOVIES, '   ')).toEqual([]);
    expect(getMovieSuggestions(MOVIES, 'm')).toEqual([]);
    expect(getMovieSuggestions(MOVIES, '  đ  ')).toEqual([]);

    const matches = getMovieSuggestions(MOVIES, 'đê');
    expect(matches.map((item) => item.title)).toEqual(['Đêm Trước Bình Minh']);
  });

  it('caps search suggestions at 8 items with only id, title, and posterUrl', () => {
    const manyMovies = Array.from({ length: 10 }, (_, index) => ({
      id: `20000000-0000-4000-8000-${String(index + 1).padStart(12, '0')}`,
      title: `Phim Mẫu ${String(index + 1).padStart(2, '0')}`,
      posterUrl: `https://placehold.co/400x600/172033/ffffff?text=${index + 1}`,
      durationMinutes: 100,
      status: 'now_showing',
      genres: [],
    }));

    const suggestions = getMovieSuggestions(manyMovies, 'phim mau');
    expect(suggestions).toHaveLength(8);
    expect(suggestions[0].title).toBe('Phim Mẫu 01');
    expect(suggestions[7].title).toBe('Phim Mẫu 08');

    for (const item of suggestions) {
      expect(Object.keys(item).sort()).toEqual(['id', 'posterUrl', 'title']);
    }
  });
});
