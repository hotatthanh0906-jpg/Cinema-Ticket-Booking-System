import { useEffect, useRef, useState } from 'react';
import { AlertCircle, Loader2, Play } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { AdminDialog, ConfirmDialog, GOLD_CTA_CLASS } from '../cinemas/admin-dialog.jsx';
import { getShowtimeApiErrorMessage } from './showtime-admin-api.js';

function OpenSaleConfirmDialog({
  open,
  title,
  description,
  blockedReason = null,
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
    if (pendingRef.current || blockedReason) return;
    pendingRef.current = true;
    setIsPending(true);
    setErrorMessage(null);
    try {
      await onConfirm();
      onClose();
    } catch (error) {
      setErrorMessage(
        getShowtimeApiErrorMessage(error, 'Không thể mở bán suất chiếu. Vui lòng thử lại.'),
      );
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

        {blockedReason ? (
          <div
            role="alert"
            className="flex items-start gap-2.5 rounded-xl border border-amber-500/40 bg-amber-500/10 px-3.5 py-3 text-sm text-amber-900 dark:text-amber-200"
          >
            <AlertCircle className="mt-0.5 size-4 shrink-0" aria-hidden="true" />
            <span>{blockedReason}</span>
          </div>
        ) : null}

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
            Hủy
          </Button>
          <Button
            type="button"
            className={GOLD_CTA_CLASS}
            onClick={handleConfirm}
            disabled={isPending || Boolean(blockedReason)}
          >
            {isPending ? (
              <>
                <Loader2 className="size-4 animate-spin" aria-hidden="true" />
                Đang mở bán…
              </>
            ) : (
              <>
                <Play className="size-3.5" aria-hidden="true" />
                Mở bán ngay
              </>
            )}
          </Button>
        </div>
      </div>
    </AdminDialog>
  );
}

export function ShowtimeActionDialogs({
  openingShowtime,
  openSaleBlockedReason = null,
  cancellingShowtime,
  deletingShowtime,
  describeShowtime,
  onConfirmOpenSale,
  onConfirmCancel,
  onConfirmDelete,
  onCloseOpenSale,
  onCloseCancel,
  onCloseDelete,
}) {
  return (
    <>
      <OpenSaleConfirmDialog
        open={Boolean(openingShowtime)}
        title="Mở bán suất chiếu?"
        description={`Suất chiếu ${describeShowtime(openingShowtime)} sẽ chuyển sang trạng thái Đang mở bán và hiển thị cho khách đặt vé. Yêu cầu phòng chiếu đang hoạt động, đã cấu hình đủ quy tắc giá cho định dạng ${openingShowtime?.format ?? ''} và còn trước giờ bắt đầu.`}
        blockedReason={openSaleBlockedReason}
        onConfirm={onConfirmOpenSale}
        onClose={onCloseOpenSale}
      />

      <ConfirmDialog
        open={Boolean(cancellingShowtime)}
        title="Hủy suất chiếu?"
        description={
          cancellingShowtime?.status === 'on_sale'
            ? `Bạn có chắc muốn hủy suất đang mở bán ${describeShowtime(cancellingShowtime)}? Thao tác không thể hoàn tác và sẽ bị từ chối nếu suất đã có vé bán ra.`
            : `Bạn có chắc muốn hủy suất chiếu nháp ${describeShowtime(cancellingShowtime)}? Suất đã hủy không thể khôi phục hoặc mở bán lại.`
        }
        confirmLabel="Xác nhận hủy suất"
        onConfirm={onConfirmCancel}
        onClose={onCloseCancel}
      />

      <ConfirmDialog
        open={Boolean(deletingShowtime)}
        title="Xóa suất chiếu nháp?"
        description={`Thao tác này sẽ xóa vĩnh viễn suất chiếu ${describeShowtime(deletingShowtime)} và không thể hoàn tác.`}
        confirmLabel="Xóa suất chiếu"
        onConfirm={onConfirmDelete}
        onClose={onCloseDelete}
      />
    </>
  );
}
