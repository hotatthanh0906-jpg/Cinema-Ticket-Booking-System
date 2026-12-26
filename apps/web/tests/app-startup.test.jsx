import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { clearAccessToken } from '@/lib/auth';
import { clearGuestToken } from '@/lib/guest-token';

const { roots } = vi.hoisted(() => ({ roots: [] }));

vi.mock('react-dom/client', async (importOriginal) => {
  const actual = await importOriginal();

  return {
    ...actual,
    createRoot(...args) {
      const root = actual.createRoot(...args);
      roots.push(root);
      return root;
    },
  };
});

afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) {
      root.unmount();
    }
  });

  document.getElementById('root')?.remove();
  clearAccessToken();
  clearGuestToken();
  vi.unstubAllGlobals();
});

it('khởi động, kiểm tra phiên khách và điều hướng giữa các trang', async () => {
  clearAccessToken();
  clearGuestToken();

  vi.stubGlobal(
    'fetch',
    vi.fn((input) => {
      const url = new URL(String(input), 'http://localhost');

      if (url.pathname === '/api/v1/auth/refresh') {
        return Promise.resolve(
          Response.json(
            {
              error: {
                code: 'UNAUTHENTICATED',
                message: 'Bạn chưa đăng nhập.',
                details: [],
              },
            },
            { status: 401 },
          ),
        );
      }

      if (url.pathname === '/api/v1/movies' || url.pathname === '/api/v1/genres') {
        return Promise.resolve(
          Response.json({
            data: [],
            meta: {
              page: 1,
              pageSize: Number(url.searchParams.get('pageSize') ?? 12),
              total: 0,
              totalPages: 0,
            },
          }),
        );
      }

      return Promise.resolve(
        Response.json(
          { error: { code: 'NOT_FOUND', message: 'Không tìm thấy.' } },
          { status: 404 },
        ),
      );
    }),
  );

  const container = document.createElement('div');
  container.id = 'root';
  document.body.append(container);
  window.history.replaceState(null, '', '/');

  await act(async () => {
    await import('@/main.jsx');
  });

  expect(
    await screen.findByRole('heading', {
      level: 1,
      name: 'Phim đang chiếu',
    }),
  ).not.toBeNull();

  expect(screen.getByRole('navigation', { name: 'Điều hướng chính' })).not.toBeNull();

  expect(screen.queryByRole('alert')).toBeNull();

  for (const [label, path] of [
    ['Phim', '/movies'],
    ['Tra cứu vé', '/lookup'],
    ['Đăng nhập', '/login'],
  ]) {
    await act(async () => {
      fireEvent.click(screen.getByRole('link', { name: label, exact: true }));
    });

    expect(await screen.findByRole('heading', { level: 1, name: label })).not.toBeNull();

    expect(window.location.pathname).toBe(path);
  }

  await act(async () => {
    window.history.pushState(null, '', '/khong-ton-tai');
    window.dispatchEvent(new PopStateEvent('popstate'));
  });

  expect(
    await screen.findByRole('heading', {
      level: 1,
      name: 'Không tìm thấy trang',
    }),
  ).not.toBeNull();

  const refreshCalls = fetch.mock.calls.filter(([input]) => input === '/api/v1/auth/refresh');
  expect(refreshCalls).toHaveLength(1);
  expect(refreshCalls[0][1]).toEqual(
    expect.objectContaining({
      method: 'POST',
      credentials: 'include',
    }),
  );

  for (const [input] of fetch.mock.calls) {
    const pathname = new URL(String(input), 'http://localhost').pathname;
    expect(['/api/v1/auth/refresh', '/api/v1/movies', '/api/v1/genres']).toContain(pathname);
  }
});
