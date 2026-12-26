import CustomerLayout from './layouts/customer-layout.jsx';
import AdminLayout from './layouts/admin-layout.jsx';
import RouteErrorPage from './pages/route-error-page.jsx';
import RequireCustomer from '@/features/auth/require-customer';
import BookingLayout from '../features/booking/booking-layout.jsx';

const CUSTOMER_PAGES = [
  { path: 'movies', title: 'Phim' },
  { path: 'movies/:movieId', title: 'Chi tiết phim' },
  { path: 'lookup', title: 'Tra cứu vé' },
];

const ADMIN_PAGES = [
  { path: 'cinemas', title: 'Cụm rạp' },
  { path: 'cinemas/:cinemaId/rooms', title: 'Phòng và sơ đồ ghế' },
  { path: 'movies', title: 'Phim' },
  { path: 'pricing', title: 'Giá vé và combo' },
  { path: 'showtimes', title: 'Suất chiếu' },
  { path: 'bookings', title: 'Đặt chỗ' },
  { path: 'users', title: 'Người dùng' },
  { path: 'check-in', title: 'Soát vé' },
];

function RouteLoading() {
  return (
    <main className="flex min-h-dvh items-center justify-center px-6">
      <p role="status" className="text-muted-foreground">
        Đang tải trang…
      </p>
    </main>
  );
}

export const routes = [
  {
    id: 'customer',
    path: '/',
    Component: CustomerLayout,
    ErrorBoundary: RouteErrorPage,
    HydrateFallback: RouteLoading,
    children: [
      {
        index: true,
        handle: { title: 'Phim đang chiếu' },
        lazy: () => import('./pages/placeholder-page.jsx'),
      },
      ...CUSTOMER_PAGES.map(({ path, title }) => ({
        path,
        handle: { title },
        lazy: () => import('./pages/placeholder-page.jsx'),
      })),
      { path: 'login', lazy: () => import('@/features/auth/login-page') },
      { path: 'register', lazy: () => import('@/features/auth/register-page') },
      { path: 'verify-email', lazy: () => import('@/features/auth/verify-email-page') },
      { path: 'forgot-password', lazy: () => import('@/features/auth/forgot-password-page') },
      { path: 'reset-password', lazy: () => import('@/features/auth/reset-password-page') },
      {
        path: 'payment/:bookingId',
        handle: { title: 'Thanh toán và vé' },
        lazy: () => import('../features/booking/payment-page.jsx'),
      },
      {
        Component: RequireCustomer,
        children: [
          { path: 'me', lazy: () => import('@/features/account/profile-page') },
          { path: 'me/bookings', lazy: () => import('@/features/account/booking-history-page') },
        ],
      },
      {
        Component: BookingLayout,
        children: [
          {
            path: 'showtimes/:showtimeId/seats',
            handle: { title: 'Chọn ghế' },
            lazy: () => import('../features/booking/seat-selection-page.jsx'),
          },
          {
            path: 'checkout',
            handle: { title: 'Bắp nước và thông tin liên hệ' },
            lazy: () => import('../features/booking/checkout-page.jsx'),
          },
        ],
      },
      {
        path: '*',
        lazy: () => import('./pages/not-found-page.jsx'),
      },
    ],
  },
  {
    id: 'admin',
    path: '/admin',
    Component: AdminLayout,
    ErrorBoundary: RouteErrorPage,
    HydrateFallback: RouteLoading,
    children: [
      {
        index: true,
        handle: { title: 'Tổng quan' },
        lazy: () => import('./pages/placeholder-page.jsx'),
      },
      ...ADMIN_PAGES.map(({ path, title }) => ({
        path,
        handle: { title },
        lazy: () => import('./pages/placeholder-page.jsx'),
      })),
      {
        path: '*',
        lazy: () => import('./pages/not-found-page.jsx'),
      },
    ],
  },
];
