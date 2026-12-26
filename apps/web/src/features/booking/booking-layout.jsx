/**
 * Layout route không có path, mount `BookingProvider` dùng chung cho
 * trang chọn ghế (`showtimes/:showtimeId/seats`) và trang `checkout`.
 * Ở chế độ DEV kèm `?mock=1`, dùng `createHold`/`releaseHold` giả để thử luồng không cần API.
 */

import { useMemo } from 'react';
import { Outlet, useSearchParams } from 'react-router';
import { bookingApi, guestTokenStore } from './booking-api.js';
import { BookingProvider } from './booking-provider.jsx';

const MOCK_HOLD_TTL_MS = 10 * 60 * 1000;

function createMockBookingApi() {
  return {
    ...bookingApi,
    async createHold({ seatIds }) {
      return {
        holdId: `mock-hold-${Date.now()}`,
        seatIds: [...seatIds],
        expiresAt: new Date(Date.now() + MOCK_HOLD_TTL_MS).toISOString(),
        guestToken: 'mock-guest-token',
      };
    },
    async releaseHold() {
      return undefined;
    },
  };
}

export default function BookingLayout() {
  const [searchParams] = useSearchParams();
  const useDevMock = import.meta.env.DEV && searchParams.get('mock') === '1';
  const activeBookingApi = useMemo(
    () => (useDevMock ? createMockBookingApi() : bookingApi),
    [useDevMock],
  );

  return (
    <BookingProvider bookingApi={activeBookingApi} guestTokenStore={guestTokenStore}>
      <Outlet />
    </BookingProvider>
  );
}
