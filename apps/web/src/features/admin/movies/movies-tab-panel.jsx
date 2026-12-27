import { useMemo, useState } from 'react';
import { AlertCircle, Calendar, Clock, Pencil, PlayCircle, RefreshCw, Trash2 } from 'lucide-react';
import { DataTable, useDataTable } from '@/components/data-table/index.js';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import {
  MOVIE_STATUS_LABELS,
  formatReleaseDate,
  isSafeExternalUrl,
} from '@/features/catalog/catalog-utils.js';
import { ConfirmDialog } from '../cinemas/admin-dialog.jsx';
import { MOVIE_FILTER_KEYS, MOVIE_SORT_KEYS, MOVIE_STATUS_OPTIONS } from './movie-admin-api.js';
import {
  useAdminGenreOptions,
  useAdminMovies,
  useCreateMovieMutation,
  useDeleteMovieMutation,
  useUpdateMovieMutation,
} from './movie-admin-queries.js';
import { MovieFormDialog } from './movie-form-dialog.jsx';
import { MoviePosterThumb } from './movie-poster-thumb.jsx';

const STATIC_MOVIE_FILTERS = Object.freeze([{ key: 'status', options: MOVIE_STATUS_OPTIONS }]);

const STATUS_BADGE_STYLES = Object.freeze({
  now_showing: {
    pill: 'border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-400/10 dark:text-emerald-300',
    dot: 'bg-emerald-500',
  },
  coming_soon: {
    pill: 'border-amber-600/35 bg-amber-500/10 text-amber-800 dark:border-[#f5c518]/40 dark:bg-[#f5c518]/10 dark:text-[#f5c518]',
    dot: 'bg-amber-500 dark:bg-[#f5c518]',
  },
  ended: {
    pill: 'border-border bg-muted text-muted-foreground',
    dot: 'bg-muted-foreground',
  },
});

const AGE_RATING_STYLES = Object.freeze({
  P: 'border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
  K: 'border-sky-600/30 bg-sky-500/10 text-sky-700 dark:text-sky-300',
  T13: 'border-amber-600/35 bg-amber-500/10 text-amber-800 dark:border-[#f5c518]/40 dark:text-[#f5c518]',
  T16: 'border-orange-600/35 bg-orange-500/10 text-orange-800 dark:text-orange-300',
  T18: 'border-destructive/40 bg-destructive/10 text-destructive',
});

function MovieStatusBadge({ status }) {
  const style = STATUS_BADGE_STYLES[status] ?? STATUS_BADGE_STYLES.ended;
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium whitespace-nowrap',
        style.pill,
      )}
    >
      <span aria-hidden="true" className={cn('size-1.5 rounded-full', style.dot)} />
      {MOVIE_STATUS_LABELS[status] ?? status}
    </span>
  );
}

function GenreChipList({ genres }) {
  const list = Array.isArray(genres) ? genres : [];
  if (list.length === 0) {
    return <span className="text-xs text-muted-foreground">—</span>;
  }

  const visible = list.slice(0, 3);
  const hiddenCount = list.length - visible.length;
  const fullTitle = list.map((genre) => genre.name).join(', ');

  return (
    <div
      className="flex flex-wrap items-center justify-end gap-1 md:justify-start"
      title={fullTitle}
    >
      {visible.map((genre) => (
        <span
          key={genre.id}
          className="inline-flex rounded-full border border-border bg-muted/60 px-2 py-0.5 text-xs font-medium text-foreground"
        >
          {genre.name}
        </span>
      ))}
      {hiddenCount > 0 ? (
        <span className="inline-flex rounded-full border border-border bg-muted px-2 py-0.5 text-xs font-medium text-muted-foreground tabular-nums">
          +{hiddenCount}
        </span>
      ) : null}
    </div>
  );
}

export function MoviesTabPanel({ createOpen, onCloseCreate, onFeedback }) {
  const table = useDataTable({
    sortKeys: MOVIE_SORT_KEYS,
    filterKeys: MOVIE_FILTER_KEYS,
    defaultSort: 'releaseDate:desc',
    filters: STATIC_MOVIE_FILTERS,
  });

  const moviesQuery = useAdminMovies(table.query);
  const genresLookupQuery = useAdminGenreOptions();
  const createMutation = useCreateMovieMutation();
  const updateMutation = useUpdateMovieMutation();
  const deleteMutation = useDeleteMovieMutation();

  const [editingMovie, setEditingMovie] = useState(null);
  const [deletingMovie, setDeletingMovie] = useState(null);

  const genreList = useMemo(
    () => (Array.isArray(genresLookupQuery.data) ? genresLookupQuery.data : []),
    [genresLookupQuery.data],
  );

  const tableFilters = useMemo(
    () => [
      {
        key: 'genreId',
        label: 'Tất cả thể loại',
        options: genreList.map((genre) => ({ value: genre.id, label: genre.name })),
      },
      {
        key: 'status',
        label: 'Tất cả trạng thái',
        options: MOVIE_STATUS_OPTIONS,
      },
    ],
    [genreList],
  );

  const columns = useMemo(
    () => [
      {
        key: 'title',
        label: 'Phim',
        sortable: true,
        render: (movie) => {
          const hasTrailer = isSafeExternalUrl(movie.trailerUrl);
          return (
            <div className="flex min-w-0 items-start gap-3">
              <MoviePosterThumb title={movie.title} posterUrl={movie.posterUrl} size="sm" />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="font-semibold text-foreground break-words">{movie.title}</p>
                {movie.originalTitle ? (
                  <p className="text-xs font-normal text-muted-foreground break-words">
                    {movie.originalTitle}
                  </p>
                ) : null}
                <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-normal text-muted-foreground">
                  <span
                    className={cn(
                      'inline-flex rounded border px-1.5 py-0.5 text-[11px] font-semibold leading-none',
                      AGE_RATING_STYLES[movie.ageRating] ??
                        'border-border bg-muted text-foreground',
                    )}
                  >
                    {movie.ageRating}
                  </span>
                  <span className="inline-flex items-center gap-1 tabular-nums">
                    <Clock className="size-3 shrink-0" aria-hidden="true" />
                    {movie.durationMinutes} phút
                  </span>
                  {hasTrailer ? (
                    <a
                      href={movie.trailerUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 font-medium text-[#9a6f00] transition-colors hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring dark:text-[#f5c518]"
                    >
                      <PlayCircle className="size-3 shrink-0" aria-hidden="true" />
                      Trailer
                    </a>
                  ) : null}
                </div>
              </div>
            </div>
          );
        },
      },
      {
        key: 'genres',
        label: 'Thể loại',
        render: (movie) => <GenreChipList genres={movie.genres} />,
      },
      {
        key: 'releaseDate',
        label: 'Khởi chiếu',
        sortable: true,
        render: (movie) => {
          const formatted = formatReleaseDate(movie.releaseDate);
          return formatted ? (
            <span className="inline-flex items-center gap-1.5 text-sm text-foreground whitespace-nowrap tabular-nums">
              <Calendar className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
              {formatted}
            </span>
          ) : (
            <span className="text-xs text-muted-foreground">Chưa cập nhật</span>
          );
        },
      },
      {
        key: 'status',
        label: 'Trạng thái',
        render: (movie) => <MovieStatusBadge status={movie.status} />,
      },
      {
        key: 'actions',
        label: 'Thao tác',
        render: (movie) => (
          <div className="flex flex-wrap items-center justify-end gap-1.5 md:justify-start">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Sửa phim ${movie.title}`}
              onClick={() => {
                onFeedback(null);
                setEditingMovie(movie);
              }}
            >
              <Pencil className="size-3.5" aria-hidden="true" />
              Sửa
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              aria-label={`Xóa phim ${movie.title}`}
              onClick={() => {
                onFeedback(null);
                setDeletingMovie(movie);
              }}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              Xóa
            </Button>
          </div>
        ),
      },
    ],
    [onFeedback],
  );

  const isFormOpen = createOpen || Boolean(editingMovie);
  const dialogMode = editingMovie ? 'edit' : 'create';

  function closeFormDialog() {
    setEditingMovie(null);
    onCloseCreate();
  }

  async function handleFormSubmit(payload) {
    if (editingMovie) {
      const updated = await updateMutation.mutateAsync({
        movieId: editingMovie.id,
        values: payload,
      });
      closeFormDialog();
      onFeedback({
        type: 'success',
        message: `Đã cập nhật phim "${updated?.title ?? editingMovie.title}".`,
      });
      return;
    }

    const created = await createMutation.mutateAsync(payload);
    closeFormDialog();
    onFeedback({
      type: 'success',
      message: `Đã tạo phim "${created?.title ?? payload.title}".`,
    });
  }

  async function handleConfirmDelete() {
    if (!deletingMovie) return;
    const targetTitle = deletingMovie.title;
    await deleteMutation.mutateAsync(deletingMovie.id);
    onFeedback({
      type: 'success',
      message: `Đã xóa phim "${targetTitle}".`,
    });
  }

  const rows = moviesQuery.data?.data ?? [];
  const meta = moviesQuery.data?.meta;

  return (
    <div
      id="admin-movies-panel"
      role="tabpanel"
      aria-labelledby="admin-movies-tab"
      className="space-y-4"
    >
      {genresLookupQuery.isError ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-2.5 text-xs text-amber-900 dark:text-amber-200"
        >
          <span className="inline-flex items-center gap-2">
            <AlertCircle className="size-4 shrink-0" aria-hidden="true" />
            Không thể tải danh sách thể loại cho bộ lọc.
          </span>
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={() => genresLookupQuery.refetch()}
          >
            <RefreshCw className="size-3.5" aria-hidden="true" />
            Thử lại
          </Button>
        </div>
      ) : null}

      <DataTable
        title="Danh sách phim"
        columns={columns}
        data={rows}
        meta={meta}
        table={table}
        searchKey="q"
        searchPlaceholder="Tìm theo tên phim…"
        filters={tableFilters}
        loading={moviesQuery.isPending}
        error={moviesQuery.error}
        onRetry={() => moviesQuery.refetch()}
      />

      <MovieFormDialog
        key={isFormOpen ? `${dialogMode}-${editingMovie?.id ?? 'new'}` : 'closed'}
        open={isFormOpen}
        movie={editingMovie}
        genres={genreList}
        genresLoading={genresLookupQuery.isPending}
        genresError={genresLookupQuery.error}
        onRetryGenres={() => genresLookupQuery.refetch()}
        onSubmit={handleFormSubmit}
        onClose={closeFormDialog}
      />

      <ConfirmDialog
        open={Boolean(deletingMovie)}
        title={`Xóa phim "${deletingMovie?.title ?? ''}"?`}
        description="Thao tác này không thể hoàn tác. Không thể xóa phim đã có suất chiếu liên kết."
        confirmLabel="Xóa phim"
        onConfirm={handleConfirmDelete}
        onClose={() => setDeletingMovie(null)}
      />
    </div>
  );
}
