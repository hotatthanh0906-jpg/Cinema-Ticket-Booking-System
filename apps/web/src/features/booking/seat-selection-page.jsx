/**
 * Trang chọn ghế cho suất chiếu (`showtimes/:showtimeId/seats`).
 * Đồng bộ `showtimeId` vào `BookingProvider`, polling sơ đồ ghế qua `useSeatMap`,
 * tự bỏ ghế đã mất khi dữ liệu mới về, và hiển thị tạm tính bằng `calculateTotals`.
 * Chưa gồm nút giữ ghế (bước sau).
 */

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useParams, useSearchParams } from 'react-router';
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
  const [searchParams] = useSearchParams();
  const { state, setShowtime, selectSeats, syncServerTime } = useBooking();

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

  useEffect(() => {
    setLostNotice(null);
    if (showtimeId) {
      setShowtime(showtimeId);
    }
  }, [showtimeId, setShowtime]);

  const isShowtimeSynced = Boolean(showtimeId) && state.showtimeId === showtimeId;

  const { rows, seats, roomName, error, isLoading, refetch } = useSeatMap({
    showtimeId,
    fetchSeatMap: activeFetchSeatMap,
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
  const canReconcileSeats = isReady && !isLoading && !error && seats.length > 0;

  useEffect(() => {
    if (!canReconcileSeats || state.selectedSeatIds.length === 0) {
      return;
    }
    const lostIds = selectLostSeatIds(seats, state.selectedSeatIds);
    if (lostIds.length === 0) {
      return;
    }
    const lostSet = new Set(lostIds);
    const remainingIds = state.selectedSeatIds.filter((id) => !lostSet.has(id));
    const labels = lostIds.map((id) => getSeatLabel(seatById, id)).join(', ');
    selectSeats(remainingIds);
    setLostNotice(`Một số ghế bạn chọn không còn trống và đã được bỏ chọn: ${labels}.`);
  }, [canReconcileSeats, seats, state.selectedSeatIds, seatById, selectSeats]);

  const handleSelectionChange = useCallback(
    (nextSelectedSeatIds) => {
      if (!isReady) {
        return;
      }
      setLostNotice(null);
      selectSeats(nextSelectedSeatIds);
    },
    [isReady, selectSeats],
  );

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

      <SeatMap
        rows={rows}
        seats={seats}
        selectedSeatIds={state.selectedSeatIds}
        onSelectionChange={handleSelectionChange}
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
        <div className="text-right">
          <p className="text-sm text-muted-foreground">Tạm tính</p>
          <p className="text-lg font-bold">{formatVnd(totals?.totalAmount ?? 0)}</p>
        </div>
      </aside>
    </section>
  );
}

export function Component() {
  return <SeatSelectionPage />;
}
