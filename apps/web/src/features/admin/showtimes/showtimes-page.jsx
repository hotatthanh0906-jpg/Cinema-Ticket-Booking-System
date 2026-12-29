import { useCallback, useMemo, useState } from 'react';
import {
  AlertCircle,
  Ban,
  Building2,
  Clock,
  DoorOpen,
  Film,
  Lock,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { DataTable, useDataTable } from '@/components/data-table/index.js';
import { Button } from '@/components/ui/button';
import { useAuth } from '@/features/auth/use-auth';
import { AdminFeedbackBanner, GOLD_CTA_CLASS } from '../cinemas/admin-dialog.jsx';
import { ShowtimeActionDialogs } from './showtime-action-dialogs.jsx';
import { getShowtimeApiErrorMessage } from './showtime-admin-api.js';
import {
  useAdminShowtimes,
  useAllAdminCinemas,
  useAllAdminMovies,
  useChangeShowtimeStatusMutation,
  useCreateShowtimeMutation,
  useDeleteShowtimeMutation,
  useRoomsForCinemas,
  useUpdateShowtimeMutation,
} from './showtime-admin-queries.js';
import {
  ShowtimeFormatBadge,
  ShowtimeLanguageBadge,
  ShowtimeStatusBadge,
} from './showtime-badges.jsx';
import { ShowtimeFilters } from './showtime-filters.jsx';
import { ShowtimeFormDialog } from './showtime-form-dialog.jsx';
import {
  SHOWTIME_CLEANUP_MINUTES,
  computeBlockedUntilIso,
  formatDate,
  formatTime,
  formatVietnamWeekdayDate,
  isSameVietnamDate,
} from './showtime-time.js';
import {
  SHOWTIME_FILTER_KEYS,
  SHOWTIME_SORT_KEYS,
  getAllowedShowtimeActions,
  isInactiveRoom,
  resolveShowtimeAccess,
  sanitizeShowtimeListQuery,
} from './showtime-validation.js';

function lookupById(map, id) {
  if (!map || typeof id !== 'string') return undefined;
  const normalized = id.trim().toLowerCase();
  return normalized ? map.get(normalized) : undefined;
}

function normalizeDisplayText(value) {
  return typeof value === 'string' && value.trim() !== '' ? value.trim() : null;
}

export function formatShowtimeDescription(
  showtime,
  { movieById = null, cinemaById = null, roomById = null } = {},
) {
  if (!showtime) return '';

  const movieId = normalizeDisplayText(showtime.movieId);
  const cinemaId = normalizeDisplayText(showtime.cinemaId);
  const roomId = normalizeDisplayText(showtime.roomId);
  const showtimeId = normalizeDisplayText(showtime.id);

  const movieLabel =
    normalizeDisplayText(lookupById(movieById, movieId)?.title) ??
    normalizeDisplayText(showtime.movie?.title) ??
    (movieId ? `Phim ${movieId}` : showtimeId ? `Suất ${showtimeId}` : 'suất chiếu');

  const cinemaLabel =
    normalizeDisplayText(lookupById(cinemaById, cinemaId)?.name) ??
    normalizeDisplayText(showtime.cinema?.name) ??
    (cinemaId ? `Cụm rạp ${cinemaId}` : null);

  const roomLabel =
    normalizeDisplayText(lookupById(roomById, roomId)?.name) ??
    normalizeDisplayText(showtime.room?.name) ??
    (roomId ? `Phòng ${roomId}` : null);

  const formatLabel = normalizeDisplayText(showtime.format);

  const details = [
    formatTime(showtime.startsAt),
    formatDate(showtime.startsAt),
    cinemaLabel,
    roomLabel,
    formatLabel,
  ].filter(Boolean);

  if (!cinemaLabel && !roomLabel && showtimeId && !movieLabel.includes(showtimeId)) {
    details.push(`Suất ${showtimeId}`);
  }

  return `${movieLabel} (${details.join(' · ')})`;
}

export function Component() {
  const { user } = useAuth();
  const access = useMemo(() => resolveShowtimeAccess(user), [user]);

  const table = useDataTable({
    sortKeys: SHOWTIME_SORT_KEYS,
    filterKeys: SHOWTIME_FILTER_KEYS,
    defaultSort: 'startsAt:asc',
  });

  const { params: apiQuery, timeRangeError } = useMemo(
    () => sanitizeShowtimeListQuery(table.query, access),
    [table.query, access],
  );

  const showtimesQuery = useAdminShowtimes(apiQuery, {
    enabled: access.canManage && !timeRangeError,
  });
  const moviesQuery = useAllAdminMovies({ enabled: access.canManage });
  const cinemasQuery = useAllAdminCinemas({ enabled: access.canManage });

  const rows = useMemo(() => showtimesQuery.data?.data ?? [], [showtimesQuery.data]);
  const meta = showtimesQuery.data?.meta;
  const movies = useMemo(() => moviesQuery.data ?? [], [moviesQuery.data]);
  const cinemas = useMemo(() => cinemasQuery.data ?? [], [cinemasQuery.data]);

  const visibleCinemaIds = useMemo(() => {
    const ids = rows.map((row) => row.cinemaId).filter(Boolean);
    if (access.lockedCinemaId) ids.push(access.lockedCinemaId);
    return ids;
  }, [rows, access.lockedCinemaId]);

  const { roomById, isFetching: roomsLoading } = useRoomsForCinemas(visibleCinemaIds, {
    enabled: access.canManage,
  });

  const movieById = useMemo(
    () => new Map(movies.map((movie) => [movie.id.toLowerCase(), movie])),
    [movies],
  );
  const cinemaById = useMemo(
    () => new Map(cinemas.map((cinema) => [cinema.id.toLowerCase(), cinema])),
    [cinemas],
  );

  const createMutation = useCreateShowtimeMutation();
  const updateMutation = useUpdateShowtimeMutation();
  const changeStatusMutation = useChangeShowtimeStatusMutation();
  const deleteMutation = useDeleteShowtimeMutation();

  const [formDialog, setFormDialog] = useState(null);
  const [openingShowtime, setOpeningShowtime] = useState(null);
  const [cancellingShowtime, setCancellingShowtime] = useState(null);
  const [deletingShowtime, setDeletingShowtime] = useState(null);
  const [feedback, setFeedback] = useState(null);

  const liveOpeningShowtime = useMemo(() => {
    if (!openingShowtime) return null;
    return rows.find((row) => row.id === openingShowtime.id) ?? openingShowtime;
  }, [rows, openingShowtime]);

  const openSaleBlockedReason = useMemo(() => {
    if (!liveOpeningShowtime) return null;
    if (liveOpeningShowtime.status !== 'draft') {
      return 'Trạng thái suất chiếu đã thay đổi và không còn ở trạng thái nháp để mở bán.';
    }
    const room = lookupById(roomById, liveOpeningShowtime.roomId);
    if (isInactiveRoom(room)) {
      return `Không thể mở bán vì phòng "${room?.name?.trim() || 'chiếu'}" hiện đang ngừng hoạt động.`;
    }
    return null;
  }, [liveOpeningShowtime, roomById]);

  const managerCinemaName = access.lockedCinemaId
    ? (cinemaById.get(access.lockedCinemaId)?.name ?? null)
    : null;

  const describeShowtime = useCallback(
    (showtime) => formatShowtimeDescription(showtime, { movieById, cinemaById, roomById }),
    [movieById, cinemaById, roomById],
  );

  const columns = useMemo(
    () => [
      {
        key: 'startsAt',
        label: 'Thời gian',
        sortable: true,
        render: (showtime) => {
          const startTime = formatTime(showtime.startsAt);
          const endTime = formatTime(showtime.endsAt);
          const blockedIso = computeBlockedUntilIso(showtime.endsAt);
          const blockedTime = blockedIso ? formatTime(blockedIso) : null;
          const endNextDay = !isSameVietnamDate(showtime.startsAt, showtime.endsAt);

          return (
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-1.5 font-semibold text-foreground tabular-nums">
                <Clock
                  className="size-3.5 shrink-0 text-[#b8860b] dark:text-[#f5c518]"
                  aria-hidden="true"
                />
                <span>
                  {startTime} – {endTime}
                </span>
                {endNextDay ? (
                  <span className="rounded bg-muted px-1 py-0.5 text-[10px] font-medium text-muted-foreground">
                    +1 ngày
                  </span>
                ) : null}
              </div>
              <p className="text-xs font-normal text-muted-foreground tabular-nums">
                {formatVietnamWeekdayDate(showtime.startsAt)}
              </p>
              {blockedTime ? (
                <p className="inline-flex items-center gap-1 text-[11px] font-normal text-muted-foreground tabular-nums">
                  <Sparkles className="size-3 shrink-0" aria-hidden="true" />
                  <span>
                    Dọn phòng (+{SHOWTIME_CLEANUP_MINUTES}p) đến {blockedTime}
                  </span>
                </p>
              ) : null}
            </div>
          );
        },
      },
      {
        key: 'movie',
        label: 'Phim',
        render: (showtime) => {
          const movie = movieById.get(showtime.movieId?.toLowerCase());
          return (
            <div className="min-w-0 space-y-1.5">
              <div className="flex items-start justify-end gap-1.5 md:justify-start">
                <Film
                  className="mt-0.5 size-3.5 shrink-0 text-muted-foreground"
                  aria-hidden="true"
                />
                <span className="font-semibold text-foreground">
                  {movie?.title ?? (moviesQuery.isPending ? 'Đang tải…' : 'Phim không xác định')}
                </span>
              </div>
              <div className="flex flex-wrap items-center justify-end gap-1.5 md:justify-start">
                <ShowtimeFormatBadge format={showtime.format} />
                <ShowtimeLanguageBadge languageMode={showtime.languageMode} />
                {movie?.durationMinutes ? (
                  <span className="text-[11px] text-muted-foreground tabular-nums">
                    {movie.durationMinutes} phút
                  </span>
                ) : null}
              </div>
            </div>
          );
        },
      },
      {
        key: 'location',
        label: 'Rạp & Phòng',
        render: (showtime) => {
          const cinema = cinemaById.get(showtime.cinemaId?.toLowerCase());
          const room = roomById.get(showtime.roomId?.toLowerCase());
          return (
            <div className="min-w-0 space-y-1">
              <p className="flex items-center justify-end gap-1.5 text-sm font-medium text-foreground md:justify-start">
                <Building2 className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                <span>{cinema?.name ?? (cinemasQuery.isPending ? 'Đang tải…' : 'Cụm rạp')}</span>
              </p>
              <p className="flex items-center justify-end gap-1.5 text-xs text-muted-foreground md:justify-start">
                <DoorOpen className="size-3.5 shrink-0" aria-hidden="true" />
                <span>{room?.name ?? (roomsLoading ? 'Đang tải phòng…' : 'Phòng chiếu')}</span>
              </p>
            </div>
          );
        },
      },
      {
        key: 'status',
        label: 'Trạng thái',
        render: (showtime) => <ShowtimeStatusBadge status={showtime.status} />,
      },
      {
        key: 'actions',
        label: 'Thao tác',
        render: (showtime) => {
          const actions = getAllowedShowtimeActions(showtime.status);
          const label = describeShowtime(showtime);
          const room = lookupById(roomById, showtime.roomId);
          const openBlockedByInactiveRoom = actions.canOpenSale && isInactiveRoom(room);
          const openBlockedReasonId = openBlockedByInactiveRoom
            ? `showtime-open-blocked-${showtime.id}`
            : undefined;
          const hasAnyAction =
            actions.canOpenSale || actions.canEdit || actions.canCancel || actions.canDelete;

          if (!hasAnyAction) {
            return <span className="text-xs text-muted-foreground">Không khả dụng</span>;
          }

          return (
            <div className="flex flex-col items-end gap-1.5 md:items-start">
              <div className="flex flex-wrap items-center justify-end gap-1.5 md:justify-start">
                {actions.canOpenSale ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={openBlockedByInactiveRoom}
                    aria-label={`Mở bán ${label}`}
                    aria-describedby={openBlockedReasonId}
                    title={
                      openBlockedByInactiveRoom
                        ? 'Không thể mở bán vì phòng đang ngừng hoạt động.'
                        : undefined
                    }
                    className="border-[#b8860b]/50 text-[#7a5800] hover:bg-[#f5c518]/15 dark:border-[#f5c518]/50 dark:text-[#f5c518] dark:hover:bg-[#f5c518]/15"
                    onClick={() => {
                      if (openBlockedByInactiveRoom) return;
                      setFeedback(null);
                      setOpeningShowtime(showtime);
                    }}
                  >
                    <Play className="size-3.5" aria-hidden="true" />
                    Mở bán
                  </Button>
                ) : null}

                {actions.canEdit ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="sm"
                    aria-label={`Sửa ${label}`}
                    onClick={() => {
                      setFeedback(null);
                      setFormDialog({ mode: 'edit', showtime });
                    }}
                  >
                    <Pencil className="size-3.5" aria-hidden="true" />
                    Sửa
                  </Button>
                ) : null}

                {actions.canCancel ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    aria-label={`Hủy suất ${label}`}
                    className="text-destructive hover:border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
                    onClick={() => {
                      setFeedback(null);
                      setCancellingShowtime(showtime);
                    }}
                  >
                    <Ban className="size-3.5" aria-hidden="true" />
                    Hủy suất
                  </Button>
                ) : null}

                {actions.canDelete ? (
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    aria-label={`Xóa ${label}`}
                    onClick={() => {
                      setFeedback(null);
                      setDeletingShowtime(showtime);
                    }}
                  >
                    <Trash2 className="size-3.5" aria-hidden="true" />
                    Xóa
                  </Button>
                ) : null}
              </div>

              {openBlockedByInactiveRoom ? (
                <p
                  id={openBlockedReasonId}
                  className="text-right text-xs font-medium text-amber-700 md:text-left dark:text-amber-300"
                >
                  Không thể mở bán vì phòng đang ngừng hoạt động.
                </p>
              ) : null}
            </div>
          );
        },
      },
    ],
    [
      movieById,
      cinemaById,
      roomById,
      moviesQuery.isPending,
      cinemasQuery.isPending,
      roomsLoading,
      describeShowtime,
    ],
  );

  async function handleFormSubmit(payload) {
    if (formDialog?.mode === 'edit' && formDialog.showtime) {
      const updated = await updateMutation.mutateAsync({
        showtimeId: formDialog.showtime.id,
        values: payload,
      });
      setFormDialog(null);
      setFeedback({
        type: 'success',
        message: `Đã cập nhật suất chiếu ${updated?.movie?.title ? `"${updated.movie.title}"` : 'nháp'}.`,
      });
      return;
    }

    const created = await createMutation.mutateAsync(payload);
    setFormDialog(null);
    setFeedback({
      type: 'success',
      message: `Đã tạo suất chiếu nháp ${created?.movie?.title ? `"${created.movie.title}"` : ''} lúc ${formatTime(created?.startsAt)}.`,
    });
  }

  async function handleConfirmOpenSale() {
    if (!liveOpeningShowtime) return;
    if (openSaleBlockedReason) {
      throw new Error(openSaleBlockedReason);
    }
    const summary = describeShowtime(liveOpeningShowtime);
    await changeStatusMutation.mutateAsync({
      showtimeId: liveOpeningShowtime.id,
      status: 'on_sale',
    });
    setFeedback({ type: 'success', message: `Đã mở bán suất chiếu ${summary}.` });
  }

  async function handleConfirmCancel() {
    if (!cancellingShowtime) return;
    const summary = describeShowtime(cancellingShowtime);
    await changeStatusMutation.mutateAsync({
      showtimeId: cancellingShowtime.id,
      status: 'cancelled',
    });
    setFeedback({ type: 'success', message: `Đã hủy suất chiếu ${summary}.` });
  }

  async function handleConfirmDelete() {
    if (!deletingShowtime) return;
    const summary = describeShowtime(deletingShowtime);
    await deleteMutation.mutateAsync(deletingShowtime.id);
    setFeedback({ type: 'success', message: `Đã xóa suất chiếu nháp ${summary}.` });
  }

  const lookupError = moviesQuery.error ?? cinemasQuery.error;

  return (
    <section className="mx-auto max-w-6xl space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-1.5">
          <div className="flex flex-wrap items-center gap-2.5">
            <span
              aria-hidden="true"
              className="h-6 w-1 shrink-0 rounded-full bg-[#b8860b] dark:bg-[#f5c518]"
            />
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Suất chiếu</h1>
            {access.isManager && managerCinemaName ? (
              <span className="inline-flex items-center gap-1.5 rounded-full border border-[#b8860b]/40 bg-[#f5c518]/12 px-2.5 py-0.5 text-xs font-medium text-[#7a5800] dark:border-[#f5c518]/40 dark:text-[#f5c518]">
                <Lock className="size-3" aria-hidden="true" />
                {managerCinemaName}
              </span>
            ) : null}
          </div>
          <p className="text-sm text-muted-foreground">
            {access.isManager
              ? 'Lập lịch, mở bán và quản lý suất chiếu trong cụm rạp được phân công (giờ Việt Nam).'
              : 'Lập lịch, mở bán, hủy và theo dõi trạng thái suất chiếu trên toàn hệ thống cụm rạp.'}
          </p>
        </div>

        <Button
          type="button"
          disabled={!access.canManage}
          className={GOLD_CTA_CLASS}
          onClick={() => {
            setFeedback(null);
            setFormDialog({ mode: 'create', showtime: null });
          }}
        >
          <Plus className="size-4" aria-hidden="true" />
          Thêm suất chiếu
        </Button>
      </div>

      {!access.canManage ? (
        <div
          role="alert"
          className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3.5 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <span>{access.error}</span>
        </div>
      ) : (
        <>
          <AdminFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

          {lookupError ? (
            <div
              role="alert"
              className="flex flex-col items-start justify-between gap-3 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 sm:flex-row sm:items-center dark:text-amber-200"
            >
              <div className="flex items-start gap-2.5">
                <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
                <span>
                  Không thể tải đầy đủ danh mục phim hoặc cụm rạp:{' '}
                  {getShowtimeApiErrorMessage(lookupError)}
                </span>
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0"
                onClick={() => {
                  moviesQuery.refetch();
                  cinemasQuery.refetch();
                }}
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                Tải lại danh mục
              </Button>
            </div>
          ) : null}

          <ShowtimeFilters
            table={table}
            access={access}
            movies={movies}
            cinemas={cinemas}
            moviesLoading={moviesQuery.isPending}
            cinemasLoading={cinemasQuery.isPending}
            timeRangeError={timeRangeError}
          />

          <DataTable
            title="Danh sách suất chiếu"
            columns={columns}
            data={timeRangeError ? [] : rows}
            meta={timeRangeError ? undefined : meta}
            table={table}
            loading={!timeRangeError && showtimesQuery.isPending}
            error={timeRangeError ? null : showtimesQuery.error}
            onRetry={() => showtimesQuery.refetch()}
          />

          <ShowtimeFormDialog
            key={formDialog ? `${formDialog.mode}-${formDialog.showtime?.id ?? 'new'}` : 'closed'}
            open={Boolean(formDialog)}
            showtime={formDialog?.showtime ?? null}
            access={access}
            movies={movies}
            cinemas={cinemas}
            moviesLoading={moviesQuery.isPending}
            cinemasLoading={cinemasQuery.isPending}
            onSubmit={handleFormSubmit}
            onClose={() => setFormDialog(null)}
          />

          <ShowtimeActionDialogs
            openingShowtime={liveOpeningShowtime}
            openSaleBlockedReason={openSaleBlockedReason}
            cancellingShowtime={cancellingShowtime}
            deletingShowtime={deletingShowtime}
            describeShowtime={describeShowtime}
            onConfirmOpenSale={handleConfirmOpenSale}
            onConfirmCancel={handleConfirmCancel}
            onConfirmDelete={handleConfirmDelete}
            onCloseOpenSale={() => setOpeningShowtime(null)}
            onCloseCancel={() => setCancellingShowtime(null)}
            onCloseDelete={() => setDeletingShowtime(null)}
          />
        </>
      )}
    </section>
  );
}
