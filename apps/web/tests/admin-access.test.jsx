import { fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '@/app/App';
import { routes } from '@/app/router';

const session = vi.hoisted(() => ({ current: {} }));
vi.mock('@/features/auth/use-auth', () => ({ useAuth: () => session.current }));
const routers = [];
function open(path) {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  routers.push(router);
  render(<App router={router} />);
  return router;
}
beforeEach(() => {
  session.current = {
    isAuthenticated: true,
    user: { id: 'admin-id', role: 'admin', fullName: 'Quản trị viên' },
    isPending: false,
    recoveryError: false,
    error: null,
    refetch: vi.fn(),
  };
  vi.stubGlobal(
    'fetch',
    vi.fn(async () =>
      Response.json({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } }),
    ),
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  for (const router of routers.splice(0)) router.dispose();
});

const pages = [
  ['/admin', 'Tổng quan', ['manager', 'admin']],
  ['/admin/cinemas', 'Cụm rạp', ['admin']],
  ['/admin/cinemas/a/rooms', 'Phòng và sơ đồ ghế', ['admin']],
  ['/admin/movies', 'Phim', ['admin']],
  ['/admin/pricing', 'Giá vé và combo', ['admin']],
  ['/admin/showtimes', 'Suất chiếu', ['manager', 'admin']],
  ['/admin/bookings', 'Đặt chỗ', ['manager', 'admin']],
  ['/admin/users', 'Người dùng', ['admin']],
  ['/admin/check-in', 'Soát vé', ['staff', 'manager', 'admin']],
];
const LAZY_WAIT_OPTIONS = { timeout: 15_000 };
const LAZY_TEST_TIMEOUT = 30_000;

it.each(
  pages.flatMap(([path, title, allowed]) =>
    ['customer', 'staff', 'manager', 'admin'].map((role) => [
      path,
      title,
      role,
      allowed.includes(role),
    ]),
  ),
)(
  '%s với vai trò %s (%s) đúng quyền=%s',
  async (path, title, role, allowed) => {
    session.current.user.role = role;
    open(path);
    await screen.findByRole(
      'heading',
      {
        level: 1,
        name: allowed ? title : 'Không có quyền truy cập',
      },
      LAZY_WAIT_OPTIONS,
    );
    if (role === 'customer')
      expect(screen.queryByRole('navigation', { name: 'Điều hướng quản trị' })).toBeNull();
  },
  LAZY_TEST_TIMEOUT,
);
it.each(['/admin', '/admin/users', '/admin/abc?x=1#part'])(
  'guest tại %s được đưa đến login mà không lộ layout',
  async (path) => {
    session.current.isAuthenticated = false;
    session.current.user = null;
    const router = open(path);
    await screen.findByRole('heading', { name: 'Đăng nhập' });
    expect(router.state.location.state.from).toBe(path);
    expect(screen.queryByRole('navigation', { name: 'Điều hướng quản trị' })).toBeNull();
  },
);
it.each([
  [{ isPending: true }, 'Đang tải tài khoản…'],
  [{ recoveryError: true }, /Cần khôi phục phiên/],
  [{ error: new Error('test-only') }, 'Không thể tải hồ sơ. Vui lòng thử lại.'],
])('trạng thái phiên %j không render sidebar', async (change, message) => {
  Object.assign(session.current, change);
  open('/admin/abc');
  await screen.findByText(message);
  expect(screen.queryByRole('navigation', { name: 'Điều hướng quản trị' })).toBeNull();
});
it('lỗi hồ sơ cho phép thử lại', async () => {
  session.current.error = new Error('test-only');
  open('/admin');
  fireEvent.click(await screen.findByRole('button', { name: 'Thử tải hồ sơ lại' }));
  expect(session.current.refetch).toHaveBeenCalledOnce();
});
it.each([
  ['staff', ['Soát vé']],
  ['manager', ['Tổng quan', 'Suất chiếu', 'Đặt chỗ', 'Soát vé']],
  [
    'admin',
    [
      'Tổng quan',
      'Cụm rạp',
      'Phim',
      'Giá vé và combo',
      'Suất chiếu',
      'Đặt chỗ',
      'Người dùng',
      'Soát vé',
    ],
  ],
])('sidebar chỉ có mục được phép cho %s', async (role, expected) => {
  session.current.user.role = role;
  open('/admin/check-in');
  const nav = await screen.findByRole('navigation', { name: 'Điều hướng quản trị' });
  expect([...nav.querySelectorAll('a')].map((link) => link.textContent)).toEqual(expected);
});
it('customer không thấy layout tại đường dẫn admin lạ', async () => {
  session.current.user.role = 'customer';
  open('/admin/abc');
  await screen.findByRole('heading', { name: 'Không có quyền truy cập' });
  expect(screen.queryByRole('navigation', { name: 'Điều hướng quản trị' })).toBeNull();
});
it('danh tính thiếu role bị chặn', async () => {
  session.current.user = {};
  open('/admin');
  await screen.findByRole('heading', { name: 'Không có quyền truy cập' });
});
