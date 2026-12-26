import { StrictMode } from 'react';
import { act, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import App from '@/app/App.jsx';
import AuthBootstrap from '@/app/auth-bootstrap';
import { routes } from '@/app/router';
import { createQueryClient } from '@/lib/query-client';
import { clearAccessToken, setAccessToken, getAccessToken, getAuthVersion } from '@/lib/auth';

const USER = {
  id: '11111111-1111-4111-8111-111111111111',
  email: 'an@example.test',
  fullName: 'Nguyễn Văn An',
  phone: '+84912345678',
  role: 'customer',
  cinemaId: null,
};
let profile, calls, handler;
const resources = [];
const ok = (data) => Response.json({ data });
const error = (status, code, message = 'Yêu cầu không thành công', details = []) =>
  Response.json({ error: { code, message, details, requestId: 'test-account' } }, { status });

function fill(name, value) {
  fireEvent.change(screen.getByLabelText(name, { exact: true }), { target: { value } });
}
function submit(label) {
  fireEvent.click(screen.getByRole('button', { name: label, exact: true }));
}
function open(path, { authenticated = false, bootstrap = false } = {}) {
  if (authenticated) setAccessToken('test-only-access');
  const client = createQueryClient();
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  resources.push({ client, router });
  const app = <App router={router} queryClient={client} />;
  render(<StrictMode>{bootstrap ? <AuthBootstrap>{app}</AuthBootstrap> : app}</StrictMode>);
  return { router, client };
}

beforeEach(() => {
  clearAccessToken();
  profile = { ...USER };
  calls = [];
  handler = null;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, options) => {
      calls.push({ url, options });
      if (handler) {
        const response = await handler(url, options);
        if (response) return response;
      }
      if (url === '/api/v1/users/me') return ok(profile);
      if (url === '/api/v1/auth/refresh') return error(401, 'UNAUTHENTICATED');
      if (url === '/api/v1/auth/login')
        return ok({
          accessToken: 'test-only-login',
          expiresIn: 900,
          user: { ...profile, phone: undefined },
        });
      if (url === '/api/v1/auth/register')
        return Response.json(
          { data: { ...profile, phone: undefined, status: 'pending_verification' } },
          { status: 201 },
        );
      return new Response(null, { status: 204 });
    }),
  );
});
afterEach(() => {
  for (const { client, router } of resources.splice(0)) {
    router.dispose();
    client.clear();
  }
  clearAccessToken();
  vi.unstubAllGlobals();
});

describe('Biểu mẫu xác thực', () => {
  it('đăng ký kiểm tra đầu vào và gửi được phone rỗng', async () => {
    open('/register');
    await screen.findByRole('heading', { name: 'Đăng ký' });
    submit('Đăng ký');
    await screen.findAllByRole('alert');
    expect(calls).toHaveLength(0);
    fill('Họ và tên', 'Nguyễn Văn An');
    fill('Email', USER.email);
    fill('Mật khẩu', 'TestPass123');
    submit('Đăng ký');
    await screen.findByText(/Đăng ký thành công/);
    const input = JSON.parse(calls.find(({ url }) => url.endsWith('/register')).options.body);
    expect(input.phone).toBe('');
    expect(getAccessToken()).toBeNull();
  });

  it.each([
    [409, 'EMAIL_TAKEN', 'Email đã được sử dụng'],
    [403, 'ACCOUNT_LOCKED', 'Tài khoản đang bị khóa'],
    [403, 'EMAIL_NOT_VERIFIED', 'Vui lòng xác thực email'],
    [429, 'RATE_LIMITED', 'Quá nhiều yêu cầu. Vui lòng thử lại sau.'],
  ])('hiển thị lỗi %s %s từ server', async (status, code, message) => {
    handler = (url) => (url.endsWith('/login') ? error(status, code, message) : null);
    open('/login');
    await screen.findByRole('heading', { name: 'Đăng nhập' });
    fill('Email', USER.email);
    fill('Mật khẩu', 'x');
    submit('Đăng nhập');
    expect((await screen.findByRole('alert')).textContent).toBe(message);
    expect(getAccessToken()).toBeNull();
  });

  it('gán lỗi 422 vào đúng trường', async () => {
    handler = (url) =>
      url.endsWith('/register')
        ? error(422, 'VALIDATION_ERROR', 'Dữ liệu không hợp lệ', [
            { field: 'fullName', message: 'Tên cần được kiểm tra lại' },
          ])
        : null;
    open('/register');
    await screen.findByRole('heading', { name: 'Đăng ký' });
    fill('Họ và tên', 'An');
    fill('Email', USER.email);
    fill('Mật khẩu', 'TestPass123');
    submit('Đăng ký');
    await screen.findByText('Tên cần được kiểm tra lại');
    expect(screen.getByLabelText('Họ và tên')).toHaveAttribute('aria-invalid', 'true');
  });

  it('đăng nhập thành công chỉ đổi authVersion một lần và quay về đường dẫn nội bộ', async () => {
    const { router } = open('/me/bookings');
    await screen.findByRole('heading', { name: 'Đăng nhập' });
    const before = getAuthVersion();
    fill('Email', USER.email);
    fill('Mật khẩu', 'x');
    submit('Đăng nhập');
    await waitFor(() => expect(router.state.location.pathname).toBe('/me/bookings'));
    expect(getAuthVersion()).toBe(before + 1);
    expect(getAccessToken()).toBe('test-only-login');
  });

  it('StrictMode không tự gửi xác thực; nhấn xác nhận chỉ gửi một lần', async () => {
    open('/verify-email?token=test-only-verification');
    await screen.findByRole('heading', { name: 'Xác thực email' });
    expect(calls).toHaveLength(0);
    submit('Xác thực email');
    await screen.findByText('Email đã được xác thực. Bạn có thể đăng nhập.');
    expect(calls.filter(({ url }) => url.endsWith('/verify-email'))).toHaveLength(1);
  });

  it('token xác thực hết hạn hiển thị lỗi và vẫn có form gửi lại email', async () => {
    handler = (url) =>
      url.endsWith('/verify-email') ? error(401, 'TOKEN_EXPIRED', 'Mã xác thực đã hết hạn') : null;
    open('/verify-email?token=test-only-expired');
    await screen.findByRole('heading', { name: 'Xác thực email' });
    submit('Xác thực email');
    await screen.findByText('Mã xác thực đã hết hạn');
    expect(screen.getByRole('button', { name: 'Gửi lại email' })).toBeEnabled();
  });

  it('quên mật khẩu trả thông báo chung không tiết lộ tài khoản', async () => {
    open('/forgot-password');
    await screen.findByRole('heading', { name: 'Quên mật khẩu' });
    fill('Email', 'absent@example.test');
    submit('Gửi hướng dẫn');
    await screen.findByText(/Nếu email phù hợp với tài khoản/);
  });

  it('đặt lại mật khẩu chặn confirm không khớp, không gửi confirmPassword, chuyển đến login sau thành công', async () => {
    const { router } = open('/reset-password?token=test-only-reset', { authenticated: true });
    await screen.findByRole('heading', { name: 'Đặt lại mật khẩu' });
    fill('Mật khẩu mới', 'NewPass123');
    fill('Nhập lại mật khẩu mới', 'Mismatch123');
    submit('Lưu mật khẩu mới');
    await screen.findByText('Mật khẩu nhập lại không khớp');
    fill('Nhập lại mật khẩu mới', 'NewPass123');
    submit('Lưu mật khẩu mới');
    await screen.findByRole('heading', { name: 'Đăng nhập' });
    expect(router.state.location.pathname).toBe('/login');
    expect(getAccessToken()).toBeNull();
    expect(
      JSON.parse(calls.find(({ url }) => url.endsWith('/reset-password')).options.body),
    ).toEqual({ token: 'test-only-reset', newPassword: 'NewPass123' });
  });
});

describe('Hồ sơ và phiên đăng nhập', () => {
  it('cập nhật profile cập nhật tên trên header, gửi phone rỗng thay vì null', async () => {
    handler = (url, options) => {
      if (url.endsWith('/users/me') && options.method === 'PATCH') {
        const input = JSON.parse(options.body);
        profile = { ...profile, fullName: input.fullName, phone: null };
        return ok(profile);
      }
      return null;
    };
    open('/me', { authenticated: true });
    await screen.findByRole('heading', { name: 'Hồ sơ cá nhân' });
    fill('Họ và tên', 'Tên mới');
    fill('Số điện thoại', '');
    submit('Lưu thông tin');
    await screen.findByRole('link', { name: 'Tên mới' });
    await screen.findByText('Đã cập nhật hồ sơ.');
    expect(
      JSON.parse(calls.find(({ options }) => options.method === 'PATCH').options.body).phone,
    ).toBe('');
  });

  it('đổi mật khẩu nhận currentPassword ngắn, clear phiên đúng một lần', async () => {
    open('/me', { authenticated: true });
    await screen.findByRole('heading', { name: 'Hồ sơ cá nhân' });
    const before = getAuthVersion();
    fill('Mật khẩu hiện tại', 'x');
    fill('Mật khẩu mới', 'NewPass123');
    fill('Nhập lại mật khẩu mới', 'NewPass123');
    submit('Đổi mật khẩu');
    await screen.findByRole('heading', { name: 'Đăng nhập' });
    expect(getAccessToken()).toBeNull();
    expect(getAuthVersion()).toBe(before + 1);
  });

  it('đăng xuất xóa cache cá nhân và clear token đúng một lần', async () => {
    const { client } = open('/me', { authenticated: true });
    await screen.findByRole('heading', { name: 'Hồ sơ cá nhân' });
    const before = getAuthVersion();
    client.setQueryData(['private-booking'], { secret: 'test-only-private' });
    submit('Đăng xuất');
    await screen.findByRole('heading', { name: 'Đăng nhập' });
    expect(client.getQueryData(['private-booking'])).toBeUndefined();
    expect(getAuthVersion()).toBe(before + 1);
  });

  it.each(['staff', 'manager', 'admin'])('chặn %s ở trang /me', async (role) => {
    profile = { ...profile, role, cinemaId: role === 'admin' ? null : USER.id };
    open('/me', { authenticated: true });
    await screen.findByRole('heading', { name: 'Không có quyền truy cập' });
    expect(screen.queryByRole('button', { name: 'Lưu thông tin' })).toBeNull();
  });

  it('lỗi mạng bootstrap không bị coi là guest và không redirect /login', async () => {
    handler = (url) => {
      if (url.endsWith('/refresh')) throw new TypeError('test-only-network');
      return null;
    };
    const { router } = open('/me', { bootstrap: true });
    await screen.findByText(/Cần khôi phục phiên/);
    expect(router.state.location.pathname).toBe('/me');
    expect(screen.queryByRole('heading', { name: 'Đăng nhập' })).toBeNull();
    handler = null;
    submit('Thử lại');
    await screen.findByRole('heading', { name: 'Đăng nhập' });
  });

  it('có thể đăng nhập sau lỗi bootstrap mà không phải tải lại trang', async () => {
    handler = (url) => {
      if (url.endsWith('/refresh')) throw new TypeError('test-only-network');
      return null;
    };
    open('/login', { bootstrap: true });
    await screen.findByRole('heading', { name: 'Đăng nhập' });
    fill('Email', USER.email);
    fill('Mật khẩu', 'x');
    submit('Đăng nhập');
    await screen.findByRole('heading', { name: 'Hồ sơ cá nhân' });
    expect(screen.queryByText(/Không thể khôi phục phiên đăng nhập/)).toBeNull();
  });
});

describe('Lịch sử vé', () => {
  it('hiển thị dữ liệu và phân trang qua URL', async () => {
    handler = (url) =>
      url.startsWith('/api/v1/me/bookings?')
        ? Response.json({
            data: [
              {
                id: USER.id,
                code: 'ABCD2345',
                status: 'confirmed',
                totalAmount: 190000,
                createdAt: '2026-12-24T12:00:00Z',
              },
            ],
            meta: { page: 1, pageSize: 20, total: 21, totalPages: 2 },
          })
        : null;
    const { router } = open('/me/bookings', { authenticated: true });
    await screen.findByText('Mã đặt chỗ: ABCD2345');
    expect(screen.getByText('Đã xác nhận')).toBeInTheDocument();
    submit('Trang sau');
    await waitFor(() => expect(router.state.location.search).toBe('?page=2'));
    await waitFor(() => expect(calls.some(({ url }) => url.includes('page=2'))).toBe(true));
  });

  it('danh sách rỗng có thông báo và không phân trang vượt giới hạn', async () => {
    handler = (url) =>
      url.startsWith('/api/v1/me/bookings?')
        ? Response.json({ data: [], meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 } })
        : null;
    open('/me/bookings', { authenticated: true });
    await screen.findByText('Bạn chưa có đặt vé ở trang này.');
    expect(screen.getByRole('button', { name: 'Trang sau' })).toBeDisabled();
  });

  it('API lỗi hiển thị retry, tuyệt đối không tự thay bằng mock', async () => {
    handler = (url) =>
      url.startsWith('/api/v1/me/bookings?') ? error(500, 'INTERNAL_ERROR') : null;
    open('/me/bookings', { authenticated: true });
    await screen.findByText('Không thể tải lịch sử đặt vé. Vui lòng thử lại.');
    expect(screen.queryByText('Đang xem dữ liệu minh họa.')).toBeNull();
    const before = calls.filter(({ url }) => url.startsWith('/api/v1/me/bookings?')).length;
    submit('Thử lại');
    await waitFor(() =>
      expect(calls.filter(({ url }) => url.startsWith('/api/v1/me/bookings?'))).toHaveLength(
        before + 1,
      ),
    );
  });

  it('mock chỉ dùng khi bật rõ ràng bằng mock=1', async () => {
    open('/me/bookings?mock=1', { authenticated: true });
    await screen.findByText('Đang xem dữ liệu minh họa.');
    await screen.findByRole('navigation', { name: 'Phân trang lịch sử đặt vé' });
    expect(calls.some(({ url }) => url.startsWith('/api/v1/me/bookings'))).toBe(false);
  });
});

it('bấm đăng nhập liên tiếp không gửi hai mutation', async () => {
  let finish;
  handler = (url) =>
    url.endsWith('/login')
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : null;
  open('/login');
  await screen.findByRole('heading', { name: 'Đăng nhập' });
  fill('Email', USER.email);
  fill('Mật khẩu', 'x');
  const form = screen.getByRole('button', { name: 'Đăng nhập' }).closest('form');
  fireEvent.submit(form);
  fireEvent.submit(form);
  await waitFor(() => expect(calls.filter(({ url }) => url.endsWith('/login'))).toHaveLength(1));
  await act(async () => finish(ok({ accessToken: 'test-only-login', expiresIn: 900, user: USER })));
  await screen.findByRole('heading', { name: 'Hồ sơ cá nhân' });
});

it('response hồ sơ cũ không ghi đè tài khoản mới khi đổi phiên', async () => {
  let finish;
  let delay = true;
  const old = new Promise((resolve) => {
    finish = resolve;
  });
  handler = (url) => (url.endsWith('/users/me') && delay ? old : null);
  open('/me', { authenticated: true });
  await waitFor(() => expect(calls.some(({ url }) => url.endsWith('/users/me'))).toBe(true));
  delay = false;
  profile = { ...USER, id: '22222222-2222-4222-8222-222222222222', fullName: 'Tài khoản mới' };
  await act(async () => setAccessToken('test-only-second-account'));
  await screen.findByRole('link', { name: 'Tài khoản mới' });
  await act(async () => finish(ok(USER)));
  expect(screen.queryByRole('link', { name: USER.fullName })).toBeNull();
  expect(screen.getByRole('link', { name: 'Tài khoản mới' })).toBeInTheDocument();
});

it('reload lấy hồ sơ mới từ GET /users/me sau khi refresh thành công', async () => {
  handler = (url) => (url.endsWith('/refresh') ? ok({ accessToken: 'test-only-restored' }) : null);
  profile = { ...USER, fullName: 'Tên cập nhật trên server' };
  open('/me', { bootstrap: true });
  await screen.findByRole('link', { name: 'Tên cập nhật trên server' });
  await screen.findByRole('heading', { name: 'Hồ sơ cá nhân' });
  expect(getAccessToken()).toBe('test-only-restored');
});

it('refresh âm thầm cập nhật hồ sơ mà không tăng authVersion hay xóa cache khác', async () => {
  const { client } = open('/me', { authenticated: true });
  await screen.findByRole('heading', { name: 'Hồ sơ cá nhân' });
  client.setQueryData(['existing-booking'], { id: 'test-only-booking' });
  const before = getAuthVersion();
  profile = { ...USER, fullName: 'Tên sau refresh' };
  await act(async () => setAccessToken('test-only-silent-refresh', { newSession: false }));
  await screen.findByRole('link', { name: 'Tên sau refresh' });
  expect(getAuthVersion()).toBe(before);
  expect(client.getQueryData(['existing-booking'])).toEqual({ id: 'test-only-booking' });
});

it('phản hồi retry bootstrap cũ không ghi đè đăng nhập vừa thành công', async () => {
  let refreshCount = 0;
  let finish;
  handler = (url) => {
    if (!url.endsWith('/refresh')) return null;
    refreshCount += 1;
    if (refreshCount === 1) throw new TypeError('test-only-network');
    return new Promise((resolve) => {
      finish = resolve;
    });
  };
  open('/login', { bootstrap: true });
  await screen.findByRole('heading', { name: 'Đăng nhập' });
  submit('Thử lại');
  await waitFor(() => expect(refreshCount).toBe(2));
  fill('Email', USER.email);
  fill('Mật khẩu', 'x');
  submit('Đăng nhập');
  await screen.findByRole('heading', { name: 'Hồ sơ cá nhân' });
  await act(async () => finish(error(500, 'INTERNAL_ERROR')));
  expect(screen.queryByText(/Không thể khôi phục phiên đăng nhập/)).toBeNull();
  expect(screen.getByRole('heading', { name: 'Hồ sơ cá nhân' })).toBeInTheDocument();
});
