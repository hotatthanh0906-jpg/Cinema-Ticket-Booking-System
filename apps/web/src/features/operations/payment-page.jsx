import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { formatDateTime, formatVnd } from '@/lib/format';
import { QrTicket } from './QrTicket.jsx';
import { paymentApi } from './payment-api.js';

const POLL_INTERVAL_MS = 2000;
const DEFAULT_MAX_POLL_ATTEMPTS = 20;

function formatRemainingTime(expiresAt) {
  if (!expiresAt) return null;
  const diffMs = new Date(expiresAt).getTime() - Date.now();
  if (Number.isNaN(diffMs) || diffMs <= 0) return '00:00';
  const totalSeconds = Math.ceil(diffMs / 1000);
  const minutes = String(Math.floor(totalSeconds / 60)).padStart(2, '0');
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return `${minutes}:${seconds}`;
}

function getSafeErrorMessage(error, fallback) {
  if (error?.status === 502 || (typeof error?.status === 'number' && error.status >= 500)) {
    return fallback;
  }
  if (typeof error?.message === 'string' && error.message.trim() !== '') {
    return error.message.trim();
  }
  return fallback;
}

export function PaymentPage({
  api = paymentApi,
  pollIntervalMs = POLL_INTERVAL_MS,
  maxPollAttempts = DEFAULT_MAX_POLL_ATTEMPTS,
}) {
  const { bookingId = '' } = useParams();
  const queryClient = useQueryClient();

  const [paymentId, setPaymentId] = useState(null);
  const [failedPaymentId, setFailedPaymentId] = useState(null);
  const [isPollingConfirm, setIsPollingConfirm] = useState(false);
  const [pollTimedOut, setPollTimedOut] = useState(false);
  const [submittedSuccess, setSubmittedSuccess] = useState(false);
  const [expiredOverride, setExpiredOverride] = useState(false);
  const [feedback, setFeedback] = useState(null);
  const [remainingText, setRemainingText] = useState(null);

  const mountedRef = useRef(true);
  const submittingRef = useRef(false);
  const pollAttemptsRef = useRef(0);
  const lastPollKeyRef = useRef('');
  const controllersRef = useRef(new Set());

  const createController = useCallback(() => {
    const controller = new AbortController();
    controllersRef.current.add(controller);
    return controller;
  }, []);

  const releaseController = useCallback((controller) => {
    controllersRef.current.delete(controller);
  }, []);

  const abortAllRequests = useCallback(() => {
    for (const controller of controllersRef.current) {
      controller.abort();
    }
    controllersRef.current.clear();
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      abortAllRequests();
    };
  }, [abortAllRequests]);

  const bookingQuery = useQuery({
    queryKey: ['booking', bookingId],
    enabled: Boolean(bookingId),
    queryFn: ({ signal }) => api.getBookingDetail(bookingId, { signal }),
    refetchInterval: (query) => {
      const status = query.state.data?.status;
      if (!isPollingConfirm || expiredOverride || status !== 'pending_payment') {
        return false;
      }
      if (pollAttemptsRef.current >= maxPollAttempts) {
        return false;
      }
      return pollIntervalMs;
    },
  });

  const booking = bookingQuery.data;
  const effectiveStatus = expiredOverride ? 'expired' : booking?.status;

  useEffect(() => {
    abortAllRequests();
    submittingRef.current = false;
    pollAttemptsRef.current = 0;
    lastPollKeyRef.current = '';
    setPaymentId(null);
    setFailedPaymentId(null);
    setIsPollingConfirm(false);
    setPollTimedOut(false);
    setSubmittedSuccess(false);
    setExpiredOverride(false);
    setFeedback(null);
  }, [bookingId, abortAllRequests]);

  useEffect(() => {
    if (
      effectiveStatus === 'confirmed' ||
      effectiveStatus === 'expired' ||
      effectiveStatus === 'cancelled'
    ) {
      setIsPollingConfirm(false);
      setPollTimedOut(false);
    }
  }, [effectiveStatus]);

  // Theo dõi số lần refetch (kể cả khi GET liên tục lỗi) trong lúc chờ xác nhận webhook.
  useEffect(() => {
    if (!isPollingConfirm || effectiveStatus !== 'pending_payment') {
      return;
    }
    const pollKey = `${bookingQuery.dataUpdatedAt}:${bookingQuery.errorUpdatedAt}`;
    if (
      (!bookingQuery.dataUpdatedAt && !bookingQuery.errorUpdatedAt) ||
      lastPollKeyRef.current === pollKey
    ) {
      return;
    }
    lastPollKeyRef.current = pollKey;
    pollAttemptsRef.current += 1;
    if (pollAttemptsRef.current >= maxPollAttempts) {
      setIsPollingConfirm(false);
      setPollTimedOut(true);
    }
  }, [
    isPollingConfirm,
    bookingQuery.dataUpdatedAt,
    bookingQuery.errorUpdatedAt,
    effectiveStatus,
    maxPollAttempts,
  ]);

  useEffect(() => {
    if (effectiveStatus !== 'pending_payment' || !booking?.expiresAt) {
      setRemainingText(null);
      return () => {};
    }
    setRemainingText(formatRemainingTime(booking.expiresAt));
    const timer = setInterval(() => {
      setRemainingText(formatRemainingTime(booking.expiresAt));
    }, 1000);
    return () => clearInterval(timer);
  }, [effectiveStatus, booking?.expiresAt]);

  const simulateMutation = useMutation({
    mutationFn: async ({ outcome, signal }) => {
      let currentPaymentId = paymentId;
      if (!currentPaymentId) {
        const created = await api.createBookingPayment(bookingId, { signal });
        currentPaymentId = created?.paymentId ?? null;
        if (failedPaymentId && currentPaymentId === failedPaymentId) {
          return { outcome, paymentId: currentPaymentId, staleFailedPayment: true };
        }
        if (mountedRef.current && !signal.aborted) {
          setPaymentId(currentPaymentId);
        }
      }
      await api.simulateBookingPayment(bookingId, currentPaymentId, outcome, { signal });
      return { outcome, paymentId: currentPaymentId, staleFailedPayment: false };
    },
    onSuccess: ({ outcome, paymentId: resolvedPaymentId, staleFailedPayment }, { signal }) => {
      if (!mountedRef.current || signal.aborted) {
        return;
      }
      if (staleFailedPayment) {
        setIsPollingConfirm(false);
        setPaymentId(null);
        setFeedback({
          type: 'warning',
          message:
            'Giao dịch trước đang cập nhật trạng thái. Vui lòng chờ một lát rồi bấm thử lại.',
        });
        return;
      }
      if (outcome === 'success') {
        pollAttemptsRef.current = 0;
        lastPollKeyRef.current = `${bookingQuery.dataUpdatedAt}:${bookingQuery.errorUpdatedAt}`;
        setPollTimedOut(false);
        setSubmittedSuccess(true);
        setFeedback({
          type: 'info',
          message:
            'Đã gửi yêu cầu thanh toán thành công. Hệ thống đang xác nhận và phát hành vé QR…',
        });
        setIsPollingConfirm(true);
        void queryClient.invalidateQueries({ queryKey: ['booking', bookingId] });
      } else {
        setIsPollingConfirm(false);
        setPaymentId(null);
        setFailedPaymentId(resolvedPaymentId);
        setFeedback({
          type: 'error',
          message: 'Thanh toán giả lập thất bại. Bạn có thể thử thanh toán lại trước khi hết hạn.',
        });
      }
    },
    onError: (err, { signal }) => {
      if (!mountedRef.current || signal.aborted) {
        return;
      }
      setIsPollingConfirm(false);

      if (err?.status === 409 && err?.code === 'HOLD_EXPIRED') {
        setPaymentId(null);
        setExpiredOverride(true);
        setFeedback({
          type: 'error',
          message: 'Đặt chỗ đã hết hạn thanh toán. Vui lòng chọn lại ghế.',
        });
        return;
      }

      if (err?.status === 409 && err?.code === 'INVALID_STATE') {
        const message = getSafeErrorMessage(
          err,
          'Giao dịch thanh toán đang được khởi tạo. Vui lòng thử lại sau.',
        );
        if (message.toLowerCase().includes('đang được khởi tạo')) {
          setFeedback({ type: 'warning', message });
        } else {
          setFeedback({ type: 'error', message });
          void bookingQuery.refetch();
        }
        return;
      }

      if (err?.status === 429) {
        setFeedback({
          type: 'error',
          message: 'Bạn thao tác quá nhanh. Vui lòng chờ một lát rồi thử lại.',
        });
        return;
      }

      setFeedback({
        type: 'error',
        message: getSafeErrorMessage(
          err,
          'Không thể xử lý yêu cầu thanh toán. Vui lòng thử lại sau.',
        ),
      });
    },
    onSettled: (_data, _error, { signal, controller }) => {
      releaseController(controller);
      if (!signal.aborted) {
        submittingRef.current = false;
      }
    },
  });

  const handleSimulate = useCallback(
    (outcome) => {
      if (submittingRef.current || simulateMutation.isPending || isPollingConfirm) {
        return;
      }
      submittingRef.current = true;
      setFeedback(null);
      const controller = createController();
      simulateMutation.mutate({ outcome, signal: controller.signal, controller });
    },
    [createController, isPollingConfirm, simulateMutation],
  );

  const handleManualRecheck = useCallback(() => {
    pollAttemptsRef.current = 0;
    lastPollKeyRef.current = `${bookingQuery.dataUpdatedAt}:${bookingQuery.errorUpdatedAt}`;
    setPollTimedOut(false);
    setIsPollingConfirm(true);
    void bookingQuery.refetch();
  }, [bookingQuery]);

  if (bookingQuery.isLoading) {
    return (
      <main className="mx-auto max-w-4xl px-4 py-10">
        <p role="status" className="text-muted-foreground">
          Đang tải thông tin đặt chỗ…
        </p>
      </main>
    );
  }

  if (bookingQuery.isError && !booking) {
    return (
      <main className="mx-auto max-w-3xl px-4 py-10">
        <section className="rounded-xl border border-destructive/40 bg-destructive/10 p-6 text-center">
          <h1 className="text-xl font-semibold text-foreground">Không tìm thấy đặt chỗ</h1>
          <p className="mt-2 text-sm text-muted-foreground">
            {getSafeErrorMessage(
              bookingQuery.error,
              'Đặt chỗ không tồn tại hoặc bạn không có quyền truy cập.',
            )}
          </p>
          <Button asChild className="mt-4" variant="outline">
            <Link to="/movies">Quay lại danh sách phim</Link>
          </Button>
        </section>
      </main>
    );
  }

  if (!booking) {
    return null;
  }

  const seatsLabel =
    booking.seats
      ?.map((seat) => seat.label)
      .filter(Boolean)
      .join(', ') || '—';

  const feedbackClassName =
    feedback?.type === 'error'
      ? 'rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive'
      : feedback?.type === 'warning'
        ? 'rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200'
        : 'rounded-lg border border-sky-500/40 bg-sky-500/10 px-4 py-3 text-sm text-sky-300';

  return (
    <main className="mx-auto max-w-4xl space-y-6 px-4 py-8">
      <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border pb-4">
        <div>
          <p className="text-xs uppercase tracking-wider text-muted-foreground">Mã đặt chỗ</p>
          <h1 className="font-mono text-2xl font-bold text-foreground">{booking.code}</h1>
        </div>
        {effectiveStatus === 'pending_payment' && remainingText && (
          <div className="rounded-lg border border-amber-500/40 bg-amber-500/10 px-3 py-1.5 text-sm font-medium text-amber-300">
            {remainingText === '00:00' && isPollingConfirm ? (
              <span>Đang chờ xác nhận giao dịch…</span>
            ) : (
              <>
                Thời gian giữ chỗ còn: <span className="font-mono">{remainingText}</span>
              </>
            )}
          </div>
        )}
      </header>

      {bookingQuery.isError && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200"
        >
          <p>
            {getSafeErrorMessage(
              bookingQuery.error,
              'Không thể cập nhật trạng thái đặt chỗ. Vui lòng thử lại sau.',
            )}
          </p>
          <Button type="button" variant="outline" size="sm" onClick={handleManualRecheck}>
            Kiểm tra lại
          </Button>
        </div>
      )}

      <section className="grid gap-4 rounded-xl border border-border bg-card p-5 md:grid-cols-2">
        <div className="space-y-2">
          <h2 className="text-base font-semibold text-foreground">Thông tin suất chiếu</h2>
          <p className="text-sm font-medium text-foreground">{booking.showtime?.movieTitle}</p>
          <p className="text-sm text-muted-foreground">
            {booking.showtime?.cinemaName} — {booking.showtime?.roomName} (
            {booking.showtime?.format})
          </p>
          <p className="text-sm text-muted-foreground">
            Suất chiếu: {formatDateTime(booking.showtime?.startsAt)}
          </p>
          <p className="text-sm text-muted-foreground">Ghế đã chọn: {seatsLabel}</p>
        </div>

        <div className="space-y-2">
          <h2 className="text-base font-semibold text-foreground">Chi tiết thanh toán</h2>
          <div className="flex justify-between text-sm">
            <span className="text-muted-foreground">Tiền vé</span>
            <span>{formatVnd(booking.seatAmount)}</span>
          </div>
          {booking.combos?.length > 0 && (
            <div className="space-y-1">
              {booking.combos.map((combo, idx) => (
                <div key={`${combo.name}-${idx}`} className="flex justify-between text-sm">
                  <span className="text-muted-foreground">
                    {combo.name} × {combo.quantity}
                  </span>
                  <span>{formatVnd(combo.unitPrice * combo.quantity)}</span>
                </div>
              ))}
            </div>
          )}
          <div className="flex justify-between border-t border-border pt-2 text-base font-semibold text-foreground">
            <span>Tổng thanh toán</span>
            <span>{formatVnd(booking.totalAmount)}</span>
          </div>
        </div>
      </section>

      {feedback && (
        <div role={feedback.type === 'error' ? 'alert' : 'status'} className={feedbackClassName}>
          {feedback.message}
        </div>
      )}

      {pollTimedOut && effectiveStatus === 'pending_payment' && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-sm text-amber-900 dark:text-amber-200">
          <p role="status">Đang xác nhận giao dịch, vui lòng kiểm tra lại sau ít phút.</p>
          <Button type="button" variant="outline" size="sm" onClick={handleManualRecheck}>
            Kiểm tra lại
          </Button>
        </div>
      )}

      {effectiveStatus === 'pending_payment' && (
        <section className="space-y-4 rounded-xl border border-border bg-card p-5">
          <div>
            <h2 className="text-lg font-semibold text-foreground">Cổng thanh toán giả lập</h2>
            <p className="text-sm text-muted-foreground">
              Chọn kết quả mô phỏng để hoàn tất giao dịch và nhận vé QR.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button
              type="button"
              disabled={simulateMutation.isPending || isPollingConfirm}
              onClick={() => handleSimulate('success')}
            >
              {isPollingConfirm
                ? 'Đang chờ xác nhận vé…'
                : simulateMutation.isPending
                  ? 'Đang gửi yêu cầu…'
                  : 'Thanh toán giả lập (Thành công)'}
            </Button>
            <Button
              type="button"
              variant="destructive"
              disabled={simulateMutation.isPending || isPollingConfirm}
              onClick={() => handleSimulate('failed')}
            >
              Mô phỏng thanh toán thất bại
            </Button>
          </div>
        </section>
      )}

      {effectiveStatus === 'confirmed' && (
        <section className="space-y-4">
          <div
            role="status"
            className="rounded-lg border border-emerald-500/40 bg-emerald-500/10 px-4 py-3 text-sm font-medium text-emerald-300"
          >
            Thanh toán thành công! Vui lòng xuất trình mã QR bên dưới khi soát vé tại rạp.
          </div>

          <h2 className="text-lg font-semibold text-foreground">
            Vé điện tử của bạn ({booking.tickets?.length ?? 0} vé)
          </h2>

          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {booking.tickets?.map((ticket) => (
              <QrTicket key={ticket.ticketCode} ticket={ticket} />
            ))}
          </div>

          <div className="flex flex-wrap gap-3 pt-2">
            <Button asChild variant="outline">
              <Link to="/lookup">Tra cứu vé bằng mã</Link>
            </Button>
            <Button asChild variant="ghost">
              <Link to="/movies">Đặt thêm vé khác</Link>
            </Button>
          </div>
        </section>
      )}

      {(effectiveStatus === 'expired' || effectiveStatus === 'cancelled') && (
        <section className="space-y-3 rounded-xl border border-border bg-card p-6 text-center">
          <h2 className="text-lg font-semibold text-foreground">
            {effectiveStatus === 'expired' ? 'Đặt chỗ đã hết hạn thanh toán' : 'Đặt chỗ đã bị hủy'}
          </h2>
          <p className="text-sm text-muted-foreground">
            {submittedSuccess
              ? 'Nếu tài khoản của bạn đã bị trừ tiền, giao dịch sẽ được hoàn tiền tự động.'
              : effectiveStatus === 'expired'
                ? 'Thời gian giữ ghế đã kết thúc. Vui lòng chọn lại suất chiếu khác.'
                : 'Đặt chỗ này đã được hủy theo yêu cầu.'}
          </p>
          <Button asChild>
            <Link to="/movies">Chọn suất chiếu khác</Link>
          </Button>
        </section>
      )}
    </main>
  );
}

export const Component = PaymentPage;
export default PaymentPage;
