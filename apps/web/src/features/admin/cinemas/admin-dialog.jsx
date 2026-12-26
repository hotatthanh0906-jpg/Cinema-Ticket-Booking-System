import { useCallback, useContext, useEffect, useId, useRef, useState } from 'react';
import { UNSAFE_DataRouterContext, UNSAFE_DataRouterStateContext, useBlocker } from 'react-router';
import { AlertCircle, AlertTriangle, CheckCircle2, Loader2, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { cn } from '@/lib/utils';
import { getApiErrorMessage } from './cinema-admin-api.js';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not(:disabled)',
  'input:not(:disabled):not([type="hidden"])',
  'select:not(:disabled)',
  'textarea:not(:disabled)',
  '[tabindex]:not([tabindex="-1"])',
].join(', ');

function getFocusableElements(container) {
  if (!container) return [];
  return Array.from(container.querySelectorAll(FOCUSABLE_SELECTOR)).filter((element) => {
    if (!(element instanceof HTMLElement)) return false;
    if (element.hidden || element.matches(':disabled')) return false;
    if (element.closest('[hidden], [inert], [aria-hidden="true"]')) return false;
    const style = window.getComputedStyle(element);
    return style.display !== 'none' && style.visibility !== 'hidden';
  });
}

function DialogNavigationBlocker({ shouldBlock, isBusy, onBlockedChange }) {
  const blocker = useBlocker(
    useCallback(
      ({ currentLocation, nextLocation }) =>
        shouldBlock &&
        (currentLocation.pathname !== nextLocation.pathname ||
          currentLocation.search !== nextLocation.search ||
          currentLocation.hash !== nextLocation.hash),
      [shouldBlock],
    ),
  );

  useEffect(() => {
    if (blocker.state === 'blocked' && isBusy) {
      blocker.reset();
      onBlockedChange(null);
      return;
    }
    onBlockedChange(blocker.state === 'blocked' ? blocker : null);
  }, [blocker, isBusy, onBlockedChange]);

  useEffect(() => () => onBlockedChange(null), [onBlockedChange]);

  return null;
}

export const GOLD_CTA_CLASS =
  'border-[#f5c518] bg-[#f5c518] font-semibold text-[#111318] shadow-xs hover:bg-[#e2b412] focus-visible:ring-[#f5c518]/60';

export const ADMIN_INPUT_CLASS =
  'h-10 w-full rounded-lg border border-input bg-background px-3 text-sm text-foreground placeholder:text-muted-foreground transition-colors focus-visible:border-ring focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-60 aria-invalid:border-destructive aria-invalid:focus-visible:ring-destructive/30';

export function AdminDialog({
  open,
  title,
  description,
  isDirty = false,
  isBusy = false,
  role = 'dialog',
  onClose,
  children,
  maxWidthClass = 'max-w-lg',
}) {
  const titleId = useId();
  const descId = useId();
  const panelRef = useRef(null);
  const previousFocusRef = useRef(null);
  const [showDiscardPrompt, setShowDiscardPrompt] = useState(false);
  const [blockedNavigation, setBlockedNavigation] = useState(null);

  const dataRouterContext = useContext(UNSAFE_DataRouterContext);
  const dataRouterState = useContext(UNSAFE_DataRouterStateContext);
  const hasDataRouter = Boolean(dataRouterContext && dataRouterState);
  const shouldBlockNavigation = open && hasDataRouter && (isDirty || isBusy);
  const isDiscardPromptVisible = showDiscardPrompt || Boolean(blockedNavigation);

  const requestClose = useCallback(() => {
    if (isBusy) return;
    if (isDirty) {
      setShowDiscardPrompt(true);
      return;
    }
    setShowDiscardPrompt(false);
    onClose();
  }, [isBusy, isDirty, onClose]);

  const handleStayEditing = useCallback(() => {
    setShowDiscardPrompt(false);
    if (blockedNavigation?.state === 'blocked') {
      blockedNavigation.reset();
    }
    setBlockedNavigation(null);
  }, [blockedNavigation]);

  const handleConfirmDiscard = useCallback(() => {
    if (isBusy) return;
    const pendingBlocker = blockedNavigation;
    setShowDiscardPrompt(false);
    setBlockedNavigation(null);
    if (pendingBlocker?.state === 'blocked') {
      pendingBlocker.proceed();
    }
    onClose();
  }, [blockedNavigation, isBusy, onClose]);

  useEffect(() => {
    if (!open) {
      setShowDiscardPrompt(false);
      setBlockedNavigation(null);
      return undefined;
    }

    previousFocusRef.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    const panel = panelRef.current;
    if (panel) {
      const firstField = panel.querySelector(
        'input:not(:disabled):not([type="hidden"]), select:not(:disabled), textarea:not(:disabled)',
      );
      if (firstField instanceof HTMLElement) {
        firstField.focus();
      } else {
        const focusables = getFocusableElements(panel);
        if (focusables[0]) {
          focusables[0].focus();
        } else {
          panel.focus();
        }
      }
    }

    return () => {
      if (previousFocusRef.current && document.contains(previousFocusRef.current)) {
        previousFocusRef.current.focus();
      }
    };
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;

    function handleKeyDown(event) {
      if (event.key === 'Escape') {
        event.preventDefault();
        requestClose();
        return;
      }

      if (event.key === 'Tab') {
        const panel = panelRef.current;
        if (!panel) return;
        const focusables = getFocusableElements(panel);
        if (focusables.length === 0) {
          event.preventDefault();
          panel.focus();
          return;
        }

        const first = focusables[0];
        const last = focusables[focusables.length - 1];
        const active = document.activeElement;
        const insidePanel = active instanceof Node && panel.contains(active);

        if (event.shiftKey) {
          if (!insidePanel || active === first || active === panel) {
            event.preventDefault();
            last.focus();
          }
        } else if (!insidePanel || active === last) {
          event.preventDefault();
          first.focus();
        }
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, requestClose]);

  useEffect(() => {
    if (!open || (!isDirty && !isBusy)) return undefined;

    function handleBeforeUnload(event) {
      event.preventDefault();
      event.returnValue = '';
    }

    window.addEventListener('beforeunload', handleBeforeUnload);
    return () => window.removeEventListener('beforeunload', handleBeforeUnload);
  }, [open, isDirty, isBusy]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) {
          requestClose();
        }
      }}
    >
      {shouldBlockNavigation ? (
        <DialogNavigationBlocker
          shouldBlock={shouldBlockNavigation}
          isBusy={isBusy}
          onBlockedChange={setBlockedNavigation}
        />
      ) : null}

      <div
        ref={panelRef}
        role={role}
        aria-modal="true"
        aria-labelledby={titleId}
        aria-describedby={description ? descId : undefined}
        tabIndex={-1}
        className={cn(
          'relative w-full overflow-hidden rounded-2xl border border-border bg-card text-card-foreground shadow-2xl outline-none',
          maxWidthClass,
        )}
      >
        <div className="flex items-start justify-between gap-4 border-b border-border px-5 py-4 sm:px-6">
          <div className="min-w-0 space-y-1">
            <div className="flex items-center gap-2.5">
              <span
                aria-hidden="true"
                className="h-5 w-1 shrink-0 rounded-full bg-[#b8860b] dark:bg-[#f5c518]"
              />
              <h2 id={titleId} className="text-lg font-bold tracking-tight text-foreground">
                {title}
              </h2>
            </div>
            {description ? (
              <p id={descId} className="text-sm text-muted-foreground">
                {description}
              </p>
            ) : null}
          </div>

          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={requestClose}
            disabled={isBusy}
            aria-label="Đóng hộp thoại"
            className="shrink-0 text-muted-foreground hover:text-foreground"
          >
            <X className="size-4" aria-hidden="true" />
          </Button>
        </div>

        {isDiscardPromptVisible ? (
          <div
            role="alert"
            className="flex flex-col gap-3 border-b border-amber-500/35 bg-amber-500/10 px-5 py-3.5 text-sm sm:flex-row sm:items-center sm:justify-between sm:px-6"
          >
            <div className="flex items-start gap-2.5 text-foreground">
              <AlertTriangle
                className="mt-0.5 size-4 shrink-0 text-amber-600 dark:text-[#f5c518]"
                aria-hidden="true"
              />
              <p>Bạn có thay đổi chưa lưu. Bạn có chắc muốn đóng biểu mẫu không?</p>
            </div>
            <div className="flex shrink-0 items-center justify-end gap-2">
              <Button type="button" variant="outline" size="sm" onClick={handleStayEditing}>
                Tiếp tục sửa
              </Button>
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={isBusy}
                onClick={handleConfirmDiscard}
              >
                Bỏ thay đổi
              </Button>
            </div>
          </div>
        ) : null}

        <div className="max-h-[calc(100dvh-10rem)] overflow-y-auto px-5 py-5 sm:px-6">
          {typeof children === 'function' ? children({ requestClose }) : children}
        </div>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = 'Xác nhận xóa',
  cancelLabel = 'Hủy',
  onConfirm,
  onClose,
}) {
  const pendingRef = useRef(false);
  const [isPending, setIsPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState(null);

  useEffect(() => {
    if (!open) {
      pendingRef.current = false;
      setIsPending(false);
      setErrorMessage(null);
    }
  }, [open]);

  async function handleConfirm() {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setIsPending(true);
    setErrorMessage(null);
    try {
      await onConfirm();
      onClose();
    } catch (error) {
      setErrorMessage(getApiErrorMessage(error, 'Không thể hoàn tất thao tác. Vui lòng thử lại.'));
    } finally {
      pendingRef.current = false;
      setIsPending(false);
    }
  }

  return (
    <AdminDialog
      open={open}
      role="alertdialog"
      title={title}
      isBusy={isPending}
      onClose={onClose}
      maxWidthClass="max-w-md"
    >
      <div className="space-y-4">
        <p className="text-sm leading-relaxed text-muted-foreground">{description}</p>

        {errorMessage ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-destructive/40 bg-destructive/10 px-3.5 py-3 text-sm text-destructive"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{errorMessage}</span>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
          <Button type="button" variant="outline" onClick={onClose} disabled={isPending}>
            {cancelLabel}
          </Button>
          <Button type="button" variant="destructive" onClick={handleConfirm} disabled={isPending}>
            {isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Đang xử lý…
              </>
            ) : (
              confirmLabel
            )}
          </Button>
        </div>
      </div>
    </AdminDialog>
  );
}

export function AdminFeedbackBanner({ feedback, onDismiss }) {
  if (!feedback) return null;

  const isError = feedback.type === 'error';

  return (
    <div
      role={isError ? 'alert' : 'status'}
      aria-live={isError ? 'assertive' : 'polite'}
      className={cn(
        'flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm',
        isError
          ? 'border-destructive/40 bg-destructive/10 text-destructive'
          : 'border-emerald-600/30 bg-emerald-500/10 text-emerald-800 dark:border-[#f5c518]/35 dark:bg-[#f5c518]/10 dark:text-[#f5c518]',
      )}
    >
      <div className="flex items-start gap-2.5">
        {isError ? (
          <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        ) : (
          <CheckCircle2 className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
        )}
        <span className="font-medium">{feedback.message}</span>
      </div>

      {typeof onDismiss === 'function' ? (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Đóng thông báo"
          className="rounded-md p-0.5 opacity-75 transition-opacity hover:opacity-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
        >
          <X className="size-4" aria-hidden="true" />
        </button>
      ) : null}
    </div>
  );
}
