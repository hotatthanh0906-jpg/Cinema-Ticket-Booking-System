import { useCallback, useMemo } from 'react';
import { useSearchParams } from 'react-router';
import { ChevronLeft, ChevronRight, Film, RotateCcw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import MovieSearchBox from '@/features/catalog/components/movie-search-box.jsx';
import { MovieCard, MovieCardSkeleton } from '@/features/catalog/components/movie-card.jsx';
import { useGenres, useMovies } from '@/features/catalog/catalog-queries.js';
import {
  DEFAULT_MOVIE_PAGE,
  DEFAULT_MOVIE_PAGE_SIZE,
  DEFAULT_MOVIE_SORT,
  parseMovieSearchParams,
  updateMovieSearchParams,
} from '@/features/catalog/movie-filters.js';
import '@/features/catalog/catalog.css';

const STATUS_OPTIONS = Object.freeze([
  { value: null, label: 'Tất cả' },
  { value: 'now_showing', label: 'Đang chiếu' },
  { value: 'coming_soon', label: 'Sắp chiếu' },
  { value: 'ended', label: 'Đã ngừng chiếu' },
]);

const SORT_OPTIONS = Object.freeze([
  { value: 'releaseDate:desc', label: 'Khởi chiếu mới nhất' },
  { value: 'releaseDate:asc', label: 'Khởi chiếu sớm nhất' },
  { value: 'title:asc', label: 'Tên phim A → Z' },
  { value: 'title:desc', label: 'Tên phim Z → A' },
]);

function getPaginationItems(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, index) => index + 1);
  }

  const clamped = Math.min(Math.max(1, currentPage), totalPages);
  const items = [1];
  let windowStart = Math.max(2, clamped - 1);
  let windowEnd = Math.min(totalPages - 1, clamped + 1);

  if (clamped <= 3) {
    windowStart = 2;
    windowEnd = 4;
  } else if (clamped >= totalPages - 2) {
    windowStart = totalPages - 3;
    windowEnd = totalPages - 1;
  }

  if (windowStart > 2) items.push('ellipsis-start');
  for (let page = windowStart; page <= windowEnd; page += 1) {
    items.push(page);
  }
  if (windowEnd < totalPages - 1) items.push('ellipsis-end');
  items.push(totalPages);

  return items;
}

export function Component() {
  const [searchParams, setSearchParams] = useSearchParams();

  const filters = useMemo(() => parseMovieSearchParams(searchParams), [searchParams]);
  const moviesQuery = useMovies(filters);
  const genresQuery = useGenres();

  const applyPatch = useCallback(
    (patch) => {
      const next = updateMovieSearchParams(searchParams, patch);
      if (next.toString() === searchParams.toString()) return;
      setSearchParams(next);
    },
    [searchParams, setSearchParams],
  );

  const handleDebouncedQuery = useCallback(
    (q) => {
      applyPatch({ q });
    },
    [applyPatch],
  );

  const handleResetFilters = useCallback(() => {
    if (searchParams.toString() === '') return;
    setSearchParams(new URLSearchParams());
  }, [searchParams, setSearchParams]);

  const movies = moviesQuery.data?.data ?? [];
  const meta = moviesQuery.data?.meta ?? {
    page: filters.page,
    pageSize: DEFAULT_MOVIE_PAGE_SIZE,
    total: 0,
    totalPages: 0,
  };
  const hasActiveFilters = Boolean(
    filters.q || filters.genreId || filters.status || filters.sort !== DEFAULT_MOVIE_SORT,
  );

  const rangeStart = meta.total === 0 ? 0 : (meta.page - 1) * meta.pageSize + 1;
  const rangeEnd = Math.min(meta.total, meta.page * meta.pageSize);

  return (
    <div className="space-y-8">
      <div className="relative flex flex-wrap items-end justify-between gap-4">
        <div className="space-y-1">
          <div className="flex items-center gap-3">
            <span className="catalog-section-bar" aria-hidden="true" />
            <h1 className="text-3xl font-extrabold tracking-tight">Phim</h1>
          </div>
          <p className="text-sm text-muted-foreground">
            Khám phá phim đang chiếu, sắp chiếu và lọc nhanh theo thể loại.
          </p>
        </div>

        {hasActiveFilters ? (
          <Button
            type="button"
            className="absolute right-0 top-0 sm:static"
            variant="outline"
            size="sm"
            onClick={handleResetFilters}
          >
            <RotateCcw className="size-3.5" aria-hidden="true" />
            Xóa bộ lọc
          </Button>
        ) : null}
      </div>

      <section
        aria-label="Tìm kiếm và lọc phim"
        className="space-y-4 rounded-2xl border border-border bg-card p-4 sm:p-5"
      >
        <div className="grid gap-4 md:grid-cols-[minmax(0,1.5fr)_minmax(0,1fr)_minmax(0,1fr)]">
          <MovieSearchBox
            value={filters.q}
            onDebouncedChange={handleDebouncedQuery}
            onSubmitSearch={handleDebouncedQuery}
          />

          <div>
            <label
              htmlFor="movies-genre-filter"
              className="mb-1.5 block text-xs font-medium text-muted-foreground"
            >
              Thể loại
            </label>
            <select
              id="movies-genre-filter"
              value={filters.genreId ?? ''}
              onChange={(event) => applyPatch({ genreId: event.target.value || null })}
              className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              <option value="">Tất cả thể loại</option>
              {(genresQuery.data ?? []).map((genre) => (
                <option key={genre.id} value={genre.id}>
                  {genre.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label
              htmlFor="movies-sort-filter"
              className="mb-1.5 block text-xs font-medium text-muted-foreground"
            >
              Sắp xếp
            </label>
            <select
              id="movies-sort-filter"
              value={filters.sort}
              onChange={(event) => applyPatch({ sort: event.target.value })}
              className="h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40"
            >
              {SORT_OPTIONS.map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        </div>

        <div
          role="group"
          aria-label="Lọc trạng thái phim"
          className="flex flex-wrap items-center gap-2 border-t border-border/70 pt-3.5"
        >
          {STATUS_OPTIONS.map((option) => {
            const isSelected = filters.status === option.value;
            return (
              <button
                key={option.value ?? 'all'}
                type="button"
                aria-pressed={isSelected}
                onClick={() => applyPatch({ status: option.value })}
                className={`rounded-lg border px-3.5 py-1.5 text-sm font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring ${
                  isSelected
                    ? 'border-primary bg-primary text-primary-foreground'
                    : 'border-border bg-background text-muted-foreground hover:bg-muted hover:text-foreground'
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </section>

      {moviesQuery.isPending ? (
        <div
          className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5 md:grid-cols-4 lg:grid-cols-6"
          role="status"
          aria-label="Đang tải danh sách phim"
        >
          {Array.from({ length: DEFAULT_MOVIE_PAGE_SIZE }, (_, index) => (
            <MovieCardSkeleton key={index} />
          ))}
        </div>
      ) : moviesQuery.isError ? (
        <div
          role="alert"
          className="flex flex-col items-start justify-between gap-4 rounded-xl border border-destructive/40 bg-card p-6 sm:flex-row sm:items-center"
        >
          <div>
            <h2 className="text-base font-bold text-foreground">Không thể tải danh sách phim</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              {moviesQuery.error?.message || 'Đã xảy ra lỗi khi kết nối máy chủ.'}
            </p>
          </div>
          <Button type="button" variant="outline" onClick={() => moviesQuery.refetch()}>
            Thử lại
          </Button>
        </div>
      ) : movies.length === 0 ? (
        <div className="rounded-xl border border-border bg-card px-6 py-12 text-center">
          <Film className="mx-auto size-9 text-muted-foreground" aria-hidden="true" />
          <h2 className="mt-3 text-lg font-bold">Không tìm thấy phim phù hợp</h2>
          <p className="mt-1 text-sm text-muted-foreground">
            {filters.page > DEFAULT_MOVIE_PAGE
              ? 'Trang bạn chọn vượt quá số trang hiện có.'
              : 'Thử thay đổi từ khóa hoặc bỏ bớt bộ lọc đang chọn.'}
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-2">
            {filters.page > DEFAULT_MOVIE_PAGE ? (
              <Button type="button" onClick={() => applyPatch({ page: DEFAULT_MOVIE_PAGE })}>
                Về trang đầu
              </Button>
            ) : null}
            {hasActiveFilters ? (
              <Button type="button" variant="outline" onClick={handleResetFilters}>
                Xóa bộ lọc
              </Button>
            ) : null}
          </div>
        </div>
      ) : (
        <>
          <p className="text-sm text-muted-foreground">
            Hiển thị <strong className="font-semibold text-foreground">{rangeStart}</strong>–
            <strong className="font-semibold text-foreground">{rangeEnd}</strong> trong{' '}
            <strong className="font-semibold text-foreground">{meta.total}</strong> phim
          </p>

          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 sm:gap-5 md:grid-cols-4 lg:grid-cols-6">
            {movies.map((movie) => (
              <MovieCard
                key={movie.id}
                movie={movie}
                showReleaseDate={movie.status === 'coming_soon'}
              />
            ))}
          </div>

          {meta.totalPages > 1 ? (
            <nav
              aria-label="Phân trang danh sách phim"
              className="flex flex-wrap items-center justify-center gap-2 pt-2"
            >
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={meta.page <= 1}
                onClick={() => applyPatch({ page: meta.page - 1 })}
              >
                <ChevronLeft className="size-4" aria-hidden="true" />
                Trang trước
              </Button>

              {getPaginationItems(meta.page, meta.totalPages).map((item) => {
                if (typeof item !== 'number') {
                  return (
                    <span
                      key={item}
                      aria-hidden="true"
                      className="px-2 text-sm text-muted-foreground select-none"
                    >
                      …
                    </span>
                  );
                }
                const isCurrent = item === meta.page;
                return (
                  <Button
                    key={item}
                    type="button"
                    size="sm"
                    variant={isCurrent ? 'default' : 'outline'}
                    aria-current={isCurrent ? 'page' : undefined}
                    onClick={() => applyPatch({ page: item })}
                  >
                    {item}
                  </Button>
                );
              })}

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={meta.page >= meta.totalPages}
                onClick={() => applyPatch({ page: meta.page + 1 })}
              >
                Trang sau
                <ChevronRight className="size-4" aria-hidden="true" />
              </Button>
            </nav>
          ) : null}
        </>
      )}
    </div>
  );
}
