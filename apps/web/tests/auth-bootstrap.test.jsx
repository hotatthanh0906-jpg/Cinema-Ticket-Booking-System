import { createElement, StrictMode } from 'react';
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import AuthBootstrap from '@/app/auth-bootstrap.jsx';
import { getAccessToken, clearAccessToken } from '@/lib/auth';
import { clearGuestToken } from '@/lib/guest-token';

function anonymousResponse() {
  return Response.json(
    {
      error: {
        code: 'UNAUTHENTICATED',
        message: 'Bạn chưa đăng nhập.',
        details: [],
      },
    },
    { status: 401 },
  );
}

function renderBootstrap() {
  render(
    createElement(
      StrictMode,
      null,
      createElement(AuthBootstrap, null, createElement('p', null, 'Ứng dụng')),
    ),
  );
}

beforeEach(() => {
  clearAccessToken();
  clearGuestToken();
  vi.stubGlobal('fetch', vi.fn());
});

afterEach(() => {
  cleanup();
  clearAccessToken();
  clearGuestToken();
  vi.unstubAllGlobals();
});

describe('Khôi phục phiên khi mở ứng dụng', () => {
  it('hiển thị trạng thái tải rồi mở ứng dụng cho khách', async () => {
    let finishRequest;

    fetch.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishRequest = resolve;
        }),
    );

    renderBootstrap();

    expect(screen.getByRole('status').textContent)
      .toBe('Đang khôi phục phiên…');
    expect(screen.queryByText('Ứng dụng')).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);

    await act(async () => {
      finishRequest(anonymousResponse());
    });

    await screen.findByText('Ứng dụng');

    expect(screen.queryByRole('alert')).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('khôi phục token trước khi hiển thị ứng dụng', async () => {
    fetch.mockResolvedValueOnce(
      Response.json({ data: { accessToken: 'test-only-restored-token' } }),
    );

    renderBootstrap();

    await screen.findByText('Ứng dụng');

    expect(getAccessToken()).toBe('test-only-restored-token');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('báo lỗi mạng, giữ khung ứng dụng và cho phép thử lại', async () => {
    fetch
      .mockRejectedValueOnce(new TypeError('test-only-network-error'))
      .mockResolvedValueOnce(anonymousResponse());

    renderBootstrap();

    const alert = await screen.findByRole('alert');

    expect(alert.textContent).toContain('Không thể khôi phục phiên đăng nhập.');
    expect(screen.getByText('Ứng dụng')).not.toBeNull();

    fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));

    expect(screen.getByText('Ứng dụng')).not.toBeNull();

    await waitFor(() => {
      expect(screen.queryByRole('alert')).toBeNull();
      expect(screen.queryByRole('status')).toBeNull();
    });

    expect(fetch).toHaveBeenCalledTimes(2);
  });
});