/**
 * Hook polling sơ đồ ghế theo chu kỳ bằng TanStack Query và hàm thuần tìm ghế đã mất.
 */

import { useEffect, useRef } from 'react';
import { useQuery } from '@tanstack/react-query';

export const SEAT_POLL_INTERVAL_MS = 5000;

const EMPTY_LIST = [];

/**
 * Tìm các ghế đang chọn nhưng không còn khả dụng (`sold`, `held` hoặc không còn trong danh sách).
 * Ghế `available` và `heldByMe` không bị coi là mất. Giữ nguyên thứ tự chọn.
 *
 * @param {Array<{ id: string, status: string }>} seats
 * @param {string[]} selectedSeatIds
 * @returns {string[]}
 */
export function selectLostSeatIds(seats, selectedSeatIds) {
  if (!Array.isArray(selectedSeatIds) || selectedSeatIds.length === 0) {
    return [];
  }

  const statusById = new Map();
  if (Array.isArray(seats)) {
    for (const seat of seats) {
      statusById.set(seat.id, seat.status);
    }
  }

  return selectedSeatIds.filter((id) => {
    const status = statusById.get(id);
    return status === undefined || status === 'sold' || status === 'held';
  });
}

/**
 * Tải và tự động làm mới sơ đồ ghế của một suất chiếu.
 * Tự dừng polling khi tab ẩn hoặc khi gặp lỗi 404 / 409 (suất không còn mở bán).
 *
 * @param {Object} params
 * @param {string | null | undefined} params.showtimeId
 * @param {(args: { showtimeId: string, signal: AbortSignal }) => Promise<any>} params.fetchSeatMap
 * @param {number} [params.intervalMs=SEAT_POLL_INTERVAL_MS]
 * @param {(serverTime: string) => void} [params.onServerTime]
 */
export function useSeatMap({
  showtimeId,
  fetchSeatMap,
  intervalMs = SEAT_POLL_INTERVAL_MS,
  onServerTime,
}) {
  const onServerTimeRef = useRef(onServerTime);
  const lastServerTimeRef = useRef(null);

  useEffect(() => {
    onServerTimeRef.current = onServerTime;
  }, [onServerTime]);

  const query = useQuery({
    queryKey: ['seat-map', showtimeId],
    queryFn: ({ signal }) => fetchSeatMap({ showtimeId, signal }),
    enabled: Boolean(showtimeId),
    staleTime: 0,
    refetchOnWindowFocus: true,
    refetchIntervalInBackground: false,
    refetchInterval: (q) => {
      const status = q.state.error?.status;
      if (status === 404 || status === 409) {
        return false;
      }
      return intervalMs;
    },
  });

  const seatMapData = query.data?.data;
  const rows = seatMapData?.rows ?? EMPTY_LIST;
  const seats = seatMapData?.seats ?? EMPTY_LIST;
  const roomName = seatMapData?.roomName ?? '';
  const serverTime = query.data?.serverTime ?? null;

  useEffect(() => {
    if (serverTime && serverTime !== lastServerTimeRef.current) {
      lastServerTimeRef.current = serverTime;
      onServerTimeRef.current?.(serverTime);
    }
  }, [serverTime]);

  return {
    rows,
    seats,
    roomName,
    serverTime,
    error: query.error,
    isLoading: query.isLoading,
    isFetching: query.isFetching,
    refetch: query.refetch,
  };
}
