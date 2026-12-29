import { act, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAccessToken, clearAccessToken } from '@/lib/auth';
import App from '@/app/App.jsx';
import { routes } from '@/app/router.jsx';
import RouteErrorPage from '@/app/pages/route-error-page.jsx';
import { createElement } from 'react';

const activeRouters = [];

function renderRoute(path, routeDefinitions = routes) {
  const router = createMemoryRouter(routeDefinitions, {
    initialEntries: [path],
  });

  activeRouters.push(router);
  render(createElement(App, { router }));

  return router;
}

afterEach(() => {
  clearAccessToken();
  vi.unstubAllGlobals();
  for (const router of activeRouters.splice(0)) {
    router.dispose();
  }
});

const LAZY_WAIT_OPTIONS = { timeout: 15_000 };
const LAZY_TEST_TIMEOUT = 30_000;

describe('Các route khung khách hàng', () => {
  it(
    'bấm logo Lumia trở về trang chủ',
    async () => {
      const router = renderRoute('/movies');
      await screen.findByRole('heading', { level: 1, name: 'Phim' }, LAZY_WAIT_OPTIONS);
      const logo = screen.getByRole('link', { name: 'Lumia — Trang chủ' });
      expect(screen.getByRole('img', { name: 'Lumia' })).not.toBeNull();
      await act(async () => {
        fireEvent.click(logo);
      });
      await screen.findByRole('heading', { level: 1, name: 'Phim đang chiếu' }, LAZY_WAIT_OPTIONS);
      expect(router.state.location.pathname).toBe('/');
    },
    LAZY_TEST_TIMEOUT,
  );
  it.each([['/checkout', 'Bắp nước và thông tin liên hệ']])(
    'hiển thị placeholder tại %s',
    async (path, title) => {
      renderRoute(path);

      expect(
        await screen.findByRole('heading', { level: 1, name: title }, LAZY_WAIT_OPTIONS),
      ).not.toBeNull();

      expect(screen.getByRole('navigation', { name: 'Điều hướng chính' })).not.toBeNull();
    },
  );
  it(
    'hiển thị trang thanh toán tại /payment/demo-booking',
    async () => {
      renderRoute('/payment/demo-booking');

      expect(
        await screen.findByRole(
          'heading',
          { level: 1, name: 'Không tìm thấy đặt chỗ' },
          LAZY_WAIT_OPTIONS,
        ),
      ).not.toBeNull();

      expect(screen.getByRole('navigation', { name: 'Điều hướng chính' })).not.toBeNull();
    },
    LAZY_TEST_TIMEOUT,
  );
  it.each(['/me', '/me/bookings'])('guest tại %s được chuyển đến đăng nhập', async (path) => {
    const router = renderRoute(path);
    await screen.findByRole('heading', { level: 1, name: 'Đăng nhập' });
    expect(router.state.location.pathname).toBe('/login');
    expect(router.state.location.state.from).toBe(path);
  });
});

describe('Router quản trị', () => {
  beforeEach(() => {
    setAccessToken('test-only-admin-token');
    vi.stubGlobal(
      'fetch',
      vi.fn(async (url) => {
        const target = String(url);
        if (
          target.startsWith('/api/v1/users?') ||
          target.startsWith('/api/v1/reports/') ||
          target.startsWith('/api/v1/cinemas') ||
          target.startsWith('/api/v1/movies')
        ) {
          return Response.json({
            data: [],
            meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
          });
        }
        return Response.json({
          data: {
            id: '11111111-1111-4111-8111-111111111111',
            email: 'admin@example.test',
            fullName: 'Quản trị viên',
            phone: null,
            role: 'admin',
            cinemaId: null,
          },
        });
      }),
    );
  });
  it.each([
    ['/admin', 'Tổng quan'],
    ['/admin/users', 'Người dùng'],
    ['/admin/check-in', 'Soát vé'],
    ['/admin/cinemas/demo-cinema/rooms', 'Phòng và sơ đồ ghế'],
  ])(
    'hiển thị đúng trang tại %s',
    async (path, title) => {
      renderRoute(path);

      expect(
        await screen.findByRole('heading', { level: 1, name: title }, LAZY_WAIT_OPTIONS),
      ).not.toBeNull();

      expect(screen.getByRole('navigation', { name: 'Điều hướng quản trị' })).not.toBeNull();
    },
    LAZY_TEST_TIMEOUT,
  );

  it('chuyển trang và đánh dấu đúng mục đang mở', async () => {
    const router = renderRoute('/admin');

    await screen.findByRole('heading', { level: 1, name: 'Tổng quan' });

    const overview = screen.getByRole('link', {
      name: 'Tổng quan',
      exact: true,
    });

    expect(overview.getAttribute('aria-current')).toBe('page');

    await act(async () => {
      fireEvent.click(
        screen.getByRole('link', {
          name: 'Người dùng',
          exact: true,
        }),
      );
    });

    await screen.findByRole('heading', { level: 1, name: 'Người dùng' });

    expect(router.state.location.pathname).toBe('/admin/users');
    expect(overview.getAttribute('aria-current')).toBeNull();
    expect(
      screen.getByRole('link', { name: 'Người dùng', exact: true }).getAttribute('aria-current'),
    ).toBe('page');
  });

  it('bấm logo quản trị quay về trang chủ khách hàng', async () => {
    renderRoute('/admin');

    await screen.findByRole('heading', { level: 1, name: 'Tổng quan' });

    await act(async () => {
      fireEvent.click(
        screen.getByRole('link', {
          name: 'Lumia — Trang chủ',
        }),
      );
    });

    await screen.findByRole('heading', {
      level: 1,
      name: 'Phim đang chiếu',
    });

    expect(screen.getByRole('navigation', { name: 'Điều hướng chính' })).not.toBeNull();
    expect(screen.queryByRole('navigation', { name: 'Điều hướng quản trị' })).toBeNull();
  });

  it('giữ layout quản trị khi đường dẫn con không tồn tại', async () => {
    renderRoute('/admin/khong-ton-tai');

    await screen.findByRole('heading', {
      level: 1,
      name: 'Không tìm thấy trang',
    });

    expect(screen.getByRole('navigation', { name: 'Điều hướng quản trị' })).not.toBeNull();
  });
});

it('hiển thị lỗi chung khi loader thất bại', async () => {
  renderRoute('/broken', [
    {
      path: '/broken',
      loader() {
        throw new Error('test-only-private-detail');
      },
      Component: () => null,
      HydrateFallback: () => null,
      ErrorBoundary: RouteErrorPage,
    },
  ]);

  await screen.findByRole('heading', {
    level: 1,
    name: 'Không thể tải trang',
  });

  expect(screen.getByRole('alert').textContent).toContain('Vui lòng thử tải lại trang');
  expect(document.body.textContent).not.toContain('test-only-private-detail');
  expect(screen.getByRole('link', { name: 'Tải lại trang chủ' }).getAttribute('href')).toBe('/');
});
