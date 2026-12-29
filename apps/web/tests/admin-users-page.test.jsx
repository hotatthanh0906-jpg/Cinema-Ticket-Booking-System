import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { createMemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import App from '@/app/App';
import { routes } from '@/app/router';
import { createQueryClient } from '@/lib/query-client';
import { clearAccessToken, setAccessToken } from '@/lib/auth';

const id = (number) => `11111111-1111-4111-8111-${String(number).padStart(12, '0')}`;
const cinemaId = id(200);
const actor = {
  id: id(100),
  email: 'admin@example.test',
  fullName: 'Admin',
  role: 'admin',
  cinemaId: null,
  phone: null,
};
let users, calls, override;
const resources = [];
const success = (data, status = 200) => Response.json({ data }, { status });
const fail = (status, code, details = []) =>
  Response.json(
    { error: { code, message: 'Yêu cầu bị từ chối', details, requestId: 'admin-test' } },
    { status },
  );
beforeEach(() => {
  setAccessToken('test-only-access');
  calls = [];
  override = null;
  users = Array.from({ length: 23 }, (_, index) => ({
    id: id(index + 1),
    email: `user${index + 1}@example.test`,
    fullName: `Người dùng ${index + 1}`,
    role: index === 0 ? 'staff' : 'customer',
    cinemaId: index === 0 ? cinemaId : null,
    status: 'active',
    createdAt: '2026-12-25T00:00:00.000Z',
  }));
  vi.spyOn(window, 'confirm').mockReturnValue(true);
  vi.stubGlobal(
    'fetch',
    vi.fn(async (url, options = {}) => {
      const parsed = new URL(url, 'https://test');
      const pathname = parsed.pathname;
      calls.push({ url, options });
      if (override) {
        const result = await override(url, options);
        if (result) return result;
      }
      if (pathname === '/api/v1/users/me') return success(actor);
      if (pathname === '/api/v1/cinemas')
        return Response.json({ data: [{ id: cinemaId, name: 'Rạp A' }], meta: { totalPages: 1 } });
      if (pathname === '/api/v1/users' && options.method === 'POST') {
        const input = JSON.parse(options.body);
        const created = {
          ...input,
          id: id(99),
          status: 'active',
          createdAt: new Date().toISOString(),
        };
        delete created.password;
        users.unshift(created);
        return success(created, 201);
      }
      if (pathname.startsWith('/api/v1/users/') && options.method === 'PATCH') {
        const index = users.findIndex((user) => user.id === pathname.split('/').at(-1));
        users[index] = { ...users[index], ...JSON.parse(options.body) };
        return success(users[index]);
      }
      if (pathname === '/api/v1/users') {
        const query = parsed.searchParams;
        const page = Number(query.get('page') || 1);
        const pageSize = Number(query.get('pageSize') || 20);
        const filtered = users.filter(
          (user) =>
            (!query.get('role') || user.role === query.get('role')) &&
            (!query.get('status') || user.status === query.get('status')) &&
            (!query.get('q') ||
              user.email.includes(query.get('q')) ||
              user.fullName.includes(query.get('q'))),
        );
        return Response.json({
          data: filtered.slice((page - 1) * pageSize, page * pageSize),
          meta: {
            page,
            pageSize,
            total: filtered.length,
            totalPages: Math.ceil(filtered.length / pageSize),
          },
        });
      }
      return fail(404, 'NOT_FOUND');
    }),
  );
});
afterEach(() => {
  for (const { router, client } of resources.splice(0)) {
    router.dispose();
    client.clear();
  }
  clearAccessToken();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
function open(path = '/admin/users') {
  const router = createMemoryRouter(routes, { initialEntries: [path] });
  const client = createQueryClient();
  resources.push({ router, client });
  render(<App router={router} queryClient={client} />);
  return router;
}
const fill = (label, value) =>
  fireEvent.change(
    (screen.queryByRole('dialog') ? within(screen.getByRole('dialog')) : screen).getByLabelText(
      label,
      { exact: true },
    ),
    { target: { value } },
  );
const mutations = () => calls.filter(({ options }) => ['POST', 'PATCH'].includes(options.method));
async function createForm() {
  await screen.findByRole('table');
  fireEvent.click(screen.getByRole('button', { name: 'Tạo nhân sự', exact: true }));
  await screen.findByRole('option', { name: 'Rạp A' });
  return screen.getByRole('dialog');
}
async function fillCreate() {
  fill('Họ tên', 'Nhân viên mới');
  fill('Email', 'new@example.test');
  fill('Mật khẩu', 'TestPass123');
  fill('Cụm rạp', cinemaId);
}

it('tải danh sách và phân trang cập nhật URL', async () => {
  const router = open();
  await screen.findByRole('table');
  expect(screen.getAllByRole('row')).toHaveLength(21);
  fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }));
  await waitFor(() => expect(screen.getAllByRole('row')).toHaveLength(4));
  expect(router.state.location.search).toContain('page=2');
});
it('lọc role, status, q và sort đồng bộ URL rồi reset page', async () => {
  const router = open('/admin/users?page=2');
  await screen.findByRole('table');
  fill('Vai trò', 'staff');
  await waitFor(() => expect(router.state.location.search).toContain('role=staff'));
  expect(router.state.location.search).not.toContain('page=2');
  fill('Sắp xếp', 'email:asc');
  await waitFor(() => expect(calls.some(({ url }) => url.includes('sort=email%3Aasc'))).toBe(true));
  fill('Tìm theo email hoặc họ tên', 'không có');
  fireEvent.click(screen.getByRole('button', { name: 'Tìm kiếm' }));
  await screen.findByText('Không có người dùng phù hợp.');
});
it('URL sai được chuẩn hóa trước khi gọi API', async () => {
  open('/admin/users?page=-1&role=guest&pageSize=999');
  await screen.findByRole('table');
  const query = calls.find(({ url }) => url.startsWith('/api/v1/users?')).url;
  expect(query).toContain('page=1');
  expect(query).toContain('pageSize=20');
  expect(query).not.toContain('guest');
});
it('loading rồi lỗi có thể thử lại', async () => {
  let finish;
  override = async (url) =>
    url.startsWith('/api/v1/users?')
      ? new Promise((resolve) => {
          finish = resolve;
        })
      : null;
  open();
  await screen.findByText('Đang tải người dùng…');
  await act(async () => {
    finish(fail(500, 'INTERNAL_ERROR'));
  });
  await screen.findByText('Yêu cầu bị từ chối');
  override = null;
  fireEvent.click(screen.getByRole('button', { name: 'Thử lại' }));
  await screen.findByRole('table');
});
it('create kiểm tra đầu vào và không gửi request trống', async () => {
  open();
  const dialog = await createForm();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Tạo nhân sự' }));
  await waitFor(() => expect(within(dialog).getAllByRole('alert').length).toBeGreaterThan(0));
  expect(mutations()).toHaveLength(0);
});
it('tạo manager, gửi đúng payload, chống click lặp và cập nhật danh sách', async () => {
  open();
  const dialog = await createForm();
  await fillCreate();
  fill('Vai trò', 'manager');
  const submit = within(dialog).getByRole('button', { name: 'Tạo nhân sự' });
  fireEvent.click(submit);
  fireEvent.click(submit);
  await screen.findByText('Đã tạo nhân sự.');
  expect(mutations()).toHaveLength(1);
  expect(JSON.parse(mutations()[0].options.body)).toEqual({
    email: 'new@example.test',
    fullName: 'Nhân viên mới',
    password: 'TestPass123',
    role: 'manager',
    cinemaId,
  });
  await screen.findByText('new@example.test');
});
it('lỗi 422 cinemaId được gán vào trường', async () => {
  override = async (_url, options) =>
    options.method === 'POST'
      ? fail(422, 'VALIDATION_ERROR', [{ field: 'cinemaId', message: 'Rạp không tồn tại' }])
      : null;
  open();
  const dialog = await createForm();
  await fillCreate();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Tạo nhân sự' }));
  const error = await screen.findByText('Rạp không tồn tại');
  expect(error.id).toBe('cinemaId-error');
});
it('email trùng hiển thị lỗi ngay ở email', async () => {
  override = async (_url, options) => (options.method === 'POST' ? fail(409, 'EMAIL_TAKEN') : null);
  open();
  const dialog = await createForm();
  await fillCreate();
  fireEvent.click(within(dialog).getByRole('button', { name: 'Tạo nhân sự' }));
  await waitFor(() => expect(document.getElementById('email-error')).toBeTruthy());
});
it('đổi staff sang customer tự xóa cinemaId và khóa có xác nhận', async () => {
  open();
  await screen.findByRole('table');
  fireEvent.click(screen.getByRole('button', { name: 'Chỉnh sửa user1@example.test' }));
  await screen.findByRole('dialog');
  fill('Vai trò', 'customer');
  expect(screen.queryByLabelText('Cụm rạp', { exact: true })).toBeNull();
  fill('Trạng thái', 'locked');
  fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
  await screen.findByText('Đã cập nhật người dùng.');
  expect(window.confirm).toHaveBeenCalledOnce();
  expect(JSON.parse(mutations()[0].options.body)).toEqual({
    role: 'customer',
    cinemaId: null,
    status: 'locked',
  });
});
it('hủy xác nhận không gửi PATCH', async () => {
  window.confirm.mockReturnValue(false);
  open();
  await screen.findByRole('table');
  fireEvent.click(screen.getByRole('button', { name: 'Chỉnh sửa user2@example.test' }));
  await screen.findByRole('dialog');
  fill('Trạng thái', 'locked');
  fireEvent.click(screen.getByRole('button', { name: 'Lưu thay đổi' }));
  await waitFor(() => expect(window.confirm).toHaveBeenCalledOnce());
  expect(mutations()).toHaveLength(0);
});
it('lỗi tải cụm rạp không tự dùng rạp giả', async () => {
  override = async (url) => (url.startsWith('/api/v1/cinemas') ? fail(404, 'NOT_FOUND') : null);
  open();
  await screen.findByRole('table');
  fireEvent.click(screen.getByRole('button', { name: 'Tạo nhân sự', exact: true }));
  await screen.findByText(/Không thể tải cụm rạp/);
  expect(screen.queryByRole('option', { name: 'Rạp mẫu A' })).toBeNull();
});
