export const ADMIN_ROLES = Object.freeze(['staff', 'manager', 'admin']);

export const ADMIN_NAV_ITEMS = [
  { path: '', to: '/admin', label: 'Tổng quan', end: true, roles: ['manager', 'admin'] },
  { path: 'cinemas', to: '/admin/cinemas', label: 'Cụm rạp', roles: ['admin'] },
  { path: 'movies', to: '/admin/movies', label: 'Phim', roles: ['admin'] },
  { path: 'pricing', to: '/admin/pricing', label: 'Giá vé và combo', roles: ['admin'] },
  { path: 'showtimes', to: '/admin/showtimes', label: 'Suất chiếu', roles: ['manager', 'admin'] },
  { path: 'bookings', to: '/admin/bookings', label: 'Đặt chỗ', roles: ['manager', 'admin'] },
  { path: 'users', to: '/admin/users', label: 'Người dùng', roles: ['admin'] },
  { path: 'check-in', to: '/admin/check-in', label: 'Soát vé', roles: ADMIN_ROLES },
];

export const ADMIN_ROUTE_ITEMS = [
  ...ADMIN_NAV_ITEMS,
  { path: 'cinemas/:cinemaId/rooms', label: 'Phòng và sơ đồ ghế', roles: ['admin'] },
];
