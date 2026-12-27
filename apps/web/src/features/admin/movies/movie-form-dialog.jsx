import { useEffect, useId, useMemo, useRef } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, Check, Loader2, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ADMIN_INPUT_CLASS, AdminDialog, GOLD_CTA_CLASS } from '../cinemas/admin-dialog.jsx';
import {
  AGE_RATING_OPTIONS,
  MOVIE_STATUS_OPTIONS,
  applyCatalogFormError,
  buildCreateMoviePayload,
  buildUpdateMoviePayload,
  movieFormSchema,
} from './movie-admin-api.js';
import { MoviePosterThumb } from './movie-poster-thumb.jsx';

const MOVIE_FIELD_NAMES = [
  'title',
  'originalTitle',
  'durationMinutes',
  'ageRating',
  'status',
  'releaseDate',
  'genreIds',
  'posterUrl',
  'trailerUrl',
  'synopsis',
];

const TEXTAREA_CLASS =
  'min-h-[5.5rem] w-full rounded-lg border border-input bg-background px-3 py-2 text-sm text-foreground placeholder:text-muted-foreground transition-colors focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-destructive aria-invalid:focus-visible:ring-destructive/30';

function toFormValues(movie) {
  return {
    title: movie?.title ?? '',
    originalTitle: movie?.originalTitle ?? '',
    durationMinutes: movie?.durationMinutes != null ? String(movie.durationMinutes) : '',
    ageRating: movie?.ageRating ?? 'P',
    status: movie?.status ?? 'coming_soon',
    releaseDate: movie?.releaseDate ?? '',
    genreIds: (movie?.genres ?? [])
      .map((genre) => genre?.id?.toLowerCase())
      .filter((id) => typeof id === 'string' && id !== ''),
    posterUrl: movie?.posterUrl ?? '',
    trailerUrl: movie?.trailerUrl ?? '',
    synopsis: movie?.synopsis ?? '',
  };
}

function describeField(fieldId, { hasHint = false, hasError = false } = {}) {
  const ids = [];
  if (hasHint) ids.push(`${fieldId}-hint`);
  if (hasError) ids.push(`${fieldId}-error`);
  return ids.length > 0 ? ids.join(' ') : undefined;
}

export function MovieFormDialog({
  open,
  movie = null,
  genres = [],
  genresLoading = false,
  genresError = null,
  onRetryGenres,
  onSubmit,
  onClose,
}) {
  const isEdit = Boolean(movie);
  const idPrefix = useId();
  const pendingRef = useRef(false);

  const form = useForm({
    resolver: zodResolver(movieFormSchema),
    defaultValues: toFormValues(movie),
  });

  useEffect(() => {
    if (open) {
      pendingRef.current = false;
      form.reset(toFormValues(movie));
    }
  }, [open, movie, form]);

  const availableGenres = useMemo(() => {
    const byId = new Map();
    for (const genre of Array.isArray(genres) ? genres : []) {
      const id = genre?.id?.toLowerCase();
      if (id && genre?.name) byId.set(id, { id, name: genre.name });
    }
    for (const genre of movie?.genres ?? []) {
      const id = genre?.id?.toLowerCase();
      if (id && genre?.name && !byId.has(id)) {
        byId.set(id, { id, name: genre.name });
      }
    }
    return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'vi'));
  }, [genres, movie]);

  const selectedGenreIds = form.watch('genreIds') ?? [];
  const watchedTitle = form.watch('title');
  const watchedPosterUrl = form.watch('posterUrl');
  const { errors, isDirty, isSubmitting } = form.formState;

  function toggleGenre(genreId) {
    const current = Array.isArray(selectedGenreIds) ? selectedGenreIds : [];
    const next = current.includes(genreId)
      ? current.filter((id) => id !== genreId)
      : [...current, genreId];
    form.setValue('genreIds', next, { shouldDirty: true, shouldValidate: true });
  }

  const handleFormSubmit = form.handleSubmit(async (values) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    form.clearErrors('root');

    try {
      const payload = isEdit
        ? buildUpdateMoviePayload(values, movie)
        : buildCreateMoviePayload(values);

      if (isEdit && !payload) {
        form.setError('root.server', {
          type: 'manual',
          message: 'Chưa có thay đổi nào để lưu.',
        });
        return;
      }

      await onSubmit(payload);
    } catch (error) {
      applyCatalogFormError(error, form, MOVIE_FIELD_NAMES);
    } finally {
      pendingRef.current = false;
    }
  });

  const ids = {
    title: `${idPrefix}-title`,
    originalTitle: `${idPrefix}-original-title`,
    durationMinutes: `${idPrefix}-duration`,
    ageRating: `${idPrefix}-age-rating`,
    status: `${idPrefix}-status`,
    releaseDate: `${idPrefix}-release-date`,
    genreIds: `${idPrefix}-genres`,
    posterUrl: `${idPrefix}-poster-url`,
    trailerUrl: `${idPrefix}-trailer-url`,
    synopsis: `${idPrefix}-synopsis`,
  };

  return (
    <AdminDialog
      open={open}
      title={isEdit ? 'Chỉnh sửa phim' : 'Thêm phim mới'}
      description={
        isEdit
          ? 'Chỉ các trường thay đổi mới được cập nhật. Xóa trống trường tùy chọn sẽ gỡ giá trị đã lưu.'
          : 'Nhập thông tin phim, phân loại độ tuổi, trạng thái và chọn ít nhất một thể loại.'
      }
      isDirty={isDirty}
      isBusy={isSubmitting}
      onClose={onClose}
      maxWidthClass="max-w-2xl"
    >
      {({ requestClose }) => (
        <form onSubmit={handleFormSubmit} noValidate className="space-y-4">
          <fieldset disabled={isSubmitting} className="grid min-w-0 gap-4 disabled:opacity-75">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label htmlFor={ids.title} className="block text-sm font-medium text-foreground">
                  Tên phim <span className="text-destructive">*</span>
                </label>
                <input
                  id={ids.title}
                  type="text"
                  placeholder="Ví dụ: Biên Giới Sao Hỏa"
                  {...form.register('title')}
                  aria-invalid={Boolean(errors.title)}
                  aria-describedby={describeField(ids.title, { hasError: Boolean(errors.title) })}
                  className={ADMIN_INPUT_CLASS}
                />
                {errors.title ? (
                  <p id={`${ids.title}-error`} role="alert" className="text-xs text-destructive">
                    {errors.title.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor={ids.originalTitle}
                  className="block text-sm font-medium text-foreground"
                >
                  Tên gốc
                </label>
                <input
                  id={ids.originalTitle}
                  type="text"
                  placeholder="Ví dụ: Mars Frontier"
                  {...form.register('originalTitle')}
                  aria-invalid={Boolean(errors.originalTitle)}
                  aria-describedby={describeField(ids.originalTitle, {
                    hasError: Boolean(errors.originalTitle),
                  })}
                  className={ADMIN_INPUT_CLASS}
                />
                {errors.originalTitle ? (
                  <p
                    id={`${ids.originalTitle}-error`}
                    role="alert"
                    className="text-xs text-destructive"
                  >
                    {errors.originalTitle.message}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="space-y-1.5">
                <label
                  htmlFor={ids.durationMinutes}
                  className="block text-sm font-medium text-foreground"
                >
                  Thời lượng (phút) <span className="text-destructive">*</span>
                </label>
                <input
                  id={ids.durationMinutes}
                  type="number"
                  min={1}
                  step={1}
                  inputMode="numeric"
                  placeholder="120"
                  {...form.register('durationMinutes')}
                  aria-invalid={Boolean(errors.durationMinutes)}
                  aria-describedby={describeField(ids.durationMinutes, {
                    hasHint: isEdit,
                    hasError: Boolean(errors.durationMinutes),
                  })}
                  className={ADMIN_INPUT_CLASS}
                />
                {isEdit ? (
                  <p id={`${ids.durationMinutes}-hint`} className="text-xs text-muted-foreground">
                    Không thể đổi nếu phim đã có suất chiếu.
                  </p>
                ) : null}
                {errors.durationMinutes ? (
                  <p
                    id={`${ids.durationMinutes}-error`}
                    role="alert"
                    className="text-xs text-destructive"
                  >
                    {errors.durationMinutes.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor={ids.ageRating}
                  className="block text-sm font-medium text-foreground"
                >
                  Phân loại tuổi <span className="text-destructive">*</span>
                </label>
                <select
                  id={ids.ageRating}
                  {...form.register('ageRating')}
                  aria-invalid={Boolean(errors.ageRating)}
                  className={ADMIN_INPUT_CLASS}
                >
                  {AGE_RATING_OPTIONS.map((option) => (
                    <option
                      key={option.value}
                      value={option.value}
                      className="bg-popover text-popover-foreground"
                    >
                      {option.label}
                    </option>
                  ))}
                </select>
                {errors.ageRating ? (
                  <p
                    id={`${ids.ageRating}-error`}
                    role="alert"
                    className="text-xs text-destructive"
                  >
                    {errors.ageRating.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label htmlFor={ids.status} className="block text-sm font-medium text-foreground">
                  Trạng thái <span className="text-destructive">*</span>
                </label>
                <select
                  id={ids.status}
                  {...form.register('status')}
                  aria-invalid={Boolean(errors.status)}
                  className={ADMIN_INPUT_CLASS}
                >
                  {MOVIE_STATUS_OPTIONS.map((option) => (
                    <option
                      key={option.value}
                      value={option.value}
                      className="bg-popover text-popover-foreground"
                    >
                      {option.label}
                    </option>
                  ))}
                </select>
                {errors.status ? (
                  <p id={`${ids.status}-error`} role="alert" className="text-xs text-destructive">
                    {errors.status.message}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span id={ids.genreIds} className="block text-sm font-medium text-foreground">
                  Thể loại <span className="text-destructive">*</span>
                </span>
                <span className="text-xs text-muted-foreground tabular-nums">
                  Đã chọn {selectedGenreIds.length}
                </span>
              </div>

              {genresLoading && availableGenres.length === 0 ? (
                <div
                  role="status"
                  className="flex items-center gap-2 rounded-xl border border-border bg-muted/30 px-3.5 py-3 text-xs text-muted-foreground"
                >
                  <Loader2 className="size-3.5 animate-spin" aria-hidden="true" />
                  Đang tải danh sách thể loại…
                </div>
              ) : genresError && availableGenres.length === 0 ? (
                <div
                  role="alert"
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-2.5 text-xs text-destructive"
                >
                  <span>Không thể tải danh sách thể loại.</span>
                  {typeof onRetryGenres === 'function' ? (
                    <Button type="button" variant="outline" size="sm" onClick={onRetryGenres}>
                      <RefreshCw className="size-3.5" aria-hidden="true" />
                      Thử lại
                    </Button>
                  ) : null}
                </div>
              ) : availableGenres.length === 0 ? (
                <p className="rounded-xl border border-border bg-muted/30 px-3.5 py-3 text-xs text-muted-foreground">
                  Chưa có thể loại nào. Hãy tạo thể loại ở tab Thể loại trước khi lưu phim.
                </p>
              ) : (
                <div
                  role="group"
                  aria-labelledby={ids.genreIds}
                  aria-describedby={errors.genreIds ? `${ids.genreIds}-error` : undefined}
                  className="flex flex-wrap gap-2 rounded-xl border border-border bg-muted/20 p-3"
                >
                  {availableGenres.map((genre) => {
                    const checked = selectedGenreIds.includes(genre.id);
                    return (
                      <label
                        key={genre.id}
                        className={cn(
                          'inline-flex cursor-pointer items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition-colors select-none focus-within:ring-2 focus-within:ring-ring/50',
                          checked
                            ? 'border-[#b8860b] bg-[#f5c518]/20 text-foreground dark:border-[#f5c518] dark:bg-[#f5c518]/15 dark:text-[#f5c518]'
                            : 'border-border bg-background text-muted-foreground hover:border-foreground/30 hover:text-foreground',
                        )}
                      >
                        <input
                          type="checkbox"
                          className="sr-only"
                          checked={checked}
                          onChange={() => toggleGenre(genre.id)}
                        />
                        {checked ? (
                          <Check className="size-3.5 shrink-0" aria-hidden="true" />
                        ) : null}
                        <span>{genre.name}</span>
                      </label>
                    );
                  })}
                </div>
              )}

              {errors.genreIds ? (
                <p id={`${ids.genreIds}-error`} role="alert" className="text-xs text-destructive">
                  {errors.genreIds.message}
                </p>
              ) : null}
            </div>

            <div className="grid gap-4 sm:grid-cols-2">
              <div className="space-y-1.5">
                <label
                  htmlFor={ids.releaseDate}
                  className="block text-sm font-medium text-foreground"
                >
                  Ngày khởi chiếu
                </label>
                <input
                  id={ids.releaseDate}
                  type="date"
                  {...form.register('releaseDate')}
                  aria-invalid={Boolean(errors.releaseDate)}
                  aria-describedby={describeField(ids.releaseDate, {
                    hasError: Boolean(errors.releaseDate),
                  })}
                  className={ADMIN_INPUT_CLASS}
                />
                {errors.releaseDate ? (
                  <p
                    id={`${ids.releaseDate}-error`}
                    role="alert"
                    className="text-xs text-destructive"
                  >
                    {errors.releaseDate.message}
                  </p>
                ) : null}
              </div>

              <div className="space-y-1.5">
                <label
                  htmlFor={ids.trailerUrl}
                  className="block text-sm font-medium text-foreground"
                >
                  Đường dẫn trailer
                </label>
                <input
                  id={ids.trailerUrl}
                  type="url"
                  placeholder="https://www.youtube.com/watch?v=..."
                  {...form.register('trailerUrl')}
                  aria-invalid={Boolean(errors.trailerUrl)}
                  aria-describedby={describeField(ids.trailerUrl, {
                    hasError: Boolean(errors.trailerUrl),
                  })}
                  className={ADMIN_INPUT_CLASS}
                />
                {errors.trailerUrl ? (
                  <p
                    id={`${ids.trailerUrl}-error`}
                    role="alert"
                    className="text-xs text-destructive"
                  >
                    {errors.trailerUrl.message}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="flex items-start gap-3.5">
              <MoviePosterThumb
                title={watchedTitle}
                posterUrl={watchedPosterUrl}
                size="md"
                decorative
              />
              <div className="min-w-0 flex-1 space-y-1.5">
                <label
                  htmlFor={ids.posterUrl}
                  className="block text-sm font-medium text-foreground"
                >
                  Đường dẫn áp phích (poster)
                </label>
                <input
                  id={ids.posterUrl}
                  type="text"
                  placeholder="https://... hoặc /images/poster.jpg"
                  {...form.register('posterUrl')}
                  aria-invalid={Boolean(errors.posterUrl)}
                  aria-describedby={describeField(ids.posterUrl, {
                    hasHint: true,
                    hasError: Boolean(errors.posterUrl),
                  })}
                  className={ADMIN_INPUT_CLASS}
                />
                <p id={`${ids.posterUrl}-hint`} className="text-xs text-muted-foreground">
                  Hỗ trợ URL HTTP(S) hoặc đường dẫn nội bộ bắt đầu bằng /.
                </p>
                {errors.posterUrl ? (
                  <p
                    id={`${ids.posterUrl}-error`}
                    role="alert"
                    className="text-xs text-destructive"
                  >
                    {errors.posterUrl.message}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="space-y-1.5">
              <label htmlFor={ids.synopsis} className="block text-sm font-medium text-foreground">
                Nội dung tóm tắt
              </label>
              <textarea
                id={ids.synopsis}
                rows={3}
                placeholder="Mô tả ngắn gọn nội dung phim hiển thị cho khách hàng…"
                {...form.register('synopsis')}
                aria-invalid={Boolean(errors.synopsis)}
                aria-describedby={describeField(ids.synopsis, {
                  hasError: Boolean(errors.synopsis),
                })}
                className={TEXTAREA_CLASS}
              />
              {errors.synopsis ? (
                <p id={`${ids.synopsis}-error`} role="alert" className="text-xs text-destructive">
                  {errors.synopsis.message}
                </p>
              ) : null}
            </div>
          </fieldset>

          {errors.root?.server ? (
            <div
              role="alert"
              className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-3 text-sm text-destructive"
            >
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <span>{errors.root.server.message}</span>
            </div>
          ) : null}

          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" onClick={requestClose} disabled={isSubmitting}>
              Hủy
            </Button>
            <Button type="submit" disabled={isSubmitting} className={GOLD_CTA_CLASS}>
              {isSubmitting ? (
                <>
                  <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                  Đang lưu…
                </>
              ) : isEdit ? (
                'Lưu thay đổi'
              ) : (
                'Tạo phim'
              )}
            </Button>
          </div>
        </form>
      )}
    </AdminDialog>
  );
}
