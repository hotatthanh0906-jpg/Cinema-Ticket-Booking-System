import { useEffect } from 'react';
import { useBlocker } from 'react-router';
import { Dialog } from 'radix-ui';
import { AlertTriangle, Loader2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function SeatConfirmDialog({
  open,
  title,
  description,
  details = [],
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Hủy',
  variant = 'default',
  loading = false,
  onConfirm,
  onCancel,
}) {
  function handleOpenChange(nextOpen) {
    if (!nextOpen && !loading) {
      onCancel?.();
    }
  }

  return (
    <Dialog.Root open={open} onOpenChange={handleOpenChange}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/60 backdrop-blur-[2px]" />
        <Dialog.Content
          onEscapeKeyDown={(event) => {
            if (loading) event.preventDefault();
          }}
          onInteractOutside={(event) => {
            if (loading) event.preventDefault();
          }}
          className="fixed top-1/2 left-1/2 z-50 w-[min(calc(100vw-2rem),28rem)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-border bg-popover p-6 text-popover-foreground shadow-xl outline-none"
        >
          <div className="flex items-start gap-3">
            <div
              className={
                variant === 'destructive'
                  ? 'mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-destructive/15 text-destructive'
                  : 'mt-0.5 flex size-9 shrink-0 items-center justify-center rounded-xl bg-primary/15 text-primary'
              }
            >
              <AlertTriangle className="size-5" aria-hidden="true" />
            </div>
            <div className="min-w-0 flex-1 space-y-2">
              <Dialog.Title className="text-lg font-bold leading-snug text-foreground">
                {title}
              </Dialog.Title>
              <Dialog.Description className="text-sm leading-relaxed text-muted-foreground">
                {description}
              </Dialog.Description>
            </div>
          </div>

          {details.length > 0 ? (
            <ul className="mt-4 space-y-1 rounded-xl border border-border bg-muted/60 px-3.5 py-2.5 text-xs text-foreground">
              {details.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : null}

          <div className="mt-6 flex flex-wrap justify-end gap-2">
            <Button type="button" variant="outline" onClick={onCancel} disabled={loading}>
              {cancelLabel}
            </Button>
            <Button
              type="button"
              variant={variant === 'destructive' ? 'destructive' : 'default'}
              onClick={onConfirm}
              disabled={loading}
            >
              {loading ? <Loader2 className="size-4 animate-spin" aria-hidden="true" /> : null}
              {loading ? 'Đang lưu…' : confirmLabel}
            </Button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

export function SeatNavigationBlocker({ shouldBlock, isSubmitting }) {
  const blocker = useBlocker(shouldBlock);
  const isBlocked = blocker.state === 'blocked';

  useEffect(() => {
    if (!shouldBlock && blocker.state === 'blocked') {
      blocker.reset();
    }
  }, [shouldBlock, blocker]);

  return (
    <SeatConfirmDialog
      open={isBlocked}
      variant="destructive"
      title="Rời khỏi trang khi chưa lưu?"
      description="Bạn đang có thay đổi sơ đồ ghế chưa được lưu. Nếu rời khỏi trang này, toàn bộ chỉnh sửa hiện tại sẽ bị mất."
      confirmLabel="Rời khỏi trang"
      cancelLabel="Ở lại chỉnh sửa"
      loading={isSubmitting}
      onCancel={() => blocker.reset?.()}
      onConfirm={() => blocker.proceed?.()}
    />
  );
}

export function SeatEditorDialogs({
  pendingDialog,
  roomName,
  isSubmitting,
  onCancel,
  onConfirmSave,
  onConfirmGrid,
  onConfirmDiscard,
  onConfirmLeave,
}) {
  return (
    <>
      <SeatConfirmDialog
        open={pendingDialog?.kind === 'save'}
        title="Xác nhận thay thế toàn bộ sơ đồ ghế"
        description={`Lưu sơ đồ sẽ thay thế toàn bộ ghế hiện có của phòng "${roomName}". Bạn có chắc muốn tiếp tục?`}
        details={
          pendingDialog?.kind === 'save'
            ? [
                `Tổng số ghế mới: ${pendingDialog.counts.total} ghế`,
                `Chi tiết: ${pendingDialog.counts.standard} thường · ${pendingDialog.counts.vip} VIP · ${pendingDialog.counts.couple} đôi`,
              ]
            : []
        }
        confirmLabel="Xác nhận lưu"
        cancelLabel="Kiểm tra lại"
        loading={isSubmitting}
        onCancel={onCancel}
        onConfirm={onConfirmSave}
      />

      <SeatConfirmDialog
        open={pendingDialog?.kind === 'grid'}
        variant="destructive"
        title={
          pendingDialog?.mode === 'recreate'
            ? 'Tạo lại toàn bộ lưới ghế?'
            : 'Thay đổi kích thước sẽ xóa bớt ghế'
        }
        description={
          pendingDialog?.mode === 'recreate'
            ? `Tạo lưới mới ${pendingDialog?.rows} × ${pendingDialog?.cols} sẽ thay thế toàn bộ ${pendingDialog?.removedSeatsCount} ghế hiện có bằng ghế thường.`
            : `Thu gọn lưới về ${pendingDialog?.rows} × ${pendingDialog?.cols} sẽ xóa ${pendingDialog?.removedSeatsCount} ghế nằm ngoài phạm vi mới.`
        }
        confirmLabel="Tiếp tục thay đổi"
        cancelLabel="Hủy"
        onCancel={onCancel}
        onConfirm={onConfirmGrid}
      />

      <SeatConfirmDialog
        open={pendingDialog?.kind === 'discard'}
        variant="destructive"
        title="Hủy toàn bộ thay đổi chưa lưu?"
        description="Sơ đồ ghế sẽ được khôi phục về trạng thái đã lưu gần nhất. Các chỉnh sửa hiện tại sẽ bị mất."
        confirmLabel="Hủy thay đổi"
        cancelLabel="Tiếp tục chỉnh sửa"
        onCancel={onCancel}
        onConfirm={onConfirmDiscard}
      />

      <SeatConfirmDialog
        open={pendingDialog?.kind === 'leave'}
        variant="destructive"
        title="Rời khỏi trình chỉnh sửa?"
        description="Bạn có thay đổi sơ đồ ghế chưa lưu. Nếu quay lại danh sách phòng ngay bây giờ, các thay đổi này sẽ bị mất."
        confirmLabel="Rời khỏi không lưu"
        cancelLabel="Ở lại chỉnh sửa"
        onCancel={onCancel}
        onConfirm={onConfirmLeave}
      />
    </>
  );
}
