import { useCallback, useContext, useEffect, useMemo, useReducer, useRef, useState } from 'react';
import { UNSAFE_DataRouterContext, UNSAFE_DataRouterStateContext } from 'react-router';
import {
  AlertCircle,
  AlertTriangle,
  ArrowLeft,
  Info,
  Loader2,
  RotateCcw,
  Save,
  Undo2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { SeatEditorCanvas } from './seat-editor-canvas.jsx';
import { SeatEditorDialogs, SeatNavigationBlocker } from './seat-editor-dialogs.jsx';
import {
  DEFAULT_GRID_COLS,
  DEFAULT_GRID_ROWS,
  normalizeInitialRoom,
  paintCell,
  planGridResize,
} from './seat-editor-model.js';
import { SeatEditorToolbar } from './seat-editor-toolbar.jsx';
import {
  areLayoutsEqual,
  countSeatsByType,
  createInitialEditorState,
  formatSaveError,
  seatEditorReducer,
  validateGridDimensions,
  validateSeatsForSave,
} from './seat-editor-validation.js';
import './seat-editor.css';

const ROOM_STATUS_LABEL = {
  active: 'Hoạt động',
  inactive: 'Ngừng hoạt động',
};

export function SeatEditor({ room, onSave, onClose }) {
  const initial = useMemo(() => normalizeInitialRoom(room), [room]);
  const [state, dispatch] = useReducer(seatEditorReducer, initial, createInitialEditorState);
  const { baseline, draft, undoStack, rowsInput, colsInput } = state;

  const [activeTool, setActiveTool] = useState('standard');
  const [gridError, setGridError] = useState(null);
  const [notice, setNotice] = useState(null);
  const [saveError, setSaveError] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingDialog, setPendingDialog] = useState(null);

  const isMountedRef = useRef(true);
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
    };
  }, []);

  const dataRouterContext = useContext(UNSAFE_DataRouterContext);
  const dataRouterState = useContext(UNSAFE_DataRouterStateContext);
  const hasDataRouter = Boolean(dataRouterContext && dataRouterState);

  const isDirty = useMemo(
    () => !areLayoutsEqual(draft.seats, baseline.seats),
    [draft.seats, baseline.seats],
  );
  const counts = useMemo(() => countSeatsByType(draft.seats), [draft.seats]);
  const saveBlockedReason = initial.saveBlockedReason;
  const isSaveBlocked = Boolean(saveBlockedReason);
  const shouldWarnLeave = isDirty || isSubmitting;

  useEffect(() => {
    if (!shouldWarnLeave) return undefined;
    function handleBeforeUnload(event) {
      event.preventDefault();
      event.returnValue = '';
    }
    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [shouldWarnLeave]);

  const handleUndo = useCallback(() => {
    if (isSubmitting || undoStack.length === 0) return;
    dispatch({ type: 'UNDO' });
    setNotice(null);
    setSaveError(null);
    setGridError(null);
  }, [isSubmitting, undoStack.length]);

  useEffect(() => {
    function handleKeyDown(event) {
      if (isSubmitting || pendingDialog) return;
      const isUndoShortcut =
        (event.ctrlKey || event.metaKey) && !event.shiftKey && event.key.toLowerCase() === 'z';
      if (!isUndoShortcut) return;
      const tag = event.target?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (undoStack.length > 0) {
        event.preventDefault();
        handleUndo();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [handleUndo, isSubmitting, pendingDialog, undoStack.length]);

  const handlePaintCell = useCallback(
    (rowLabel, colNumber) => {
      if (isSubmitting) return;
      const result = paintCell(draft, rowLabel, colNumber, activeTool);
      if (result.changed) {
        dispatch({ type: 'APPLY_DRAFT', nextState: result.state, syncInputs: false });
        setNotice(null);
        setSaveError(null);
        setGridError(null);
      } else if (result.notice) {
        setNotice(result.notice);
      }
    },
    [activeTool, draft, isSubmitting],
  );

  function requestGridChange(mode) {
    if (isSubmitting) return;
    const parsed = validateGridDimensions(rowsInput, colsInput);
    if (!parsed.valid) {
      setGridError(parsed.error);
      return;
    }

    setGridError(null);
    const plan = planGridResize(draft, parsed.rows, parsed.cols, { mode });

    if (plan.isDestructive) {
      setPendingDialog({
        kind: 'grid',
        mode,
        rows: parsed.rows,
        cols: parsed.cols,
        removedSeatsCount: plan.removedSeatsCount,
        nextState: plan.nextState,
      });
      return;
    }

    dispatch({ type: 'APPLY_DRAFT', nextState: plan.nextState, syncInputs: true });
    setNotice(null);
    setSaveError(null);
  }

  function handleQuickCreateGrid() {
    if (isSubmitting) return;
    const plan = planGridResize(draft, DEFAULT_GRID_ROWS, DEFAULT_GRID_COLS, {
      mode: 'recreate',
    });
    dispatch({ type: 'APPLY_DRAFT', nextState: plan.nextState, syncInputs: true });
    setNotice(null);
    setSaveError(null);
    setGridError(null);
  }

  function handleRequestSave() {
    if (isSubmitting) return;
    if (isSaveBlocked) {
      setSaveError({
        status: 422,
        title: 'Đã khóa lưu sơ đồ ghế',
        message: saveBlockedReason,
        details: [],
      });
      return;
    }
    const validation = validateSeatsForSave(draft.seats);
    if (!validation.valid) {
      setSaveError({
        status: 422,
        title: 'Sơ đồ ghế chưa hợp lệ',
        message: validation.message,
        details: validation.details,
      });
      return;
    }
    setSaveError(null);
    setPendingDialog({
      kind: 'save',
      seats: validation.seats,
      counts: countSeatsByType(validation.seats),
    });
  }

  async function handleConfirmSave() {
    if (!pendingDialog || pendingDialog.kind !== 'save' || isSubmitting || isSaveBlocked) return;
    const payload = pendingDialog.seats;
    setIsSubmitting(true);
    setSaveError(null);

    try {
      await onSave?.(payload);
      if (!isMountedRef.current) return;
      dispatch({ type: 'MARK_SAVED', seats: payload });
      setNotice(null);
      setPendingDialog(null);
      setIsSubmitting(false);
    } catch (error) {
      if (!isMountedRef.current) return;
      setIsSubmitting(false);
      setPendingDialog(null);
      const formatted = formatSaveError(error);
      if (!formatted.ignored) {
        setSaveError(formatted);
      }
    }
  }

  function handleRequestBack() {
    if (isSubmitting) return;
    if (isDirty) {
      setPendingDialog({ kind: 'leave' });
      return;
    }
    onClose?.();
  }

  function handleConfirmDiscard() {
    dispatch({ type: 'DISCARD' });
    setGridError(null);
    setNotice(null);
    setSaveError(null);
    setPendingDialog(null);
  }

  function handleConfirmGrid() {
    if (pendingDialog?.kind !== 'grid') return;
    dispatch({ type: 'APPLY_DRAFT', nextState: pendingDialog.nextState, syncInputs: true });
    setNotice(null);
    setSaveError(null);
    setPendingDialog(null);
  }

  const roomName = room?.name?.trim() || 'Phòng chiếu';
  const roomStatusLabel = room?.status ? ROOM_STATUS_LABEL[room.status] : null;

  return (
    <div className="seat-editor mx-auto flex w-full max-w-6xl min-w-0 flex-col gap-4">
      <header className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border bg-card px-4 py-3.5 shadow-xs sm:px-5">
        <div className="flex min-w-0 flex-wrap items-center gap-3">
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={handleRequestBack}
            disabled={isSubmitting}
          >
            <ArrowLeft className="size-4" aria-hidden="true" />
            Quay lại
          </Button>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="truncate text-xl font-bold text-foreground sm:text-2xl">{roomName}</h1>
              {roomStatusLabel ? (
                <span className="inline-flex items-center rounded-full border border-border bg-muted px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                  {roomStatusLabel}
                </span>
              ) : null}
              {isDirty ? (
                <span
                  role="status"
                  className="inline-flex items-center gap-1 rounded-full border border-amber-500/40 bg-amber-500/12 px-2.5 py-0.5 text-xs font-semibold text-amber-700 dark:text-amber-300"
                >
                  <AlertTriangle className="size-3.5" aria-hidden="true" />
                  Chưa lưu thay đổi
                </span>
              ) : null}
            </div>
            <p className="text-xs text-muted-foreground">
              Chỉnh sửa sơ đồ ghế của phòng chiếu. Lưu sẽ thay thế toàn bộ danh sách ghế hiện có.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={handleUndo}
            disabled={isSubmitting || undoStack.length === 0}
          >
            <Undo2 className="size-4" aria-hidden="true" />
            Hoàn tác
          </Button>
          <Button
            type="button"
            variant="outline"
            size="lg"
            onClick={() => setPendingDialog({ kind: 'discard' })}
            disabled={isSubmitting || !isDirty}
          >
            <RotateCcw className="size-4" aria-hidden="true" />
            Hủy thay đổi
          </Button>
          <Button
            type="button"
            size="lg"
            onClick={handleRequestSave}
            disabled={isSubmitting || isSaveBlocked}
          >
            {isSubmitting ? (
              <Loader2 className="size-4 animate-spin" aria-hidden="true" />
            ) : (
              <Save className="size-4" aria-hidden="true" />
            )}
            {isSubmitting ? 'Đang lưu…' : 'Lưu sơ đồ'}
          </Button>
        </div>
      </header>

      <SeatEditorToolbar
        activeTool={activeTool}
        onSelectTool={(tool) => {
          setActiveTool(tool);
          setNotice(null);
        }}
        counts={counts}
        rowsInput={rowsInput}
        colsInput={colsInput}
        onRowsInputChange={(value) => {
          dispatch({ type: 'SET_ROWS_INPUT', value });
          setGridError(null);
        }}
        onColsInputChange={(value) => {
          dispatch({ type: 'SET_COLS_INPUT', value });
          setGridError(null);
        }}
        gridError={gridError}
        hasExistingSeats={draft.seats.length > 0}
        disabled={isSubmitting}
        onApplyGrid={() => requestGridChange('resize')}
        onRecreateGrid={() => requestGridChange('recreate')}
      />

      {isSaveBlocked ? (
        <div
          role="alert"
          data-testid="seat-source-block-alert"
          className="flex items-start gap-3 rounded-xl border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">Không thể lưu sơ đồ ghế do dữ liệu nguồn không hợp lệ</p>
            <p>{saveBlockedReason}</p>
          </div>
        </div>
      ) : null}

      {initial.displayWarnings.length > 0 ? (
        <div
          role="status"
          className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-800 dark:text-amber-200"
        >
          <Info className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="space-y-1">
            {initial.displayWarnings.map((warning) => (
              <p key={warning}>{warning}</p>
            ))}
          </div>
        </div>
      ) : null}

      {saveError ? (
        <div
          role="alert"
          className="flex items-start gap-3 rounded-xl border border-destructive/50 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
          <div className="min-w-0 flex-1 space-y-1">
            <p className="font-semibold">{saveError.title}</p>
            <p>{saveError.message}</p>
            {saveError.details.length > 0 ? (
              <ul className="list-disc space-y-0.5 pl-5 text-xs">
                {saveError.details.map((detail, idx) => (
                  <li key={`${detail.field}-${idx}`}>
                    {detail.field ? `${detail.field}: ` : ''}
                    {detail.message}
                  </li>
                ))}
              </ul>
            ) : null}
            <p className="text-xs opacity-90">
              Bản nháp hiện tại vẫn được giữ nguyên để bạn kiểm tra hoặc chỉnh sửa lại.
            </p>
          </div>
        </div>
      ) : null}

      {notice ? (
        <div
          role="status"
          aria-live="polite"
          className="flex items-center gap-2.5 rounded-xl border border-border bg-card px-4 py-2.5 text-sm text-foreground shadow-xs"
        >
          <Info className="size-4 shrink-0 text-primary" aria-hidden="true" />
          <span>{notice}</span>
        </div>
      ) : null}

      <SeatEditorCanvas
        rows={draft.rows}
        seats={draft.seats}
        gridCols={draft.gridCols}
        disabled={isSubmitting}
        onPaintCell={handlePaintCell}
        onQuickCreateGrid={handleQuickCreateGrid}
      />

      {hasDataRouter ? (
        <SeatNavigationBlocker shouldBlock={shouldWarnLeave} isSubmitting={isSubmitting} />
      ) : null}

      <SeatEditorDialogs
        pendingDialog={pendingDialog}
        roomName={roomName}
        isSubmitting={isSubmitting}
        onCancel={() => setPendingDialog(null)}
        onConfirmSave={handleConfirmSave}
        onConfirmGrid={handleConfirmGrid}
        onConfirmDiscard={handleConfirmDiscard}
        onConfirmLeave={() => {
          setPendingDialog(null);
          onClose?.();
        }}
      />
    </div>
  );
}
