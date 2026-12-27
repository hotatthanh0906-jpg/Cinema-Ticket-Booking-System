import { useEffect, useId, useMemo, useRef } from 'react';
import { Controller, useForm, useWatch } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { AlertCircle, ChevronDown, Clock, Loader2, Lock, RefreshCw, Sparkles } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { ADMIN_INPUT_CLASS, AdminDialog, GOLD_CTA_CLASS } from '../cinemas/admin-dialog.jsx';
import { applyShowtimeApiFormError, getShowtimeApiErrorMessage } from './showtime-admin-api.js';
import { useCinemaRoomsLookup } from './showtime-admin-queries.js';
import { ShowtimeFormatBadge, ShowtimeLanguageBadge } from './showtime-badges.jsx';
import {
  SHOWTIME_CLEANUP_MINUTES,
  computeProjectedSchedule,
  isoToVietnamDatetimeLocal,
} from './showtime-time.js';
import {
  LANGUAGE_MODE_OPTIONS,
  SHOWTIME_FORMAT_OPTIONS,
  buildCreateShowtimePayload,
  buildUpdateShowtimePayload,
  showtimeFormSchema,
} from './showtime-validation.js';

const SHOWTIME_FIELD_NAMES = [
  'cinemaId',
  'roomId',
  'movieId',
  'startsAtLocal',
  'format',
  'languageMode',
];

const SELECT_CLASS = cn(ADMIN_INPUT_CLASS, 'appearance-none pr-8');

function toFormValues(showtime, access) {
  const lockedCinemaId = access?.isManager ? (access.lockedCinemaId ?? '') : '';
  return {
    cinemaId: lockedCinemaId || (showtime?.cinemaId ?? ''),
    roomId: showtime?.roomId ?? '',
    movieId: showtime?.movieId ?? '',
    startsAtLocal: showtime?.startsAt ? isoToVietnamDatetimeLocal(showtime.startsAt) : '',
    format: showtime?.format ?? '2D',
    languageMode: showtime?.languageMode ?? 'subtitled',
  };
}

function describeField(fieldId, { hasHint = false, hasError = false } = {}) {
  const ids = [];
  if (hasHint) ids.push(`${fieldId}-hint`);
  if (hasError) ids.push(`${fieldId}-error`);
  return ids.length > 0 ? ids.join(' ') : undefined;
}

export function ShowtimeFormDialog({
  open,
  showtime = null,
  access,
  movies = [],
  cinemas = [],
  moviesLoading = false,
  cinemasLoading = false,
  onSubmit,
  onClose,
}) {
  const isEdit = Boolean(showtime);
  const idPrefix = useId();
  const pendingRef = useRef(false);

  const form = useForm({
    resolver: zodResolver(showtimeFormSchema),
    defaultValues: toFormValues(showtime, access),
  });

  useEffect(() => {
    if (open) {
      pendingRef.current = false;
      form.reset(toFormValues(showtime, access));
    }
  }, [open, showtime, access, form]);

  const watchedCinemaId = useWatch({ control: form.control, name: 'cinemaId' });
  const watchedRoomId = useWatch({ control: form.control, name: 'roomId' });
  const watchedMovieId = useWatch({ control: form.control, name: 'movieId' });
  const watchedStartsAtLocal = useWatch({ control: form.control, name: 'startsAtLocal' });
  const watchedFormat = useWatch({ control: form.control, name: 'format' });
  const watchedLanguageMode = useWatch({ control: form.control, name: 'languageMode' });

  const effectiveCinemaId = access?.isManager ? (access.lockedCinemaId ?? '') : watchedCinemaId;
  const roomsQuery = useCinemaRoomsLookup(effectiveCinemaId, {
    enabled: open && Boolean(effectiveCinemaId),
  });

  const sortedRooms = useMemo(() => {
    const list = Array.isArray(roomsQuery.data) ? [...roomsQuery.data] : [];
    return list.sort((a, b) => {
      const aActive = a.status === 'active' ? 0 : 1;
      const bActive = b.status === 'active' ? 0 : 1;
      if (aActive !== bActive) return aActive - bActive;
      return String(a.name ?? '').localeCompare(String(b.name ?? ''), 'vi');
    });
  }, [roomsQuery.data]);

  // Clear roomId if the selected cinema changes and the room no longer belongs to it.
  useEffect(() => {
    if (!open || !watchedRoomId || !roomsQuery.isSuccess) return;
    const belongs = sortedRooms.some(
      (room) => room.id?.toLowerCase() === watchedRoomId.toLowerCase(),
    );
    if (!belongs) {
      form.setValue('roomId', '', { shouldDirty: true, shouldValidate: false });
    }
  }, [open, watchedRoomId, roomsQuery.isSuccess, sortedRooms, form]);

  const selectedMovie = useMemo(
    () => movies.find((movie) => movie.id?.toLowerCase() === watchedMovieId?.toLowerCase()) ?? null,
    [movies, watchedMovieId],
  );

  const projected = useMemo(
    () => computeProjectedSchedule(watchedStartsAtLocal, selectedMovie?.durationMinutes),
    [watchedStartsAtLocal, selectedMovie],
  );

  const { errors, isDirty, isSubmitting } = form.formState;

  const handleFormSubmit = form.handleSubmit(async (values) => {
    if (pendingRef.current) return;
    pendingRef.current = true;
    form.clearErrors('root');

    try {
      const normalizedValues = access?.isManager
        ? { ...values, cinemaId: access.lockedCinemaId ?? values.cinemaId }
        : values;

      const payload = isEdit
        ? buildUpdateShowtimePayload(normalizedValues, showtime)
        : buildCreateShowtimePayload(normalizedValues);

      if (isEdit && !payload) {
        form.setError('root.server', {
          type: 'manual',
          message: 'Chưa có thay đổi nào để lưu.',
        });
        return;
      }

      await onSubmit(payload);
    } catch (error) {
      applyShowtimeApiFormError(error, form, SHOWTIME_FIELD_NAMES);
    } finally {
      pendingRef.current = false;
    }
  });

  const cinemaIdAttr = `${idPrefix}-cinema`;
  const roomIdAttr = `${idPrefix}-room`;
  const movieIdAttr = `${idPrefix}-movie`;
  const startsAtIdAttr = `${idPrefix}-starts-at`;
  const formatIdAttr = `${idPrefix}-format`;
  const languageIdAttr = `${idPrefix}-language`;

  const lockedCinemaName =
    access?.isManager && access.lockedCinemaId
      ? (cinemas.find((c) => c.id?.toLowerCase() === access.lockedCinemaId)?.name ??
        (cinemasLoading ? 'Đang tải cụm rạp…' : 'Cụm rạp của bạn'))
      : '';

  return (
    <AdminDialog
      open={open}
      title={isEdit ? 'Chỉnh sửa suất chiếu nháp' : 'Thêm suất chiếu mới'}
      description={
        isEdit
          ? 'Chỉ suất chiếu ở trạng thái nháp mới được cập nhật thông tin.'
          : 'Suất chiếu mới được tạo ở trạng thái nháp; bạn có thể mở bán sau khi kiểm tra bảng giá.'
      }
      isDirty={isDirty}
      isBusy={isSubmitting}
      onClose={onClose}
      maxWidthClass="max-w-xl"
    >
      {({ requestClose }) => (
        <form onSubmit={handleFormSubmit} noValidate className="space-y-4">
          <fieldset disabled={isSubmitting} className="grid min-w-0 gap-4 disabled:opacity-75">
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="min-w-0 space-y-1.5">
                <label
                  htmlFor={cinemaIdAttr}
                  className="flex items-center gap-1.5 text-sm font-medium text-foreground"
                >
                  {access?.isManager ? <Lock className="size-3.5" aria-hidden="true" /> : null}
                  <span>
                    Cụm rạp <span className="text-destructive">*</span>
                  </span>
                </label>
                <div className="relative">
                  <Controller
                    control={form.control}
                    name="cinemaId"
                    render={({ field }) => (
                      <select
                        id={cinemaIdAttr}
                        name={field.name}
                        ref={field.ref}
                        value={
                          access?.isManager ? (access.lockedCinemaId ?? '') : (field.value ?? '')
                        }
                        onBlur={field.onBlur}
                        onChange={(event) => {
                          field.onChange(event.target.value);
                          form.setValue('roomId', '', { shouldDirty: true, shouldValidate: false });
                          form.clearErrors('roomId');
                        }}
                        disabled={isSubmitting || Boolean(access?.isManager)}
                        aria-invalid={Boolean(errors.cinemaId)}
                        aria-describedby={describeField(cinemaIdAttr, {
                          hasHint: Boolean(access?.isManager),
                          hasError: Boolean(errors.cinemaId),
                        })}
                        className={SELECT_CLASS}
                      >
                        {access?.isManager ? (
                          <option value={access.lockedCinemaId ?? ''}>{lockedCinemaName}</option>
                        ) : (
                          <>
                            <option value="" className="bg-popover text-popover-foreground">
                              {cinemasLoading ? 'Đang tải cụm rạp…' : 'Chọn cụm rạp'}
                            </option>
                            {cinemas.map((cinema) => (
                              <option
                                key={cinema.id}
                                value={cinema.id}
                                className="bg-popover text-popover-foreground"
                              >
                                {cinema.name}
                              </option>
                            ))}
                          </>
                        )}
                      </select>
                    )}
                  />
                  <ChevronDown
                    className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                </div>
                {access?.isManager ? (
                  <p id={`${cinemaIdAttr}-hint`} className="text-xs text-muted-foreground">
                    Khóa cố định theo cụm rạp quản lý của bạn.
                  </p>
                ) : null}
                {errors.cinemaId ? (
                  <p id={`${cinemaIdAttr}-error`} role="alert" className="text-xs text-destructive">
                    {errors.cinemaId.message}
                  </p>
                ) : null}
              </div>

              <div className="min-w-0 space-y-1.5">
                <label htmlFor={roomIdAttr} className="block text-sm font-medium text-foreground">
                  Phòng chiếu <span className="text-destructive">*</span>
                </label>
                <div className="relative">
                  <Controller
                    control={form.control}
                    name="roomId"
                    render={({ field }) => (
                      <select
                        id={roomIdAttr}
                        name={field.name}
                        ref={field.ref}
                        value={field.value ?? ''}
                        onBlur={field.onBlur}
                        onChange={(event) => field.onChange(event.target.value)}
                        disabled={isSubmitting || !effectiveCinemaId || roomsQuery.isPending}
                        aria-invalid={Boolean(errors.roomId)}
                        aria-describedby={describeField(roomIdAttr, {
                          hasHint: roomsQuery.isError,
                          hasError: Boolean(errors.roomId),
                        })}
                        className={SELECT_CLASS}
                      >
                        <option value="" className="bg-popover text-popover-foreground">
                          {!effectiveCinemaId
                            ? 'Chọn cụm rạp trước'
                            : roomsQuery.isPending
                              ? 'Đang tải phòng chiếu…'
                              : sortedRooms.length === 0
                                ? 'Chưa có phòng chiếu'
                                : 'Chọn phòng chiếu'}
                        </option>
                        {sortedRooms.map((room) => (
                          <option
                            key={room.id}
                            value={room.id}
                            className="bg-popover text-popover-foreground"
                          >
                            {room.status === 'inactive'
                              ? `${room.name} (Ngừng hoạt động)`
                              : room.name}
                          </option>
                        ))}
                      </select>
                    )}
                  />
                  <ChevronDown
                    className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                </div>
                {roomsQuery.isError ? (
                  <div
                    id={`${roomIdAttr}-hint`}
                    className="flex items-center justify-between gap-2 text-xs text-destructive"
                  >
                    <span>
                      {getShowtimeApiErrorMessage(roomsQuery.error, 'Không thể tải phòng chiếu.')}
                    </span>
                    <button
                      type="button"
                      onClick={() => roomsQuery.refetch()}
                      className="inline-flex shrink-0 items-center gap-1 font-medium underline"
                    >
                      <RefreshCw className="size-3" aria-hidden="true" />
                      Thử lại
                    </button>
                  </div>
                ) : null}
                {errors.roomId ? (
                  <p id={`${roomIdAttr}-error`} role="alert" className="text-xs text-destructive">
                    {errors.roomId.message}
                  </p>
                ) : null}
              </div>
            </div>

            <div className="min-w-0 space-y-1.5">
              <label htmlFor={movieIdAttr} className="block text-sm font-medium text-foreground">
                Phim <span className="text-destructive">*</span>
              </label>
              <div className="relative">
                <Controller
                  control={form.control}
                  name="movieId"
                  render={({ field }) => (
                    <select
                      id={movieIdAttr}
                      name={field.name}
                      ref={field.ref}
                      value={field.value ?? ''}
                      onBlur={field.onBlur}
                      onChange={(event) => field.onChange(event.target.value)}
                      disabled={isSubmitting || moviesLoading}
                      aria-invalid={Boolean(errors.movieId)}
                      aria-describedby={describeField(movieIdAttr, {
                        hasError: Boolean(errors.movieId),
                      })}
                      className={SELECT_CLASS}
                    >
                      <option value="" className="bg-popover text-popover-foreground">
                        {moviesLoading ? 'Đang tải danh sách phim…' : 'Chọn phim'}
                      </option>
                      {movies.map((movie) => (
                        <option
                          key={movie.id}
                          value={movie.id}
                          className="bg-popover text-popover-foreground"
                        >
                          {movie.durationMinutes
                            ? `${movie.title} (${movie.durationMinutes} phút)`
                            : movie.title}
                        </option>
                      ))}
                    </select>
                  )}
                />
                <ChevronDown
                  className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                  aria-hidden="true"
                />
              </div>
              {errors.movieId ? (
                <p id={`${movieIdAttr}-error`} role="alert" className="text-xs text-destructive">
                  {errors.movieId.message}
                </p>
              ) : null}
            </div>

            <div className="grid gap-4 sm:grid-cols-3">
              <div className="min-w-0 space-y-1.5 sm:col-span-3">
                <label
                  htmlFor={startsAtIdAttr}
                  className="block text-sm font-medium text-foreground"
                >
                  Giờ bắt đầu (giờ Việt Nam, UTC+7) <span className="text-destructive">*</span>
                </label>
                <input
                  id={startsAtIdAttr}
                  type="datetime-local"
                  {...form.register('startsAtLocal')}
                  aria-invalid={Boolean(errors.startsAtLocal)}
                  aria-describedby={describeField(startsAtIdAttr, {
                    hasHint: true,
                    hasError: Boolean(errors.startsAtLocal),
                  })}
                  className={ADMIN_INPUT_CLASS}
                />
                <p id={`${startsAtIdAttr}-hint`} className="text-xs text-muted-foreground">
                  Nhập theo múi giờ Asia/Ho_Chi_Minh (UTC+7), độc lập với múi giờ trình duyệt.
                </p>
                {errors.startsAtLocal ? (
                  <p
                    id={`${startsAtIdAttr}-error`}
                    role="alert"
                    className="text-xs text-destructive"
                  >
                    {errors.startsAtLocal.message}
                  </p>
                ) : null}
              </div>

              <div className="min-w-0 space-y-1.5 sm:col-span-1">
                <label htmlFor={formatIdAttr} className="block text-sm font-medium text-foreground">
                  Định dạng <span className="text-destructive">*</span>
                </label>
                <div className="relative">
                  <select
                    id={formatIdAttr}
                    {...form.register('format')}
                    aria-invalid={Boolean(errors.format)}
                    className={SELECT_CLASS}
                  >
                    {SHOWTIME_FORMAT_OPTIONS.map((option) => (
                      <option
                        key={option.value}
                        value={option.value}
                        className="bg-popover text-popover-foreground"
                      >
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                </div>
                {errors.format ? (
                  <p role="alert" className="text-xs text-destructive">
                    {errors.format.message}
                  </p>
                ) : null}
              </div>

              <div className="min-w-0 space-y-1.5 sm:col-span-2">
                <label
                  htmlFor={languageIdAttr}
                  className="block text-sm font-medium text-foreground"
                >
                  Chế độ ngôn ngữ <span className="text-destructive">*</span>
                </label>
                <div className="relative">
                  <select
                    id={languageIdAttr}
                    {...form.register('languageMode')}
                    aria-invalid={Boolean(errors.languageMode)}
                    className={SELECT_CLASS}
                  >
                    {LANGUAGE_MODE_OPTIONS.map((option) => (
                      <option
                        key={option.value}
                        value={option.value}
                        className="bg-popover text-popover-foreground"
                      >
                        {option.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown
                    className="pointer-events-none absolute top-1/2 right-2.5 size-4 -translate-y-1/2 text-muted-foreground"
                    aria-hidden="true"
                  />
                </div>
                {errors.languageMode ? (
                  <p role="alert" className="text-xs text-destructive">
                    {errors.languageMode.message}
                  </p>
                ) : null}
              </div>
            </div>

            {projected ? (
              <div
                aria-label="Dự kiến khung giờ suất chiếu"
                className="space-y-2 rounded-xl border border-[#b8860b]/35 bg-[#f5c518]/8 p-3.5 text-xs dark:border-[#f5c518]/30 dark:bg-[#f5c518]/10"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 font-semibold text-foreground">
                    <Clock
                      className="size-3.5 text-[#b8860b] dark:text-[#f5c518]"
                      aria-hidden="true"
                    />
                    Dự kiến khung giờ (giờ VN)
                  </span>
                  <div className="flex items-center gap-1.5">
                    <ShowtimeFormatBadge format={watchedFormat} />
                    <ShowtimeLanguageBadge languageMode={watchedLanguageMode} />
                  </div>
                </div>
                <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  <div className="rounded-lg border border-border/60 bg-background/80 px-2.5 py-2">
                    <dt className="text-[11px] text-muted-foreground">Bắt đầu</dt>
                    <dd className="mt-0.5 font-semibold text-foreground tabular-nums">
                      {projected.startTime}{' '}
                      <span className="font-normal text-muted-foreground">
                        · {projected.startDate}
                      </span>
                    </dd>
                  </div>
                  <div className="rounded-lg border border-border/60 bg-background/80 px-2.5 py-2">
                    <dt className="text-[11px] text-muted-foreground">
                      Kết thúc ({selectedMovie?.durationMinutes} phút)
                    </dt>
                    <dd className="mt-0.5 font-semibold text-foreground tabular-nums">
                      {projected.endTime}
                      {projected.endCrossesDay ? (
                        <span className="font-normal text-muted-foreground">
                          {' '}
                          · {projected.endDate}
                        </span>
                      ) : null}
                    </dd>
                  </div>
                  <div className="rounded-lg border border-border/60 bg-background/80 px-2.5 py-2">
                    <dt className="flex items-center gap-1 text-[11px] text-muted-foreground">
                      <Sparkles className="size-3" aria-hidden="true" />
                      Dọn phòng (+{SHOWTIME_CLEANUP_MINUTES} phút)
                    </dt>
                    <dd className="mt-0.5 font-semibold text-foreground tabular-nums">
                      {projected.blockedUntilTime}
                      {projected.blockedCrossesDay ? (
                        <span className="font-normal text-muted-foreground">
                          {' '}
                          · {projected.blockedUntilDate}
                        </span>
                      ) : null}
                    </dd>
                  </div>
                </dl>
              </div>
            ) : null}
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
                'Tạo suất chiếu nháp'
              )}
            </Button>
          </div>
        </form>
      )}
    </AdminDialog>
  );
}
