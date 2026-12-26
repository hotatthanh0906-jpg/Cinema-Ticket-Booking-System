/**
 * Trang thanh toán & hiển thị vé (task 5.5c): `/payment/:bookingId`.
 * - Mở trang hoặc F5 CHỈ gọi `GET /bookings/:id`, không tự động gọi `createPayment`.
 * - Chỉ khởi tạo thanh toán khi người dùng bấm nút.
 * - Sau `simulate('failed')`, nếu `createPayment` trả lại đúng `paymentId` cũ thì coi là
 *   webhook chưa xử lý: không cho simulate lại trên `paymentId` đó, hiện "đang cập nhật" và cho thử lại.
 * - Xử lý đủ `pending_payment`, `confirmed`, `cancelled`, `expired`, 401, 404, 409, 429, 502 và poll quá lâu.
 * - Dừng poll và hủy mọi request đang chạy khi rời trang.
 */

import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams, useSearchParams } from 'react-router';
import { Button } from '@/components/ui/button';
import { formatDateTime, formatVnd } from '@/lib/format.js';
import { bookingApi } from './booking-api.js';
import { createMockPayment, getMockBooking, simulateMockPayment } from './mocks/payment.mock.js';

const DEFAULT_POLL_INTERVAL_MS = 1500;
const DEFAULT_MAX_POLL_ATTEMPTS = 20;
const DEFAULT_NOW = () => Date.now();

function formatCountdown(remainingMs) {
  const totalSeconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(2, '0')}`;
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

function BookingSummary({ booking }) {
  return (
    <section
      aria-label="Thông tin đặt chỗ"
      className="rounded-lg border bg-card p-5 text-card-foreground shadow-sm"
    >
      <div className="flex flex-wrap items-center justify-between gap-2 border-b pb-3">
        <div>
          <p className="text-xs text-muted-foreground">Mã đặt chỗ</p>
          <p className="font-mono text-lg font-semibold">{booking.code}</p>
        </div>
        <div className="text-right">
          <p className="text-xs text-muted-foreground">Tổng thanh toán</p>
          <p className="text-lg font-semibold text-primary">{formatVnd(booking.totalAmount)}</p>
        </div>
      </div>

      <dl className="mt-4 grid gap-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="text-muted-foreground">Phim</dt>
          <dd className="font-medium">{booking.showtime.movieTitle}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Định dạng</dt>
          <dd className="font-medium">{booking.showtime.format}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Rạp</dt>
          <dd className="font-medium">{booking.showtime.cinemaName}</dd>
        </div>
        <div>
          <dt className="text-muted-foreground">Phòng chiếu</dt>
          <dd className="font-medium">{booking.showtime.roomName}</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="text-muted-foreground">Suất chiếu</dt>
          <dd className="font-medium">{formatDateTime(booking.showtime.startsAt)}</dd>
        </div>
      </dl>

      <div className="mt-4 border-t pt-3 text-sm">
        <p className="text-muted-foreground">
          Ghế:{' '}
          <span className="font-medium text-foreground">
            {booking.seats.map((seat) => seat.label).join(', ')}
          </span>
        </p>
        {booking.combos?.length > 0 ? (
          <ul className="mt-2 space-y-1 text-muted-foreground">
            {booking.combos.map((combo, idx) => (
              <li key={`${combo.name}-${idx}`}>
                {combo.name} × {combo.quantity} ({formatVnd(combo.unitPrice * combo.quantity)})
              </li>
            ))}
          </ul>
        ) : null}
      </div>
    </section>
  );
}

export function PaymentPage({
  getBooking = bookingApi.getBooking,
  createPayment = bookingApi.createPayment,
  simulatePayment = bookingApi.simulatePayment,
  pollIntervalMs = DEFAULT_POLL_INTERVAL_MS,
  maxPollAttempts = DEFAULT_MAX_POLL_ATTEMPTS,
  now = DEFAULT_NOW,
}) {
  const { bookingId } = useParams();
  const [searchParams] = useSearchParams();
  const useDevMock = import.meta.env.DEV && searchParams.get('mock') === '1';

  const activeGetBooking = useDevMock ? getMockBooking : getBooking;
  const activeCreatePayment = useDevMock ? createMockPayment : createPayment;
  const activeSimulatePayment = useDevMock ? simulateMockPayment : simulatePayment;

  const [booking, setBooking] = useState(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);

  const [payment, setPayment] = useState(null);
  const [isCreatingPayment, setIsCreatingPayment] = useState(false);
  const [isSimulating, setIsSimulating] = useState(false);
  const [isPolling, setIsPolling] = useState(false);
  const [pollTimedOut, setPollTimedOut] = useState(false);
  const [submittedSuccess, setSubmittedSuccess] = useState(false);
  const [failedPaymentId, setFailedPaymentId] = useState(null);
  const [paymentNotice, setPaymentNotice] = useState(null);
  const [paymentError, setPaymentError] = useState(null);
  const [remainingMs, setRemainingMs] = useState(null);

  const mountedRef = useRef(true);
  const creatingRef = useRef(false);
  const simulatingRef = useRef(false);
  const pollTimerRef = useRef(null);
  const pollAttemptsRef = useRef(0);
  const submittedSuccessRef = useRef(false);
  const controllersRef = useRef(new Set());

  const createController = useCallback(() => {
    const controller = new AbortController();
    controllersRef.current.add(controller);
    return controller;
  }, []);

  const releaseController = useCallback((controller) => {
    controllersRef.current.delete(controller);
  }, []);

  const stopPolling = useCallback(() => {
    if (pollTimerRef.current !== null) {
      clearTimeout(pollTimerRef.current);
      pollTimerRef.current = null;
    }
    if (mountedRef.current) {
      setIsPolling(false);
    }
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
      stopPolling();
      abortAllRequests();
    };
  }, [stopPolling, abortAllRequests]);

  const fetchBookingOnce = useCallback(
    async ({ isInitial = false } = {}) => {
      if (!bookingId) return null;
      const controller = createController();
      if (isInitial && mountedRef.current) {
        setLoading(true);
        setLoadError(null);
      }

      try {
        const data = await activeGetBooking(bookingId, { signal: controller.signal });
        if (!mountedRef.current || controller.signal.aborted) return null;
        setBooking(data);
        setLoadError(null);
        return data;
      } catch (error) {
        if (!mountedRef.current || controller.signal.aborted) return null;
        if (isInitial) {
          setLoadError({
            status: error?.status ?? 0,
            code: error?.code ?? null,
            message: getSafeErrorMessage(
              error,
              'Không thể tải thông tin đặt chỗ. Vui lòng thử lại sau.',
            ),
          });
        }
        return null;
      } finally {
        releaseController(controller);
        if (isInitial && mountedRef.current) {
          setLoading(false);
        }
      }
    },
    [bookingId, activeGetBooking, createController, releaseController],
  );

  // Chỉ GET booking khi mở trang hoặc F5 — tuyệt đối không tự gọi createPayment.
  useEffect(() => {
    stopPolling();
    abortAllRequests();
    setPayment(null);
    setFailedPaymentId(null);
    setSubmittedSuccess(false);
    submittedSuccessRef.current = false;
    setPollTimedOut(false);
    setPaymentNotice(null);
    setPaymentError(null);
    void fetchBookingOnce({ isInitial: true });
  }, [bookingId, fetchBookingOnce, stopPolling, abortAllRequests]);

  // Đồng hồ đếm ngược khi booking đang chờ thanh toán.
  useEffect(() => {
    if (!booking || booking.status !== 'pending_payment' || !booking.expiresAt) {
      setRemainingMs(null);
      return undefined;
    }

    const expiresMs = Date.parse(booking.expiresAt);
    if (Number.isNaN(expiresMs)) {
      setRemainingMs(null);
      return undefined;
    }

    const updateRemaining = () => {
      const next = Math.max(0, expiresMs - now());
      setRemainingMs(next);
      return next;
    };

    if (updateRemaining() <= 0) {
      return undefined;
    }

    const timer = setInterval(() => {
      if (updateRemaining() <= 0) {
        clearInterval(timer);
      }
    }, 1000);

    return () => clearInterval(timer);
  }, [booking, now]);

  const scheduleNextPoll = useCallback(() => {
    if (!mountedRef.current) return;
    if (pollAttemptsRef.current >= maxPollAttempts) {
      setIsPolling(false);
      setPollTimedOut(true);
      return;
    }

    pollTimerRef.current = setTimeout(async () => {
      pollAttemptsRef.current += 1;
      const updated = await fetchBookingOnce({ isInitial: false });
      if (!mountedRef.current) return;

      if (updated && updated.status !== 'pending_payment') {
        stopPolling();
        setPollTimedOut(false);
        return;
      }

      scheduleNextPoll();
    }, pollIntervalMs);
  }, [fetchBookingOnce, maxPollAttempts, pollIntervalMs, stopPolling]);

  const startPolling = useCallback(() => {
    stopPolling();
    pollAttemptsRef.current = 0;
    setPollTimedOut(false);
    setIsPolling(true);
    scheduleNextPoll();
  }, [scheduleNextPoll, stopPolling]);

  const handleCreatePayment = useCallback(async () => {
    if (!bookingId || creatingRef.current || isSimulating || isPolling) return;
    creatingRef.current = true;
    setIsCreatingPayment(true);
    setPaymentError(null);
    setPaymentNotice(null);

    const controller = createController();
    try {
      const result = await activeCreatePayment(bookingId, { signal: controller.signal });
      if (!mountedRef.current || controller.signal.aborted) return;

      if (failedPaymentId && result?.paymentId === failedPaymentId) {
        setPayment(null);
        setPaymentNotice({
          tone: 'warning',
          message:
            'Giao dịch trước đang cập nhật trạng thái. Vui lòng chờ một lát rồi bấm thử lại.',
        });
        return;
      }

      setPayment(result);
    } catch (error) {
      if (!mountedRef.current || controller.signal.aborted) return;

      if (error?.status === 409 && error?.code === 'HOLD_EXPIRED') {
        setPayment(null);
        setBooking((prev) => (prev ? { ...prev, status: 'expired' } : prev));
        setPaymentError('Đặt chỗ đã hết hạn thanh toán. Vui lòng chọn lại ghế.');
        return;
      }

      if (error?.status === 409 && error?.code === 'INVALID_STATE') {
        const msg = getSafeErrorMessage(
          error,
          'Giao dịch thanh toán đang được khởi tạo. Vui lòng thử lại sau.',
        );
        if (msg.toLowerCase().includes('đang được khởi tạo')) {
          setPaymentNotice({ tone: 'warning', message: msg });
        } else {
          setPaymentError(msg);
          void fetchBookingOnce({ isInitial: false });
        }
        return;
      }

      if (error?.status === 429) {
        setPaymentError('Bạn thao tác quá nhanh. Vui lòng chờ ít giây rồi thử lại.');
        return;
      }

      setPaymentError(
        getSafeErrorMessage(error, 'Không thể khởi tạo thanh toán. Vui lòng thử lại sau.'),
      );
    } finally {
      releaseController(controller);
      creatingRef.current = false;
      if (mountedRef.current) {
        setIsCreatingPayment(false);
      }
    }
  }, [
    bookingId,
    activeCreatePayment,
    createController,
    releaseController,
    failedPaymentId,
    fetchBookingOnce,
    isSimulating,
    isPolling,
  ]);

  const handleSimulate = useCallback(
    async (outcome) => {
      if (!bookingId || !payment?.paymentId || simulatingRef.current || isPolling) return;
      if (outcome === 'success' || outcome === 'failed') {
        if (failedPaymentId && payment.paymentId === failedPaymentId) {
          return;
        }
      }

      simulatingRef.current = true;
      setIsSimulating(true);
      setPaymentError(null);
      setPaymentNotice(null);

      const controller = createController();
      try {
        await activeSimulatePayment({
          bookingId,
          paymentId: payment.paymentId,
          outcome,
          signal: controller.signal,
        });
        if (!mountedRef.current || controller.signal.aborted) return;

        if (outcome === 'failed') {
          setFailedPaymentId(payment.paymentId);
          setPayment(null);
          setPaymentNotice({
            tone: 'warning',
            message: 'Thanh toán không thành công. Bạn có thể bấm thử lại để tạo giao dịch mới.',
          });
          return;
        }

        submittedSuccessRef.current = true;
        setSubmittedSuccess(true);
        startPolling();
      } catch (error) {
        if (!mountedRef.current || controller.signal.aborted) return;

        if (error?.status === 409 && error?.code === 'HOLD_EXPIRED') {
          setPayment(null);
          setBooking((prev) => (prev ? { ...prev, status: 'expired' } : prev));
          setPaymentError('Đặt chỗ đã hết hạn thanh toán.');
          return;
        }

        if (error?.status === 409 && error?.code === 'INVALID_STATE') {
          setPaymentNotice({
            tone: 'warning',
            message: 'Giao dịch không còn ở trạng thái chờ. Đang cập nhật lại đặt chỗ.',
          });
          void fetchBookingOnce({ isInitial: false });
          return;
        }

        setPaymentError(
          getSafeErrorMessage(error, 'Không thể mô phỏng thanh toán. Vui lòng thử lại sau.'),
        );
      } finally {
        releaseController(controller);
        simulatingRef.current = false;
        if (mountedRef.current) {
          setIsSimulating(false);
        }
      }
    },
    [
      bookingId,
      payment,
      failedPaymentId,
      isPolling,
      activeSimulatePayment,
      createController,
      releaseController,
      startPolling,
      fetchBookingOnce,
    ],
  );

  const handleManualRecheck = useCallback(async () => {
    setPollTimedOut(false);
    const updated = await fetchBookingOnce({ isInitial: false });
    if (
      mountedRef.current &&
      updated?.status === 'pending_payment' &&
      submittedSuccessRef.current
    ) {
      startPolling();
    }
  }, [fetchBookingOnce, startPolling]);

  if (loading) {
    return (
      <main className="mx-auto max-w-2xl px-4 py-12 text-center">
        <p role="status" className="text-muted-foreground">
          Đang tải thông tin đặt chỗ…
        </p>
      </main>
    );
  }

  if (loadError) {
    const isAuthOrMissing = loadError.status === 401 || loadError.status === 404;
    return (
      <main className="mx-auto max-w-2xl space-y-4 px-4 py-12">
        <h1 className="text-2xl font-bold">Thanh toán và vé</h1>
        <div role="alert" className="rounded-lg border border-destructive/40 bg-destructive/5 p-5">
          <p className="text-sm font-medium text-destructive">
            {isAuthOrMissing
              ? 'Không tìm thấy đặt chỗ hoặc phiên khách đã kết thúc.'
              : loadError.message}
          </p>
          <p className="mt-2 text-sm text-muted-foreground">
            Nếu bạn đã đóng tab trình duyệt, hãy dùng trang tra cứu vé bằng mã đặt chỗ và email.
          </p>
          <div className="mt-4 flex flex-wrap gap-3">
            <Button asChild>
              <Link to="/lookup">Tra cứu vé</Link>
            </Button>
            {!isAuthOrMissing ? (
              <Button variant="outline" onClick={() => void fetchBookingOnce({ isInitial: true })}>
                Thử lại
              </Button>
            ) : null}
          </div>
        </div>
      </main>
    );
  }

  if (!booking) {
    return null;
  }

  const isAwaitingConfirmation =
    booking.status === 'pending_payment' && (submittedSuccess || isPolling || pollTimedOut);
  const isExpiredByClock = remainingMs !== null && remainingMs <= 0;
  const isConfirmed = booking.status === 'confirmed';
  const isCancelled = booking.status === 'cancelled';
  const isExpired =
    booking.status === 'expired' ||
    (booking.status === 'pending_payment' && isExpiredByClock && !isAwaitingConfirmation);
  const canPay =
    booking.status === 'pending_payment' && (!isExpiredByClock || isAwaitingConfirmation);
  const seatsPath = booking.showtime?.id ? `/showtimes/${booking.showtime.id}/seats` : '/';

  return (
    <main className="mx-auto max-w-2xl space-y-6 px-4 py-8">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h1 className="text-2xl font-bold">Thanh toán và vé</h1>
        {canPay && !isAwaitingConfirmation && remainingMs !== null ? (
          <div
            role="timer"
            aria-live="off"
            className="rounded-md border bg-muted px-3 py-1 font-mono text-sm font-semibold"
          >
            Còn lại {formatCountdown(remainingMs)}
          </div>
        ) : null}
      </div>

      {useDevMock ? (
        <p className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-xs text-amber-800 dark:text-amber-200">
          Chế độ dữ liệu giả lập (DEV + ?mock=1)
        </p>
      ) : null}

      <BookingSummary booking={booking} />

      {isConfirmed ? (
        <section
          aria-label="Vé điện tử"
          className="space-y-4 rounded-lg border border-emerald-500/40 bg-emerald-500/5 p-5"
        >
          <div>
            <h2 className="text-lg font-semibold text-emerald-700 dark:text-emerald-300">
              Đặt vé thành công
            </h2>
            <p className="text-sm text-muted-foreground">
              Vui lòng xuất trình mã vé bên dưới tại quầy soát vé.
            </p>
          </div>
          <ul className="space-y-3">
            {booking.tickets.map((ticket) => (
              <li
                key={ticket.ticketCode}
                className="flex flex-wrap items-center justify-between gap-2 rounded-md border bg-background p-3"
              >
                <span className="text-sm font-medium">Ghế {ticket.seatLabel}</span>
                <span className="font-mono text-sm font-semibold">{ticket.ticketCode}</span>
              </li>
            ))}
          </ul>
          <Button asChild variant="outline">
            <Link to="/lookup">Tra cứu vé</Link>
          </Button>
        </section>
      ) : null}

      {isCancelled || isExpired ? (
        <section
          role="alert"
          className="space-y-3 rounded-lg border border-destructive/40 bg-destructive/5 p-5"
        >
          <h2 className="text-base font-semibold text-destructive">
            {isCancelled ? 'Đặt chỗ đã bị hủy' : 'Đặt chỗ đã hết hạn thanh toán'}
          </h2>
          {submittedSuccess ? (
            <p className="text-sm text-foreground">
              Nếu tài khoản của bạn đã bị trừ tiền, giao dịch sẽ được hoàn tiền tự động.
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              Bạn không thể tiếp tục thanh toán cho đặt chỗ này. Vui lòng chọn lại suất chiếu hoặc
              ghế ngồi.
            </p>
          )}
          <div className="flex flex-wrap gap-3 pt-1">
            <Button asChild>
              <Link to={seatsPath}>Chọn lại ghế</Link>
            </Button>
            <Button asChild variant="outline">
              <Link to="/lookup">Tra cứu vé</Link>
            </Button>
          </div>
        </section>
      ) : null}

      {canPay ? (
        <section aria-label="Thao tác thanh toán" className="space-y-4 rounded-lg border p-5">
          {paymentNotice ? (
            <p
              role="status"
              className="rounded-md border border-amber-500/40 bg-amber-500/10 px-3 py-2 text-sm text-amber-900 dark:text-amber-200"
            >
              {paymentNotice.message}
            </p>
          ) : null}

          {paymentError ? (
            <p
              role="alert"
              className="rounded-md border border-destructive/40 bg-destructive/10 px-3 py-2 text-sm text-destructive"
            >
              {paymentError}
            </p>
          ) : null}

          {isPolling ? (
            <p role="status" className="text-sm text-muted-foreground">
              Đang chờ hệ thống xác nhận thanh toán…
            </p>
          ) : null}

          {pollTimedOut ? (
            <div className="space-y-3 rounded-md border border-amber-500/40 bg-amber-500/10 p-4">
              <p role="status" className="text-sm text-amber-900 dark:text-amber-200">
                Đang xác nhận giao dịch, vui lòng kiểm tra lại sau ít phút.
              </p>
              <Button type="button" variant="outline" onClick={() => void handleManualRecheck()}>
                Kiểm tra lại
              </Button>
            </div>
          ) : null}

          {!payment && !isPolling && !pollTimedOut ? (
            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="button"
                disabled={isCreatingPayment}
                onClick={() => void handleCreatePayment()}
              >
                {isCreatingPayment
                  ? 'Đang khởi tạo giao dịch thanh toán…'
                  : paymentError || paymentNotice
                    ? 'Thử lại'
                    : 'Thanh toán ngay'}
              </Button>
            </div>
          ) : null}

          {payment && !isPolling && !pollTimedOut ? (
            <div className="space-y-3">
              <p className="text-sm text-muted-foreground">
                Mã giao dịch: <span className="font-mono text-foreground">{payment.paymentId}</span>
              </p>
              <div className="flex flex-wrap gap-3">
                <Button
                  type="button"
                  disabled={isSimulating}
                  onClick={() => void handleSimulate('success')}
                >
                  Thanh toán thành công
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  disabled={isSimulating}
                  onClick={() => void handleSimulate('failed')}
                >
                  Thanh toán thất bại
                </Button>
              </div>
            </div>
          ) : null}
        </section>
      ) : null}
    </main>
  );
}

export const Component = PaymentPage;
export default PaymentPage;
