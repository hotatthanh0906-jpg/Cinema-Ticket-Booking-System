/**
 * Trang chọn ghế cho suất chiếu (`showtimes/:showtimeId/seats`).
 * Đồng bộ `showtimeId` vào `BookingProvider`, polling sơ đồ ghế qua `useSeatMap`,
 * tự bỏ ghế đã mất khi dữ liệu mới về, hiển thị tạm tính bằng `calculateTotals`,
 * và giữ ghế trước khi chuyển sang `/checkout`.
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useParams, useSearchParams } from 'react-router';
import { calculateTotals } from '@cinema/shared/totals';
import { Button } from '@/components/ui/button';
import { formatVnd } from '@/lib/format.js';
import { bookingApi } from './booking-api.js';
import { useBooking } from './booking-provider.jsx';
import { FULL_ROOM_SEAT_MAP } from './mocks/seat-map.mock.js';
import { SeatMap } from './seat-map.jsx';
import { selectLostSeatIds, useSeatMap } from './use-seat-map.js';

function createMockFetcher() {
  return async ({ showtimeId }) => ({
    ...FULL_ROOM_SEAT_MAP,
    data: {
      ...FULL_ROOM_SEAT_MAP.data,
      showtimeId,
    },
    serverTime: new Date().toISOString(),
  });
}

function getSeatLabel(seatById, id) {
  const seat = seatById.get(id);
  return seat ? `${seat.row}${seat.number}` : id;
}

export function SeatSelectionPage({ fetchSeatMap = bookingApi.fetchSeatMap }) {
  const { showtimeId } = useParams();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { state, setShowtime, selectSeats, requestHold, syncServerTime } = useBooking();

  const useDevMock = import.meta.env.DEV && searchParams.get('mock') === '1';
  const mockFetcherRef = useRef(null);
  const activeFetchSeatMap = useMemo(() => {
    if (useDevMock) {
      mockFetcherRef.current ??= createMockFetcher();
      return mockFetcherRef.current;
    }
    return fetchSeatMap;
  }, [useDevMock, fetchSeatMap]);

  const [lostNotice, setLostNotice] = useState(null);
  const [holdActionError, setHoldActionError] = useState(null);
  const [isSeatSelectionValid, setIsSeatSelectionValid] = useState(true);
  const isSubmittingHoldRef = useRef(false);
  const pollRequestSeqRef = useRef(0);
  const lastResolvedPollSeqRef = useRef(0);
  const minPollSeqForReconcileRef = useRef(0);

  useEffect(() => {
    setLostNotice(null);
    setHoldActionError(null);
    setIsSeatSelectionValid(true);
    minPollSeqForReconcileRef.current = 0;
    lastResolvedPollSeqRef.current = 0;
    if (showtimeId) {
      setShowtime(showtimeId);
    }
  }, [showtimeId, setShowtime]);

  const trackedFetchSeatMap = useCallback(
    async (args) => {
      const seq = (pollRequestSeqRef.current += 1);
      const payload = await activeFetchSeatMap(args);
      if (!args?.signal?.aborted && seq > lastResolvedPollSeqRef.current) {
        lastResolvedPollSeqRef.current = seq;
      }
      return payload;
    },
    [activeFetchSeatMap],
  );

  const isShowtimeSynced = Boolean(showtimeId) && state.showtimeId === showtimeId;

  const { rows, seats, roomName, error, isLoading, refetch } = useSeatMap({
    showtimeId,
    fetchSeatMap: trackedFetchSeatMap,
    onServerTime: syncServerTime,
  });

  const seatById = useMemo(() => {
    const map = new Map();
    for (const seat of seats) {
      map.set(seat.id, seat);
    }
    return map;
  }, [seats]);

  const hasSeatData = rows.length > 0 || seats.length > 0;
  const isReady = isShowtimeSynced && hasSeatData;
  const canReconcileSeats =
    isReady && !isLoading && !error && seats.length > 0 && state.hold.status !== 'requesting';

  useEffect(() => {
    if (!canReconcileSeats || state.selectedSeatIds.length === 0) {
      return;
    }
    if (lastResolvedPollSeqRef.current < minPollSeqForReconcileRef.current) {
      return;
    }
    const ownHeldSet = state.hold.status === 'active' ? new Set(state.hold.seatIds) : null;
    const rawLostIds = selectLostSeatIds(seats, state.selectedSeatIds);
    const lostIds = ownHeldSet ? rawLostIds.filter((id) => !ownHeldSet.has(id)) : rawLostIds;
    if (lostIds.length === 0) {
      return;
    }
    const lostSet = new Set(lostIds);
    const remainingIds = state.selectedSeatIds.filter((id) => !lostSet.has(id));
    const labels = lostIds.map((id) => getSeatLabel(seatById, id)).join(', ');
    selectSeats(remainingIds);
    setLostNotice(`Một số ghế bạn chọn không còn trống và đã được bỏ chọn: ${labels}.`);
  }, [
    canReconcileSeats,
    seats,
    state.selectedSeatIds,
    state.hold.status,
    state.hold.seatIds,
    seatById,
    selectSeats,
  ]);

  const handleSelectionChange = useCallback(
    (nextSelectedSeatIds) => {
      if (!isReady) {
        return;
      }
      setLostNotice(null);
      setHoldActionError(null);
      selectSeats(nextSelectedSeatIds);
    },
    [isReady, selectSeats],
  );

  const handleValidationChange = useCallback((result) => {
    setIsSeatSelectionValid(Boolean(result?.valid));
  }, []);

  const isHolding = state.hold.status === 'requesting';

  const handleHoldAndContinue = useCallback(async () => {
    if (
      !isReady ||
      isHolding ||
      isSubmittingHoldRef.current ||
      state.selectedSeatIds.length === 0 ||
      !isSeatSelectionValid
    ) {
      return;
    }

    isSubmittingHoldRef.current = true;
    // Bỏ qua mọi response polling bắt đầu trước khi lệnh giữ ghế hoàn tất.
    minPollSeqForReconcileRef.current = pollRequestSeqRef.current + 1;
    setHoldActionError(null);
    try {
      const outcome = await requestHold();
      minPollSeqForReconcileRef.current = pollRequestSeqRef.current + 1;
      if (outcome?.ok) {
        const selectedForCheckout = state.selectedSeatIds
          .map((id) => seatById.get(id))
          .filter(Boolean)
          .map((seat) => ({
            id: seat.id,
            row: seat.row,
            number: seat.number,
            type: seat.type,
            price: seat.price,
          }));
        const targetPath = useDevMock ? '/checkout?mock=1' : '/checkout';
        navigate(targetPath, { state: { selectedSeats: selectedForCheckout } });
        return;
      }
      const holdError = outcome?.error;
      if (holdError?.status === 409) {
        const detailLabels = Array.isArray(holdError.details)
          ? holdError.details
              .map((detail) =>
                detail?.seatId ? getSeatLabel(seatById, detail.seatId) : detail?.message,
              )
              .filter(Boolean)
          : [];
        setHoldActionError(
          detailLabels.length > 0
            ? `Ghế bạn chọn không còn trống: ${detailLabels.join(', ')}. Vui lòng chọn lại.`
            : holdError.message || 'Một số ghế vừa được người khác chọn. Vui lòng chọn lại.',
        );
        refetch();
        return;
      }
      if (holdError?.status === 429) {
        setHoldActionError('Bạn thao tác quá nhanh. Vui lòng đợi một lát rồi thử lại.');
        return;
      }
      if (holdError?.status === 422) {
        setHoldActionError(
          holdError.message || 'Lựa chọn ghế không hợp lệ. Vui lòng kiểm tra lại.',
        );
        return;
      }
      setHoldActionError(holdError?.message || 'Không thể giữ ghế, vui lòng thử lại.');
    } finally {
      isSubmittingHoldRef.current = false;
    }
  }, [
    isReady,
    isHolding,
    state.selectedSeatIds,
    isSeatSelectionValid,
    requestHold,
    navigate,
    seatById,
    refetch,
    useDevMock,
  ]);

  const selectedSeats = useMemo(
    () => (isReady ? state.selectedSeatIds.map((id) => seatById.get(id)).filter(Boolean) : []),
    [isReady, state.selectedSeatIds, seatById],
  );

  const totals = useMemo(() => {
    if (selectedSeats.length === 0) {
      return null;
    }
    return calculateTotals({ seats: selectedSeats });
  }, [selectedSeats]);

  const selectedLabels = selectedSeats.map((seat) => `${seat.row}${seat.number}`);

  if (error?.status === 404) {
    return (
      <section aria-labelledby="seat-page-title" className="mx-auto max-w-4xl space-y-4 px-4 py-8">
        <h1 id="seat-page-title" className="text-2xl font-bold">
          Chọn ghế
        </h1>
        <p role="alert" className="text-destructive">
          Không tìm thấy suất chiếu.
        </p>
      </section>
    );
  }

  if (error?.status === 409) {
    return (
      <section aria-labelledby="seat-page-title" className="mx-auto max-w-4xl space-y-4 px-4 py-8">
        <h1 id="seat-page-title" className="text-2xl font-bold">
          Chọn ghế
        </h1>
        <p role="alert" className="text-destructive">
          Suất chiếu hiện không mở bán.
        </p>
      </section>
    );
  }

  if (error && !isReady) {
    return (
      <section aria-labelledby="seat-page-title" className="mx-auto max-w-4xl space-y-4 px-4 py-8">
        <h1 id="seat-page-title" className="text-2xl font-bold">
          Chọn ghế
        </h1>
        <p role="alert" className="text-destructive">
          {error.message || 'Không thể tải sơ đồ ghế. Vui lòng thử lại.'}
        </p>
        <Button type="button" variant="outline" onClick={() => refetch()}>
          Thử lại
        </Button>
      </section>
    );
  }

  if (!isReady) {
    return (
      <section aria-labelledby="seat-page-title" className="mx-auto max-w-4xl space-y-4 px-4 py-8">
        <h1 id="seat-page-title" className="text-2xl font-bold">
          Chọn ghế
        </h1>
        <p role="status" className="text-muted-foreground">
          Đang tải sơ đồ ghế…
        </p>
      </section>
    );
  }

  return (
    <section aria-labelledby="seat-page-title" className="mx-auto max-w-5xl space-y-6 px-4 py-8">
      <header className="space-y-1">
        <h1 id="seat-page-title" className="text-2xl font-bold">
          Chọn ghế
        </h1>
        {roomName ? <p className="text-muted-foreground">{roomName}</p> : null}
      </header>

      {error ? (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          <span>{error.message || 'Không thể làm mới sơ đồ ghế. Đang hiển thị dữ liệu cũ.'}</span>
          <Button type="button" variant="outline" size="sm" onClick={() => refetch()}>
            Thử lại
          </Button>
        </div>
      ) : null}

      {lostNotice ? (
        <p
          role="status"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {lostNotice}
        </p>
      ) : null}

      {holdActionError ? (
        <p
          role="alert"
          className="rounded-lg border border-destructive/40 bg-destructive/10 px-4 py-3 text-sm text-destructive"
        >
          {holdActionError}
        </p>
      ) : null}

      <SeatMap
        rows={rows}
        seats={seats}
        selectedSeatIds={state.selectedSeatIds}
        onSelectionChange={handleSelectionChange}
        onValidationChange={handleValidationChange}
      />

      <aside
        aria-label="Tóm tắt ghế đã chọn"
        className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-border bg-card px-5 py-4 text-card-foreground"
      >
        <div className="space-y-1">
          <p className="text-sm text-muted-foreground">Ghế đã chọn ({selectedLabels.length})</p>
          <p className="font-medium">
            {selectedLabels.length > 0 ? selectedLabels.join(', ') : 'Chưa chọn ghế nào'}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-4">
          <div className="text-right">
            <p className="text-sm text-muted-foreground">Tạm tính</p>
            <p className="text-lg font-bold">{formatVnd(totals?.totalAmount ?? 0)}</p>
          </div>
          <Button
            type="button"
            disabled={selectedSeats.length === 0 || isHolding || !isSeatSelectionValid}
            onClick={handleHoldAndContinue}
          >
            {isHolding ? 'Đang giữ ghế…' : 'Giữ ghế và tiếp tục'}
          </Button>
        </div>
      </aside>
    </section>
  );
}

export function Component() {
  return <SeatSelectionPage />;
}
