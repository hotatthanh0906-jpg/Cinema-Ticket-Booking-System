import { createElement } from 'react';
import { act, cleanup, render, screen } from '@testing-library/react';
import { useQuery } from '@tanstack/react-query';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/app/App.jsx';
import { apiFetch, refreshAccessToken } from '@/lib/api';
import { createQueryClient } from '@/lib/query-client';
import { getAccessToken, setAccessToken, clearAccessToken } from '@/lib/auth';
import { clearGuestToken } from '@/lib/guest-token';

const activeResources = [];

function QueryPage() {
  const query = useQuery({
    queryKey: ['movies'],
    queryFn: ({ signal }) => apiFetch('/movies', { signal }),
    retryDelay: 0,
  });

  if (query.isPending) {
    return <p role="status">Đang tải phim…</p>;
  }

  if (query.isError) {
    return <p role="alert">{query.error.message}</p>;
  }

  return (
    <ul aria-label="Danh sách phim">
      {query.data.data.map((movie) => (
        <li key={movie.id}>{movie.title}</li>
      ))}
    </ul>
  );
}

function ProfilePage() {
  const query = useQuery({
    queryKey: ['users', 'me'],
    queryFn: ({ signal }) => apiFetch('/users/me', { signal }),
    retryDelay: 0,
  });

  if (query.isPending) {
    return <p role="status">Đang tải hồ sơ…</p>;
  }

  if (query.isError) {
    return <p role="alert">{query.error.message}</p>;
  }

  return <p>{query.data.data.fullName}</p>;
}

function renderQueryPage(Component = QueryPage, path = '/movies') {
  const client = createQueryClient();
  const router = createMemoryRouter([{ path, Component }], {
    initialEntries: [path],
  });

  activeResources.push({ client, router });
  render(createElement(App, { router, queryClient: client }));

  return client;
}

beforeEach(() => {
  clearAccessToken();
  clearGuestToken();
  vi.stubGlobal('fetch', vi.fn());
});

afterEach(() => {
  cleanup();

  for (const { client, router } of activeResources.splice(0)) {
    client.clear();
    router.dispose();
  }

  clearAccessToken();
  clearGuestToken();
  vi.unstubAllGlobals();
});

describe('QueryClientProvider trong ứng dụng', () => {
  it('hiển thị dữ liệu từ apiFetch và lưu vào cache', async () => {
    const payload = {
      data: [
        {
          id: '11111111-1111-4111-8111-111111111111',
          title: 'Phim thử nghiệm',
        },
      ],
    };

    fetch.mockResolvedValueOnce(Response.json(payload));

    const client = renderQueryPage();

    const item = await screen.findByRole('listitem');

    expect(item.textContent).toBe('Phim thử nghiệm');
    expect(client.getQueryData(['movies'])).toEqual(payload);
    expect(fetch).toHaveBeenCalledTimes(1);
    expect(fetch).toHaveBeenCalledWith(
      '/api/v1/movies',
      expect.objectContaining({
        signal: expect.any(AbortSignal),
      }),
    );
  });

  it('hiển thị lỗi và không tự thử lại query thất bại', async () => {
    fetch.mockImplementation(async () =>
      Response.json(
        {
          error: {
            code: 'INTERNAL_ERROR',
            message: 'Không thể tải danh sách phim.',
            details: [],
          },
        },
        { status: 500 },
      ),
    );

    renderQueryPage();

    const alert = await screen.findByRole('alert');

    expect(alert.textContent).toBe('Không thể tải danh sách phim.');
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it.each(['logout', 'login'])(
    'xóa cache và thay dữ liệu đang hiển thị sau thao tác %s',
    async (action) => {
      setAccessToken('test-only-old-token');

      const oldPayload = {
        data: [{ id: 'test-movie', title: 'Phim trước khi đổi phiên' }],
      };
      const newPayload = {
        data: [{ id: 'test-movie', title: 'Phim sau khi đổi phiên' }],
      };

      fetch
        .mockResolvedValueOnce(Response.json(oldPayload))
        .mockImplementation(async () => Response.json(newPayload));

      const client = renderQueryPage();

      await screen.findByText('Phim trước khi đổi phiên');

      client.setQueryData(['users', 'me'], {
        data: { fullName: 'Tài khoản cũ' },
      });

      await act(async () => {
        if (action === 'logout') {
          clearAccessToken();
        } else {
          setAccessToken('test-only-new-login');
        }
      });

      expect(client.getQueryData(['users', 'me'])).toBeUndefined();

      await screen.findByText('Phim sau khi đổi phiên');

      expect(screen.queryByText('Phim trước khi đổi phiên')).toBeNull();
      expect(fetch).toHaveBeenCalledTimes(2);
    },
  );

  it('giữ cache và giao diện khi refresh token trong cùng phiên', async () => {
    setAccessToken('test-only-old-token');

    const movies = {
      data: [{ id: 'test-movie', title: 'Phim thử nghiệm' }],
    };
    const profile = {
      data: { fullName: 'Tài khoản hiện tại' },
    };

    fetch
      .mockResolvedValueOnce(Response.json(movies))
      .mockResolvedValueOnce(
        Response.json({ data: { accessToken: 'test-only-refreshed-token' } }),
      );

    const client = renderQueryPage();

    await screen.findByText('Phim thử nghiệm');

    client.setQueryData(['users', 'me'], profile);

    await act(async () => {
      await refreshAccessToken();
    });

    expect(client.getQueryData(['users', 'me'])).toEqual(profile);
    expect(client.getQueryData(['movies'])).toEqual(movies);
    expect(screen.getByText('Phim thử nghiệm')).not.toBeNull();
    expect(fetch).toHaveBeenCalledTimes(2);
  });

  it.each([false, true])(
    'kết thúc với lỗi khi refresh bị từ chối, có token cũ: %s',
    async (hadAccessToken) => {
      if (hadAccessToken) {
        setAccessToken('test-only-old-token');
      }

      const message = 'Phiên đăng nhập không còn hợp lệ.';

      fetch.mockImplementation(async (url, options) => {
        if (fetch.mock.calls.length > 6) {
          throw new TypeError('test-only-request-limit');
        }

        let code = 'UNAUTHENTICATED';

        if (
          url !== '/api/v1/auth/refresh' &&
          options.headers.has('Authorization')
        ) {
          code = 'TOKEN_EXPIRED';
        }

        return Response.json(
          {
            error: {
              code,
              message,
              details: [],
            },
          },
          { status: 401 },
        );
      });

      renderQueryPage(ProfilePage, '/me');

      const alert = await screen.findByRole('alert');

      expect(alert.textContent).toBe(message);
      expect(getAccessToken()).toBeNull();
      expect(fetch).toHaveBeenCalledTimes(hadAccessToken ? 4 : 2);
    },
  );
});
