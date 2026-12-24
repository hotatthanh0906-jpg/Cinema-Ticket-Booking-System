/**
 * Layout route không có path, mount `BookingProvider` dùng chung cho
 * trang chọn ghế (`showtimes/:showtimeId/seats`) và trang `checkout`.
 */

import { Outlet } from 'react-router';
import { bookingApi, guestTokenStore } from './booking-api.js';
import { BookingProvider } from './booking-provider.jsx';

export default function BookingLayout() {
  return (
    <BookingProvider bookingApi={bookingApi} guestTokenStore={guestTokenStore}>
      <Outlet />
    </BookingProvider>
  );
}
