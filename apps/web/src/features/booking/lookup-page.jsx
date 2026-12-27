/**
 * Trang tra cứu và hủy vé bằng mã đặt chỗ + email (task 5.6): `/lookup`.
 * - Không đưa `code` hoặc `email` vào URL, `localStorage`, `sessionStorage` hay log.
 * - Khi người dùng đổi `code` hoặc `email`, xóa ngay kết quả cũ và hủy mọi request đang chạy;
 *   response đến muộn từ request cũ không được ghi đè state hiện tại.
 * - Chặn bấm đúp khi hủy; sau khi hủy thành công KHÔNG tự động gọi lại `lookup`
 *   (dùng chung hạn mức 5 req/phút/IP với `lookup`).
 * - `QrTicket.jsx` (PR #69) chưa có trên `main`: tạm hiển thị `ticketCode` dạng chữ.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Button } from '@/components/ui/button';
import { formatDateTime, formatVnd } from '@/lib/format.js';
import { bookingApi } from './booking-api.js';
import { lookupFormSchema } from './lookup-schema.js';

const DEFAULT_RETRY_AFTER_SECONDS = 60;
const NEUTRAL_NOT_FOUND_MESSAGE = 'Không tìm thấy đặt chỗ.';

const STATUS_LABELS = Object.freeze({
  pending_payment: 'Chờ thanh toán',
  confirmed: 'Đã xác nhận',
  expired: 'Đã hết hạn',
  cancelled: 'Đã hủy',
});

const TICKET_STATUS_LABELS = Object.freeze({
  valid: 'Chưa soát vé',
  checked_in: 'Đã soát vé',
  cancelled: 'Đã hủy',
});

function getRetryAfterSeconds(error) {
  const raw = error?.retryAfter ?? error?.headers?.get?.('Retry-After');
  const parsed = Number.parseInt(String(raw ?? ''), 10);
  return Number.isFinite(parsed) && parsed > 0 ? parsed : DEFAULT_RETRY_AFTER_SECONDS;
}

function getSafeErrorMessage(error, fallback) {
  if (typeof error?.status === 'number' && error.status >= 500) {
    return fallback;
  }
  if (typeof error?.message === 'string' && error.message.trim() !== '') {
    return error.message.trim();
  }
  return fallback;
}

export function LookupPage({
  lookupGuestBooking = bookingApi.lookupGuestBooking,
  cancelGuestBooking = bookingApi.cancelGuestBooking,
}) {
  const [booking, setBooking] = useState(null);
  const [activeCredentials, setActiveCredentials] = useState(null);
  const [lookupError, setLookupError] = useState(null);
  const [cancelError, setCancelError] = useState(null);
  const [isLookingUp, setIsLookingUp] = useState(false);
  const [isCancelling, setIsCancelling] = useState(false);
  const [confirmCancelOpen, setConfirmCancelOpen] = useState(false);

  const mountedRef = useRef(true);
  const lookupSeqRef = useRef(0);
  const cancelSeqRef = useRef(0);
  const lookupControllerRef = useRef(null);
  const cancelControllerRef = useRef(null);
  const cancellingRef = useRef(false);

  const {
    register,
    handleSubmit,
    setError,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(lookupFormSchema),
    defaultValues: { code: '', email: '' },
  });

  const abortLookup = useCallback(() => {
    if (lookupControllerRef.current) {
      lookupControllerRef.current.abort();
      lookupControllerRef.current = null;
    }
  }, []);

  const abortCancel = useCallback(() => {
    if (cancelControllerRef.current) {
      cancelControllerRef.current.abort();
      cancelControllerRef.current = null;
    }
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortLookup();
      abortCancel();
    };
  }, [abortLookup, abortCancel]);

  const handleCredentialChange = useCallback(() => {
    // Vô hiệu hóa mọi response tra cứu/hủy cũ đang bay và xóa kết quả hiển thị ngay khi đổi input.
    lookupSeqRef.current += 1;
    cancelSeqRef.current += 1;
    abortLookup();
    abortCancel();
    cancellingRef.current = false;
    setBooking(null);
    setActiveCredentials(null);
    setLookupError(null);
    setCancelError(null);
    setConfirmCancelOpen(false);
    setIsLookingUp(false);
    setIsCancelling(false);
  }, [abortLookup, abortCancel]);

  const runLookup = useCallback(
    async ({ code, email }, { preserveBooking = false } = {}) => {
      abortLookup();
      const seq = lookupSeqRef.current + 1;
      lookupSeqRef.current = seq;
      const controller = new AbortController();
      lookupControllerRef.current = controller;

      setIsLookingUp(true);
      setLookupError(null);
      setCancelError(null);
      setConfirmCancelOpen(false);

      try {
        const data = await lookupGuestBooking({
          code,
          email,
          signal: controller.signal,
        });
        if (!mountedRef.current || controller.signal.aborted || lookupSeqRef.current !== seq) {
          return;
        }
        setBooking(data);
        setActiveCredentials({ code, email });
      } catch (error) {
        if (!mountedRef.current || controller.signal.aborted || lookupSeqRef.current !== seq) {
          return;
        }
        const isTransientRefreshError =
          preserveBooking &&
          (error?.status === 429 ||
            (typeof error?.status === 'number' && error.status >= 500) ||
            typeof error?.status !== 'number' ||
            error.status === 0);

        if (!isTransientRefreshError) {
          setBooking(null);
          setActiveCredentials(null);
        }

        if (error?.status === 404) {
          setLookupError(NEUTRAL_NOT_FOUND_MESSAGE);
          return;
        }
        if (error?.status === 429) {
          const retryAfter = getRetryAfterSeconds(error);
          setLookupError(
            `Bạn tra cứu hoặc hủy vé quá nhanh. Vui lòng thử lại sau ${retryAfter} giây.`,
          );
          return;
        }
        if (error?.status === 422 && Array.isArray(error.details)) {
          let mapped = false;
          for (const detail of error.details) {
            if (detail.field === 'code' || detail.field === 'email') {
              setError(detail.field, { type: 'server', message: detail.message });
              mapped = true;
            }
          }
          if (!mapped) {
            setLookupError(getSafeErrorMessage(error, 'Thông tin tra cứu không hợp lệ.'));
          }
          return;
        }
        setLookupError(getSafeErrorMessage(error, 'Không thể tra cứu đặt chỗ. Vui lòng thử lại.'));
      } finally {
        if (lookupControllerRef.current === controller) {
          lookupControllerRef.current = null;
        }
        if (mountedRef.current && lookupSeqRef.current === seq) {
          setIsLookingUp(false);
        }
      }
    },
    [abortLookup, lookupGuestBooking, setError],
  );

  const onSubmit = handleSubmit((values) => {
    void runLookup(values);
  });

  const handleConfirmCancel = useCallback(async () => {
    if (!activeCredentials || cancellingRef.current) {
      return;
    }
    cancellingRef.current = true;
    const cancelSeq = cancelSeqRef.current + 1;
    cancelSeqRef.current = cancelSeq;
    setIsCancelling(true);
    setCancelError(null);

    const controller = new AbortController();
    cancelControllerRef.current = controller;

    try {
      const updated = await cancelGuestBooking({
        code: activeCredentials.code,
        email: activeCredentials.email,
        signal: controller.signal,
      });
      if (!mountedRef.current || controller.signal.aborted || cancelSeqRef.current !== cancelSeq) {
        return;
      }
      // Cập nhật thẳng từ response hủy — KHÔNG tự gọi lại lookup (chung hạn mức 5 req/phút/IP).
      setBooking(updated);
      setConfirmCancelOpen(false);
    } catch (error) {
      if (!mountedRef.current || controller.signal.aborted || cancelSeqRef.current !== cancelSeq) {
        return;
      }
      setConfirmCancelOpen(false);
      if (error?.status === 404) {
        setBooking(null);
        setActiveCredentials(null);
        setLookupError(NEUTRAL_NOT_FOUND_MESSAGE);
        return;
      }
      if (error?.status === 429) {
        const retryAfter = getRetryAfterSeconds(error);
        setCancelError(
          `Bạn tra cứu hoặc hủy vé quá nhanh. Vui lòng thử lại sau ${retryAfter} giây.`,
        );
        return;
      }
      if (error?.status === 409 && error?.code === 'CANCELLATION_NOT_ALLOWED') {
        // Giữ nguyên thông tin đặt chỗ/vé đang xem để khách vẫn kiểm tra được.
        setCancelError(
          getSafeErrorMessage(error, 'Đặt chỗ hiện không đủ điều kiện hủy theo chính sách.'),
        );
        return;
      }
      setCancelError(getSafeErrorMessage(error, 'Không thể hủy đặt chỗ. Vui lòng thử lại.'));
    } finally {
      if (cancelControllerRef.current === controller) {
        cancelControllerRef.current = null;
      }
      if (cancelSeqRef.current === cancelSeq) {
        cancellingRef.current = false;
        if (mountedRef.current) {
          setIsCancelling(false);
        }
      }
    }
  }, [activeCredentials, cancelGuestBooking]);

  const codeField = register('code', { onChange: handleCredentialChange });
  const emailField = register('email', { onChange: handleCredentialChange });

  const canCancel =
    booking && (booking.status === 'confirmed' || booking.status === 'pending_payment');
  const isRefundPending =
    booking?.status === 'cancelled' && Number(booking.refundAmount) < Number(booking.totalAmount);
  const isRefundCompleted =
    booking?.status === 'cancelled' && Number(booking.refundAmount) >= Number(booking.totalAmount);

  return (
    <main className="mx-auto max-w-3xl space-y-6 px-4 py-8">
      <header className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight text-foreground">Tra cứu vé</h1>
        <p className="text-sm text-muted-foreground">
          Nhập mã đặt chỗ và email đã dùng khi đặt vé để xem thông tin vé hoặc yêu cầu hủy.
        </p>
      </header>

      <form
        noValidate
        onSubmit={onSubmit}
        className="space-y-4 rounded-xl border border-border bg-card p-5 shadow-sm"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <label htmlFor="lookup-code" className="text-sm font-medium text-foreground">
              Mã đặt chỗ
            </label>
            <input
              id="lookup-code"
              type="text"
              autoComplete="off"
              placeholder="VD: CB7K9Q2M"
              aria-invalid={Boolean(errors.code)}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 font-mono text-sm uppercase text-foreground ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              {...codeField}
            />
            {errors.code ? (
              <p role="alert" className="text-xs text-destructive">
                {errors.code.message}
              </p>
            ) : null}
          </div>

          <div className="space-y-1.5">
            <label htmlFor="lookup-email" className="text-sm font-medium text-foreground">
              Email đặt vé
            </label>
            <input
              id="lookup-email"
              type="email"
              autoComplete="email"
              placeholder="an@example.com"
              aria-invalid={Boolean(errors.email)}
              className="flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 text-sm text-foreground ring-offset-background placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              {...emailField}
            />
            {errors.email ? (
              <p role="alert" className="text-xs text-destructive">
                {errors.email.message}
              </p>
            ) : null}
          </div>
        </div>

        {lookupError ? (
          <div
            role="alert"
            className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
          >
            {lookupError}
          </div>
        ) : null}

        <div className="flex flex-wrap items-center gap-3">
          <Button type="submit" disabled={isLookingUp}>
            {isLookingUp ? 'Đang tra cứu…' : 'Tra cứu vé'}
          </Button>
          <span className="text-xs text-muted-foreground">
            Giới hạn 5 lần tra cứu hoặc hủy mỗi phút theo địa chỉ IP.
          </span>
        </div>
      </form>

      {booking ? (
        <section
          aria-label="Thông tin đặt chỗ"
          className="space-y-5 rounded-xl border border-border bg-card p-5 shadow-sm"
        >
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border pb-4">
            <div>
              <p className="text-xs text-muted-foreground">Mã đặt chỗ</p>
              <p className="font-mono text-xl font-bold text-foreground">{booking.code}</p>
            </div>
            <span className="rounded-full border border-border bg-muted px-3 py-1 text-xs font-medium text-foreground">
              {STATUS_LABELS[booking.status] ?? booking.status}
            </span>
          </div>

          <dl className="grid gap-3 text-sm sm:grid-cols-2">
            <div>
              <dt className="text-muted-foreground">Phim</dt>
              <dd className="font-medium text-foreground">{booking.showtime.movieTitle}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Suất chiếu</dt>
              <dd className="font-medium text-foreground">
                {formatDateTime(booking.showtime.startsAt)}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Rạp / Phòng</dt>
              <dd className="font-medium text-foreground">
                {booking.showtime.cinemaName} — {booking.showtime.roomName}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Định dạng</dt>
              <dd className="font-medium text-foreground">{booking.showtime.format}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Email liên hệ</dt>
              <dd className="font-mono text-foreground">{booking.contactEmail}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Số điện thoại</dt>
              <dd className="font-mono text-foreground">{booking.contactPhone}</dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Ghế</dt>
              <dd className="font-medium text-foreground">
                {booking.seats.map((seat) => seat.label).join(', ')}
              </dd>
            </div>
            <div>
              <dt className="text-muted-foreground">Tổng tiền</dt>
              <dd className="font-semibold text-foreground">{formatVnd(booking.totalAmount)}</dd>
            </div>
          </dl>

          {isRefundPending ? (
            <div
              role="status"
              className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200"
            >
              <p>
                Đặt chỗ đã hủy — đang xử lý hoàn tiền{' '}
                <strong>{formatVnd(booking.totalAmount)}</strong>.
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={isLookingUp}
                onClick={() =>
                  activeCredentials && void runLookup(activeCredentials, { preserveBooking: true })
                }
              >
                Cập nhật trạng thái
              </Button>
            </div>
          ) : null}

          {isRefundCompleted ? (
            <div
              role="status"
              className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm text-emerald-900 dark:text-emerald-200"
            >
              Đã hoàn tiền <strong>{formatVnd(booking.refundAmount)}</strong>.
            </div>
          ) : null}

          {booking.status === 'confirmed' && booking.tickets?.length > 0 ? (
            <div className="space-y-3 border-t border-border pt-4">
              <h2 className="text-base font-semibold text-foreground">
                Mã vé điện tử ({booking.tickets.length} vé)
              </h2>
              <ul className="space-y-2">
                {booking.tickets.map((ticket) => (
                  <li
                    key={ticket.ticketCode}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-border bg-background px-4 py-3"
                  >
                    <div>
                      <p className="text-sm font-medium text-foreground">Ghế {ticket.seatLabel}</p>
                      <p className="font-mono text-sm font-semibold text-foreground">
                        {ticket.ticketCode}
                      </p>
                    </div>
                    <span className="rounded-full border border-border px-2.5 py-0.5 text-xs font-medium text-muted-foreground">
                      {TICKET_STATUS_LABELS[ticket.status] ?? ticket.status}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}

          {cancelError ? (
            <div
              role="alert"
              className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
            >
              {cancelError}
            </div>
          ) : null}

          {canCancel && !confirmCancelOpen ? (
            <div className="flex flex-wrap gap-3 border-t border-border pt-4">
              <Button
                type="button"
                variant="destructive"
                disabled={isCancelling}
                onClick={() => {
                  setCancelError(null);
                  setConfirmCancelOpen(true);
                }}
              >
                {booking.status === 'pending_payment' ? 'Hủy giữ chỗ' : 'Hủy vé'}
              </Button>
            </div>
          ) : null}

          {canCancel && confirmCancelOpen ? (
            <div
              role="region"
              aria-label="Xác nhận hủy đặt chỗ"
              className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/5 p-4"
            >
              <p className="text-sm text-foreground">
                {booking.status === 'confirmed'
                  ? `Bạn chắc chắn muốn hủy đặt chỗ ${booking.code}? Ghế sẽ được giải phóng và hệ thống sẽ hoàn 100% (${formatVnd(booking.totalAmount)}).`
                  : `Bạn chắc chắn muốn hủy giữ chỗ ${booking.code}? Ghế sẽ được nhả ngay và đơn chuyển sang trạng thái hết hạn (không phát sinh hoàn tiền).`}
              </p>
              <div className="flex flex-wrap gap-3">
                <Button
                  type="button"
                  variant="destructive"
                  disabled={isCancelling}
                  onClick={() => void handleConfirmCancel()}
                >
                  {isCancelling ? 'Đang hủy…' : 'Xác nhận hủy'}
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isCancelling}
                  onClick={() => setConfirmCancelOpen(false)}
                >
                  Giữ lại đặt chỗ
                </Button>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}
    </main>
  );
}

export const Component = LookupPage;
export default LookupPage;
