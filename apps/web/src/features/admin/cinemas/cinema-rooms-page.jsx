import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Building2,
  ChevronRight,
  DoorOpen,
  Grid3x3,
  Loader2,
  MapPin,
  Pencil,
  Phone,
  Plus,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { DataTable, useDataTable } from '@/components/data-table/index.js';
import { Button } from '@/components/ui/button';
import { ApiError } from '@/lib/api-error';
import { cn } from '@/lib/utils';
import { AdminFeedbackBanner, ConfirmDialog, GOLD_CTA_CLASS } from './admin-dialog.jsx';
import { ROOM_SORT_KEYS, getApiErrorMessage } from './cinema-admin-api.js';
import {
  areSeatLayoutsEqual,
  useAdminCinema,
  useAdminRoom,
  useAdminRooms,
  useCreateRoomMutation,
  useDeleteRoomMutation,
  useReplaceRoomSeatsMutation,
  useUpdateRoomMutation,
} from './cinema-admin-queries.js';
import { RoomFormDialog } from './room-form-dialog.jsx';
import { normalizeInitialRoom } from './seat-editor-model.js';
import { SeatEditor } from './seat-editor.jsx';

function RoomStatusBadge({ status }) {
  const isActive = status === 'active';
  return (
    <span
      className={cn(
        'inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-xs font-medium',
        isActive
          ? 'border-emerald-600/30 bg-emerald-500/10 text-emerald-700 dark:border-emerald-400/30 dark:bg-emerald-400/10 dark:text-emerald-300'
          : 'border-border bg-muted text-muted-foreground',
      )}
    >
      <span
        aria-hidden="true"
        className={cn('size-1.5 rounded-full', isActive ? 'bg-emerald-500' : 'bg-muted-foreground')}
      />
      {isActive ? 'Đang hoạt động' : 'Ngừng hoạt động'}
    </span>
  );
}

export function Component() {
  const { cinemaId = '' } = useParams();

  const table = useDataTable({
    sortKeys: ROOM_SORT_KEYS,
    defaultSort: 'name:asc',
  });

  const sessionCounterRef = useRef(0);
  const reloadRequestRef = useRef(0);
  const activeSessionRef = useRef(null);
  const isMountedRef = useRef(true);
  const [formDialog, setFormDialog] = useState(null);
  const [deletingRoom, setDeletingRoom] = useState(null);
  const [seatEditorSession, setSeatEditorSession] = useState(null);
  const [sessionBaseline, setSessionBaseline] = useState(null);
  const [isReloadingLatest, setIsReloadingLatest] = useState(false);
  const [reloadError, setReloadError] = useState(null);
  const [feedback, setFeedback] = useState(null);

  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    activeSessionRef.current = null;
    reloadRequestRef.current += 1;
    setFormDialog(null);
    setDeletingRoom(null);
    setSeatEditorSession(null);
    setSessionBaseline(null);
    setIsReloadingLatest(false);
    setReloadError(null);
    setFeedback(null);
  }, [cinemaId]);

  const cinemaQuery = useAdminCinema(cinemaId);
  const roomsQuery = useAdminRooms(cinemaId, table.query);
  const roomDetailQuery = useAdminRoom(
    seatEditorSession?.roomId ?? null,
    seatEditorSession?.sessionId,
  );

  useEffect(() => {
    if (!seatEditorSession) {
      setSessionBaseline(null);
      return;
    }
    if (
      roomDetailQuery.data?.id &&
      roomDetailQuery.data.id === seatEditorSession.roomId &&
      (!sessionBaseline || sessionBaseline.sessionId !== seatEditorSession.sessionId)
    ) {
      setSessionBaseline({
        sessionId: seatEditorSession.sessionId,
        reloadCount: 0,
        room: roomDetailQuery.data,
      });
    }
  }, [seatEditorSession, roomDetailQuery.data, sessionBaseline]);

  const activeBaseline =
    seatEditorSession && sessionBaseline?.sessionId === seatEditorSession.sessionId
      ? sessionBaseline.room
      : null;

  const latestServerRoom =
    seatEditorSession && roomDetailQuery.data?.id === seatEditorSession.roomId
      ? roomDetailQuery.data
      : null;

  const hasServerLayoutChanged = Boolean(
    activeBaseline &&
    latestServerRoom &&
    !areSeatLayoutsEqual(activeBaseline.seats, latestServerRoom.seats),
  );

  const openSeatEditorSession = useCallback((roomId) => {
    sessionCounterRef.current += 1;
    reloadRequestRef.current += 1;
    const nextSession = { roomId, sessionId: sessionCounterRef.current };
    activeSessionRef.current = nextSession;
    setSessionBaseline(null);
    setIsReloadingLatest(false);
    setReloadError(null);
    setSeatEditorSession(nextSession);
  }, []);

  const createMutation = useCreateRoomMutation(cinemaId);
  const updateMutation = useUpdateRoomMutation(cinemaId);
  const deleteMutation = useDeleteRoomMutation(cinemaId);
  const replaceSeatsMutation = useReplaceRoomSeatsMutation(cinemaId);

  const cinema = cinemaQuery.data ?? null;

  const columns = useMemo(
    () => [
      {
        key: 'name',
        label: 'Tên phòng',
        sortable: true,
        render: (room) => (
          <span className="inline-flex items-center gap-2 font-semibold text-foreground">
            <DoorOpen
              className="size-4 shrink-0 text-[#b8860b] dark:text-[#f5c518]"
              aria-hidden="true"
            />
            <span>{room.name}</span>
          </span>
        ),
      },
      {
        key: 'status',
        label: 'Trạng thái',
        sortable: true,
        render: (room) => <RoomStatusBadge status={room.status} />,
      },
      {
        key: 'actions',
        label: 'Thao tác',
        render: (room) => (
          <div className="flex flex-wrap items-center justify-end gap-1.5 md:justify-start">
            <Button
              type="button"
              variant="outline"
              size="sm"
              aria-label={`Sơ đồ ghế ${room.name}`}
              className="hover:border-[#b8860b]/60 dark:hover:border-[#f5c518]/60"
              onClick={() => {
                setFeedback(null);
                openSeatEditorSession(room.id);
              }}
            >
              <Grid3x3 className="size-3.5" aria-hidden="true" />
              Sơ đồ ghế
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Sửa phòng ${room.name}`}
              onClick={() => {
                setFeedback(null);
                setFormDialog({ mode: 'edit', room });
              }}
            >
              <Pencil className="size-3.5" aria-hidden="true" />
              Sửa
            </Button>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              aria-label={`Xóa phòng ${room.name}`}
              onClick={() => {
                setFeedback(null);
                setDeletingRoom(room);
              }}
            >
              <Trash2 className="size-3.5" aria-hidden="true" />
              Xóa
            </Button>
          </div>
        ),
      },
    ],
    [openSeatEditorSession],
  );

  async function handleFormSubmit(payload) {
    if (formDialog?.mode === 'edit' && formDialog.room) {
      const updated = await updateMutation.mutateAsync({
        roomId: formDialog.room.id,
        values: payload,
      });
      setFormDialog(null);
      setFeedback({
        type: 'success',
        message: `Đã cập nhật phòng "${updated?.name ?? payload.name}".`,
      });
      return;
    }

    const created = await createMutation.mutateAsync(payload);
    setFormDialog(null);
    setFeedback({
      type: 'success',
      message: `Đã tạo phòng "${created?.name ?? payload.name}".`,
    });
  }

  async function handleConfirmDelete() {
    if (!deletingRoom) return;
    const targetName = deletingRoom.name;
    await deleteMutation.mutateAsync(deletingRoom.id);
    setFeedback({
      type: 'success',
      message: `Đã xóa phòng "${targetName}".`,
    });
  }

  async function handleSaveSeats(seats) {
    if (!seatEditorSession || !activeBaseline) {
      throw new ApiError({
        status: 409,
        code: 'INVALID_STATE',
        message: 'Phiên chỉnh sửa sơ đồ ghế không còn hợp lệ. Vui lòng mở lại phòng chiếu.',
      });
    }

    if (hasServerLayoutChanged) {
      throw new ApiError({
        status: 409,
        code: 'INVALID_STATE',
        message:
          'Sơ đồ ghế trên máy chủ đã thay đổi sau khi bạn mở phòng này. Vui lòng tải lại bản mới nhất trước khi lưu để tránh ghi đè.',
      });
    }

    let latestRoom;
    try {
      const refetchResult = await roomDetailQuery.refetch({ throwOnError: true });
      latestRoom = refetchResult.data;
    } catch (error) {
      if (error instanceof ApiError) {
        throw error;
      }
      throw new ApiError({
        status: 0,
        message:
          'Không thể kiểm tra phiên bản sơ đồ ghế mới nhất trên máy chủ trước khi lưu. Vui lòng thử lại.',
      });
    }

    if (!latestRoom || !areSeatLayoutsEqual(activeBaseline.seats, latestRoom.seats)) {
      throw new ApiError({
        status: 409,
        code: 'INVALID_STATE',
        message:
          'Sơ đồ ghế trên máy chủ đã thay đổi sau khi bạn mở phòng này. Vui lòng tải lại bản mới nhất trước khi lưu để tránh ghi đè.',
      });
    }

    const saved = await replaceSeatsMutation.mutateAsync({
      roomId: activeBaseline.id,
      seats,
    });
    activeSessionRef.current = null;
    reloadRequestRef.current += 1;
    setSeatEditorSession(null);
    setSessionBaseline(null);
    setIsReloadingLatest(false);
    setReloadError(null);
    setFeedback({
      type: 'success',
      message: `Đã lưu sơ đồ ghế cho phòng "${saved?.name ?? activeBaseline.name}".`,
    });
    return saved;
  }

  function handleCloseSeatEditor() {
    activeSessionRef.current = null;
    reloadRequestRef.current += 1;
    setSeatEditorSession(null);
    setSessionBaseline(null);
    setIsReloadingLatest(false);
    setReloadError(null);
  }

  async function handleReloadLatestSeatLayout() {
    if (!seatEditorSession || !activeBaseline || isReloadingLatest) return;
    const targetSessionId = seatEditorSession.sessionId;
    const targetRoomId = seatEditorSession.roomId;
    reloadRequestRef.current += 1;
    const requestId = reloadRequestRef.current;

    setIsReloadingLatest(true);
    setReloadError(null);

    try {
      const refetchResult = await roomDetailQuery.refetch({ throwOnError: true });
      if (
        !isMountedRef.current ||
        reloadRequestRef.current !== requestId ||
        activeSessionRef.current?.sessionId !== targetSessionId ||
        activeSessionRef.current?.roomId !== targetRoomId
      ) {
        return;
      }

      const latestRoom = refetchResult.data;
      if (!latestRoom || latestRoom.id !== targetRoomId) {
        setReloadError(
          'Không thể xác minh dữ liệu phòng mới nhất từ máy chủ. Bản nháp hiện tại của bạn vẫn được giữ nguyên.',
        );
        return;
      }

      const normalized = normalizeInitialRoom(latestRoom);
      if (normalized.hasInvalidSource) {
        setReloadError(
          `${normalized.saveBlockedReason ?? 'Dữ liệu sơ đồ ghế mới nhất từ máy chủ không hợp lệ.'} Bản nháp hiện tại của bạn vẫn được giữ nguyên.`,
        );
        return;
      }

      setSessionBaseline((prev) => ({
        sessionId: targetSessionId,
        reloadCount: (prev?.sessionId === targetSessionId ? prev.reloadCount : 0) + 1,
        room: latestRoom,
      }));
    } catch (error) {
      if (
        !isMountedRef.current ||
        reloadRequestRef.current !== requestId ||
        activeSessionRef.current?.sessionId !== targetSessionId ||
        activeSessionRef.current?.roomId !== targetRoomId
      ) {
        return;
      }
      setReloadError(
        `${getApiErrorMessage(error, 'Không thể tải lại sơ đồ ghế mới nhất từ máy chủ.')} Bản nháp hiện tại của bạn vẫn được giữ nguyên.`,
      );
    } finally {
      if (isMountedRef.current && reloadRequestRef.current === requestId) {
        setIsReloadingLatest(false);
      }
    }
  }

  if (seatEditorSession) {
    if (!activeBaseline) {
      if (
        roomDetailQuery.isPending ||
        roomDetailQuery.isFetching ||
        roomDetailQuery.data?.id === seatEditorSession.roomId
      ) {
        return (
          <section className="mx-auto max-w-6xl">
            <div
              role="status"
              aria-live="polite"
              className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-border bg-card px-6 py-14 text-center shadow-xs"
            >
              <Loader2
                className="size-6 animate-spin text-[#b8860b] dark:text-[#f5c518]"
                aria-hidden="true"
              />
              <p className="text-sm font-medium text-foreground">
                Đang tải chi tiết phòng và sơ đồ ghế…
              </p>
              <Button type="button" variant="outline" size="sm" onClick={handleCloseSeatEditor}>
                <ArrowLeft className="size-3.5" aria-hidden="true" />
                Quay lại danh sách phòng
              </Button>
            </div>
          </section>
        );
      }

      return (
        <section className="mx-auto max-w-6xl">
          <div
            role="alert"
            className="flex flex-col items-center justify-center gap-4 rounded-2xl border border-destructive/40 bg-card px-6 py-12 text-center shadow-xs"
          >
            <AlertCircle className="size-7 text-destructive" aria-hidden="true" />
            <div className="space-y-1">
              <p className="text-base font-semibold text-foreground">
                Không thể tải sơ đồ ghế của phòng
              </p>
              <p className="max-w-md text-sm text-muted-foreground">
                {getApiErrorMessage(roomDetailQuery.error)}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Button type="button" variant="outline" size="sm" onClick={handleCloseSeatEditor}>
                <ArrowLeft className="size-3.5" aria-hidden="true" />
                Quay lại danh sách phòng
              </Button>
              <Button
                type="button"
                size="sm"
                className={GOLD_CTA_CLASS}
                onClick={() => roomDetailQuery.refetch()}
              >
                <RefreshCw className="size-3.5" aria-hidden="true" />
                Thử lại
              </Button>
            </div>
          </div>
        </section>
      );
    }

    return (
      <section className="mx-auto max-w-6xl space-y-4">
        {hasServerLayoutChanged ? (
          <div
            role="alert"
            className="flex flex-col items-start justify-between gap-3 rounded-xl border border-amber-500/45 bg-amber-500/10 px-4 py-3.5 text-sm text-amber-900 sm:flex-row sm:items-center dark:text-amber-200"
          >
            <div className="flex items-start gap-2.5">
              <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  Sơ đồ ghế trên máy chủ đã thay đổi sau khi bạn mở phòng này.
                </p>
                <p className="text-xs opacity-90">
                  Bản nháp hiện tại của bạn vẫn được giữ nguyên và sẽ không tự ghi đè dữ liệu mới
                  hơn. Tải lại bản mới nhất sẽ thay thế bản nháp bằng sơ đồ hiện có trên máy chủ.
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0"
              disabled={isReloadingLatest}
              onClick={handleReloadLatestSeatLayout}
            >
              <RefreshCw
                className={cn('size-3.5', isReloadingLatest && 'animate-spin')}
                aria-hidden="true"
              />
              {isReloadingLatest ? 'Đang tải lại…' : 'Tải lại bản mới nhất'}
            </Button>
          </div>
        ) : null}

        {reloadError || roomDetailQuery.isError ? (
          <div
            role="alert"
            className="flex flex-col items-start justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3.5 text-sm text-destructive sm:flex-row sm:items-center"
          >
            <div className="flex items-start gap-2.5">
              <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
              <div className="space-y-0.5">
                <p className="font-semibold">
                  {reloadError
                    ? 'Không thể tải lại sơ đồ ghế mới nhất từ máy chủ.'
                    : 'Không thể kiểm tra cập nhật mới nhất của sơ đồ ghế từ máy chủ.'}
                </p>
                <p className="text-xs opacity-90">
                  {reloadError ??
                    `${getApiErrorMessage(roomDetailQuery.error)} Bản nháp hiện tại của bạn vẫn được giữ nguyên.`}
                </p>
              </div>
            </div>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="shrink-0"
              disabled={reloadError ? isReloadingLatest : roomDetailQuery.isFetching}
              onClick={reloadError ? handleReloadLatestSeatLayout : () => roomDetailQuery.refetch()}
            >
              <RefreshCw
                className={cn(
                  'size-3.5',
                  (reloadError ? isReloadingLatest : roomDetailQuery.isFetching) && 'animate-spin',
                )}
                aria-hidden="true"
              />
              {(reloadError ? isReloadingLatest : roomDetailQuery.isFetching)
                ? 'Đang tải lại…'
                : 'Thử tải lại'}
            </Button>
          </div>
        ) : null}

        <SeatEditor
          key={`${seatEditorSession.roomId}-${seatEditorSession.sessionId}-${sessionBaseline.reloadCount}`}
          room={activeBaseline}
          onSave={handleSaveSeats}
          onClose={handleCloseSeatEditor}
        />
      </section>
    );
  }

  const rows = roomsQuery.data?.data ?? [];
  const meta = roomsQuery.data?.meta;
  const canCreateRoom = Boolean(cinemaId) && !cinemaQuery.isError;

  return (
    <section className="mx-auto max-w-6xl space-y-6">
      <nav aria-label="Đường dẫn" className="flex flex-wrap items-center gap-1.5 text-sm">
        <Link
          to="/admin/cinemas"
          className="font-medium text-muted-foreground transition-colors hover:text-foreground focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          Cụm rạp
        </Link>
        <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span aria-current="page" className="font-medium text-foreground">
          {cinema?.name ?? 'Phòng chiếu'}
        </span>
      </nav>

      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0 space-y-2">
          <div className="flex items-center gap-2.5">
            <span
              aria-hidden="true"
              className="h-6 w-1 shrink-0 rounded-full bg-[#b8860b] dark:bg-[#f5c518]"
            />
            <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">Phòng và sơ đồ ghế</h1>
          </div>

          {cinema ? (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 text-sm text-muted-foreground">
              <span className="font-semibold text-foreground">{cinema.name}</span>
              {cinema.city ? (
                <span className="inline-flex items-center gap-1">
                  <Building2 className="size-3.5 shrink-0" aria-hidden="true" />
                  {cinema.city}
                </span>
              ) : null}
              {cinema.address ? (
                <span className="inline-flex items-center gap-1">
                  <MapPin className="size-3.5 shrink-0" aria-hidden="true" />
                  {cinema.address}
                </span>
              ) : null}
              {cinema.phone ? (
                <span className="inline-flex items-center gap-1 tabular-nums">
                  <Phone className="size-3.5 shrink-0" aria-hidden="true" />
                  {cinema.phone}
                </span>
              ) : null}
            </div>
          ) : cinemaQuery.isPending ? (
            <p className="text-sm text-muted-foreground">Đang tải thông tin cụm rạp…</p>
          ) : null}
        </div>

        <Button
          type="button"
          disabled={!canCreateRoom}
          className={GOLD_CTA_CLASS}
          onClick={() => {
            setFeedback(null);
            setFormDialog({ mode: 'create', room: null });
          }}
        >
          <Plus className="size-4" aria-hidden="true" />
          Thêm phòng chiếu
        </Button>
      </div>

      {cinemaQuery.isError ? (
        <div
          role="alert"
          className="flex flex-col items-start justify-between gap-3 rounded-xl border border-destructive/40 bg-destructive/10 px-4 py-3.5 text-sm text-destructive sm:flex-row sm:items-center"
        >
          <div className="flex items-start gap-2.5">
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{getApiErrorMessage(cinemaQuery.error, 'Không thể tải thông tin cụm rạp.')}</span>
          </div>
          <div className="flex shrink-0 items-center gap-2">
            <Button asChild variant="outline" size="sm">
              <Link to="/admin/cinemas">Về danh sách cụm rạp</Link>
            </Button>
            <Button type="button" variant="outline" size="sm" onClick={() => cinemaQuery.refetch()}>
              <RefreshCw className="size-3.5" aria-hidden="true" />
              Thử lại
            </Button>
          </div>
        </div>
      ) : null}

      <AdminFeedbackBanner feedback={feedback} onDismiss={() => setFeedback(null)} />

      <DataTable
        title="Danh sách phòng chiếu"
        columns={columns}
        data={rows}
        meta={meta}
        table={table}
        loading={roomsQuery.isPending}
        error={roomsQuery.error}
        onRetry={() => roomsQuery.refetch()}
      />

      <RoomFormDialog
        key={formDialog ? `${formDialog.mode}-${formDialog.room?.id ?? 'new'}` : 'closed'}
        open={Boolean(formDialog)}
        room={formDialog?.room ?? null}
        cinemaName={cinema?.name}
        onSubmit={handleFormSubmit}
        onClose={() => setFormDialog(null)}
      />

      <ConfirmDialog
        open={Boolean(deletingRoom)}
        title={`Xóa phòng "${deletingRoom?.name ?? ''}"?`}
        description="Thao tác này sẽ xóa vĩnh viễn phòng chiếu cùng toàn bộ sơ đồ ghế. Không thể xóa phòng đã có suất chiếu hoặc dữ liệu liên kết."
        confirmLabel="Xóa phòng"
        onConfirm={handleConfirmDelete}
        onClose={() => setDeletingRoom(null)}
      />
    </section>
  );
}
