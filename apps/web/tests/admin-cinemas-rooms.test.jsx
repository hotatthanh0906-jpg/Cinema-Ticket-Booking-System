import { useState } from 'react';
import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/lib/query-client';
import { setAccessToken, clearAccessToken } from '@/lib/auth';
import { ApiError } from '@/lib/api-error';

const seatEditorSpy = vi.hoisted(() => ({
  lastProps: null,
  lastRejectedError: null,
}));

vi.mock('@/features/admin/cinemas/seat-editor.jsx', () => ({
  SeatEditor: function MockSeatEditor({ room, onSave, onClose }) {
    const [saveError, setSaveError] = useState(null);
    seatEditorSpy.lastProps = { room, onSave, onClose };

    async function triggerSave() {
      setSaveError(null);
      seatEditorSpy.lastRejectedError = null;
      try {
        await onSave([
          { row: 'A', number: 1, type: 'standard', colSpan: 1 },
          { row: 'B', number: 1, type: 'couple', colSpan: 2 },
        ]);
      } catch (error) {
        seatEditorSpy.lastRejectedError = error;
        setSaveError(error?.message ?? 'Lỗi lưu sơ đồ ghế');
      }
    }

    return (
      <div data-testid="mock-seat-editor">
        <h1>Sơ đồ ghế — {room.name}</h1>
        <p data-testid="seat-count">Số ghế hiện có: {room.seats.length}</p>
        {saveError ? <p role="alert">{saveError}</p> : null}
        <button type="button" onClick={triggerSave}>
          Lưu sơ đồ ghế
        </button>
        <button type="button" onClick={onClose}>
          Quay lại phòng chiếu
        </button>
      </div>
    );
  },
}));

import { Component as CinemaRoomsPage } from '@/features/admin/cinemas/cinema-rooms-page.jsx';
import App from '@/app/App.jsx';
import { routes } from '@/app/router.jsx';

const CINEMA = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Lumia Quận 1',
  address: '123 Lê Lợi, Phường Bến Thành',
  city: 'TP. Hồ Chí Minh',
  phone: '028 3822 1111',
};

const ROOM_1 = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  cinemaId: CINEMA.id,
  name: 'Phòng 1 - IMAX',
  status: 'active',
};

const ROOM_2 = {
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  cinemaId: CINEMA.id,
  name: 'Phòng 2 - 2D',
  status: 'inactive',
};

const ROOM_1_DETAIL = {
  ...ROOM_1,
  seats: [
    { id: 's1', row: 'A', number: 1, type: 'standard', colSpan: 1 },
    { id: 's2', row: 'A', number: 2, type: 'vip', colSpan: 1 },
  ],
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderRoomsPage(initialEntry = `/admin/cinemas/${CINEMA.id}/rooms`) {
  const queryClient = createQueryClient();
  const router = createMemoryRouter(
    [
      { path: '/admin/cinemas', Component: () => <h1>Trang cụm rạp</h1> },
      { path: '/admin/cinemas/:cinemaId/rooms', Component: CinemaRoomsPage },
    ],
    { initialEntries: [initialEntry] },
  );

  const view = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  return { ...view, router, queryClient };
}

beforeEach(() => {
  setAccessToken('test-only-admin-token');
  seatEditorSpy.lastProps = null;
  seatEditorSpy.lastRejectedError = null;
});

afterEach(() => {
  clearAccessToken();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Trang quản trị Phòng chiếu & Sơ đồ ghế (/admin/cinemas/:cinemaId/rooms)', () => {
  it('hiển thị breadcrumb, thông tin rạp thật, danh sách phòng và sắp xếp theo name/status', async () => {
    const requestedUrls = [];
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input) => {
        const url = typeof input === 'string' ? input : input.url;
        requestedUrls.push(url);
        if (url === `/api/v1/cinemas/${CINEMA.id}`) {
          return jsonResponse({ data: CINEMA });
        }
        if (url.startsWith(`/api/v1/cinemas/${CINEMA.id}/rooms`)) {
          return jsonResponse({
            data: [ROOM_1, ROOM_2],
            meta: { page: 1, pageSize: 20, total: 2, totalPages: 1 },
          });
        }
        throw new Error(`Unexpected GET ${url}`);
      }),
    );

    const { router } = renderRoomsPage();

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Phòng và sơ đồ ghế' }),
    ).toBeInTheDocument();

    const breadcrumb = screen.getByRole('navigation', { name: 'Đường dẫn' });
    expect(within(breadcrumb).getByRole('link', { name: 'Cụm rạp' })).toHaveAttribute(
      'href',
      '/admin/cinemas',
    );
    expect(await within(breadcrumb).findByText('Lumia Quận 1')).toBeInTheDocument();

    expect(screen.getByText('123 Lê Lợi, Phường Bến Thành')).toBeInTheDocument();
    expect(screen.getByText('028 3822 1111')).toBeInTheDocument();

    expect(await screen.findByText('Phòng 1 - IMAX')).toBeInTheDocument();
    expect(screen.getByText('Đang hoạt động')).toBeInTheDocument();
    expect(screen.getByText('Ngừng hoạt động')).toBeInTheDocument();

    // No fake search or filter controls.
    expect(screen.queryByRole('searchbox')).toBeNull();

    const table = screen.getByRole('table', { name: 'Danh sách phòng chiếu' });
    const statusHeader = within(table).getByRole('columnheader', { name: /Trạng thái/i });
    fireEvent.click(within(statusHeader).getByRole('button'));

    await waitFor(() => {
      expect(router.state.location.search).toBe('?sort=status%3Aasc');
    });
    await waitFor(() => {
      expect(requestedUrls).toContain(
        `/api/v1/cinemas/${CINEMA.id}/rooms?page=1&pageSize=20&sort=status%3Aasc`,
      );
    });
  });

  it('thực hiện CRUD phòng chiếu đầy đủ kèm kiểm tra Zod, giữ form khi 409/422 và xác nhận xóa 204/409', async () => {
    const user = userEvent.setup();
    let rooms = [ROOM_1, ROOM_2];
    const postPayloads = [];
    let patchPayload = null;
    let createCalls = 0;
    let deleteCalls = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();

        if (url === `/api/v1/cinemas/${CINEMA.id}` && method === 'GET') {
          return jsonResponse({ data: CINEMA });
        }
        if (url.startsWith(`/api/v1/cinemas/${CINEMA.id}/rooms`) && method === 'GET') {
          return jsonResponse({
            data: [...rooms],
            meta: { page: 1, pageSize: 20, total: rooms.length, totalPages: 1 },
          });
        }
        if (url === `/api/v1/cinemas/${CINEMA.id}/rooms` && method === 'POST') {
          createCalls += 1;
          const body = JSON.parse(init.body);
          postPayloads.push(body);
          if (createCalls === 1) {
            return jsonResponse(
              {
                error: {
                  code: 'INVALID_STATE',
                  message: 'Tên phòng đã tồn tại trong cụm rạp.',
                },
              },
              409,
            );
          }
          const created = {
            id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
            cinemaId: CINEMA.id,
            name: body.name,
            status: 'active',
          };
          rooms = [...rooms, created];
          return jsonResponse({ data: created }, 201);
        }
        if (url === `/api/v1/rooms/${ROOM_1.id}` && method === 'PATCH') {
          patchPayload = JSON.parse(init.body);
          rooms = rooms.map((item) =>
            item.id === ROOM_1.id ? { ...item, ...patchPayload } : item,
          );
          return jsonResponse({ data: rooms[0] });
        }
        if (url === `/api/v1/rooms/${ROOM_2.id}` && method === 'DELETE') {
          deleteCalls += 1;
          if (deleteCalls === 1) {
            return jsonResponse(
              {
                error: {
                  code: 'INVALID_STATE',
                  message: 'Không thể xóa phòng đã có suất chiếu hoặc dữ liệu liên kết.',
                },
              },
              409,
            );
          }
          rooms = rooms.filter((item) => item.id !== ROOM_2.id);
          return new Response(null, { status: 204 });
        }
        throw new Error(`Unexpected request: ${method} ${url}`);
      }),
    );

    renderRoomsPage();
    await screen.findByText('Phòng 1 - IMAX');

    // Create room: validation, then 409 retain form, then success omitting status.
    await user.click(screen.getByRole('button', { name: /Thêm phòng chiếu/i }));
    const createDialog = await screen.findByRole('dialog', { name: 'Thêm phòng chiếu' });
    await user.click(within(createDialog).getByRole('button', { name: 'Tạo phòng' }));
    expect(
      await within(createDialog).findByText('Tên phòng không được để trống.'),
    ).toBeInTheDocument();

    const nameInput = within(createDialog).getByLabelText(/Tên phòng/i);
    await user.type(nameInput, 'Phòng 1 - IMAX');
    await user.click(within(createDialog).getByRole('button', { name: 'Tạo phòng' }));
    expect(
      await within(createDialog).findByText('Tên phòng đã tồn tại trong cụm rạp.'),
    ).toBeInTheDocument();
    expect(nameInput).toHaveValue('Phòng 1 - IMAX');

    await user.clear(nameInput);
    await user.type(nameInput, 'Phòng 3 - Dolby');
    await user.click(within(createDialog).getByRole('button', { name: 'Tạo phòng' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(postPayloads[1]).toEqual({ name: 'Phòng 3 - Dolby' });
    expect(Object.hasOwn(postPayloads[1], 'status')).toBe(false);
    expect(await screen.findByText('Phòng 3 - Dolby')).toBeInTheDocument();

    // Edit room 1 name and status.
    await user.click(screen.getByRole('button', { name: 'Sửa phòng Phòng 1 - IMAX' }));
    const editDialog = await screen.findByRole('dialog', { name: 'Chỉnh sửa phòng chiếu' });
    const editName = within(editDialog).getByLabelText(/Tên phòng/i);
    const editStatus = within(editDialog).getByLabelText(/Trạng thái/i);

    await user.clear(editName);
    await user.type(editName, 'Phòng 1 - Laser');
    await user.selectOptions(editStatus, 'inactive');
    await user.click(within(editDialog).getByRole('button', { name: 'Lưu thay đổi' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(patchPayload).toEqual({ name: 'Phòng 1 - Laser', status: 'inactive' });
    expect(await screen.findByText('Phòng 1 - Laser')).toBeInTheDocument();

    // Delete room 2 -> 409 error in dialog, then 204 success.
    await user.click(screen.getByRole('button', { name: 'Xóa phòng Phòng 2 - 2D' }));
    const confirmDialog = await screen.findByRole('alertdialog');
    await user.click(within(confirmDialog).getByRole('button', { name: 'Xóa phòng' }));
    expect(
      await within(confirmDialog).findByText(
        'Không thể xóa phòng đã có suất chiếu hoặc dữ liệu liên kết.',
      ),
    ).toBeInTheDocument();

    await user.click(within(confirmDialog).getByRole('button', { name: 'Xóa phòng' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expect(await screen.findByRole('status')).toHaveTextContent('Đã xóa phòng "Phòng 2 - 2D".');
  });

  it('mở SeatEditor thay thế tại chỗ sau khi tải GET /rooms/:id và tuân thủ hợp đồng onSave/onClose', async () => {
    const user = userEvent.setup();
    let getRoomAttempts = 0;
    let putSeatsAttempts = 0;
    let putBody = null;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();

        if (url === `/api/v1/cinemas/${CINEMA.id}` && method === 'GET') {
          return jsonResponse({ data: CINEMA });
        }
        if (url.startsWith(`/api/v1/cinemas/${CINEMA.id}/rooms`) && method === 'GET') {
          return jsonResponse({
            data: [ROOM_1],
            meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
          });
        }
        if (url === `/api/v1/rooms/${ROOM_1.id}` && method === 'GET') {
          getRoomAttempts += 1;
          if (getRoomAttempts === 1) {
            return jsonResponse(
              { error: { code: 'INTERNAL_ERROR', message: 'Không thể tải sơ đồ phòng.' } },
              500,
            );
          }
          return jsonResponse({ data: ROOM_1_DETAIL });
        }
        if (url === `/api/v1/rooms/${ROOM_1.id}/seats` && method === 'PUT') {
          putSeatsAttempts += 1;
          putBody = JSON.parse(init.body);
          if (putSeatsAttempts === 1) {
            return jsonResponse(
              {
                error: {
                  code: 'INVALID_STATE',
                  message: 'Phòng có suất đang mở bán hoặc đã bán vé.',
                },
              },
              409,
            );
          }
          return jsonResponse({
            data: {
              ...ROOM_1,
              seats: putBody.seats.map((seat, idx) => ({ id: `new-${idx}`, ...seat })),
            },
          });
        }
        throw new Error(`Unexpected request: ${method} ${url}`);
      }),
    );

    renderRoomsPage();
    await screen.findByText('Phòng 1 - IMAX');

    // Open seat editor -> first GET fails, shows in-page error and retry recovers.
    await user.click(screen.getByRole('button', { name: 'Sơ đồ ghế Phòng 1 - IMAX' }));
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(await screen.findByText('Không thể tải sơ đồ phòng.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Thử lại/i }));
    const editor = await screen.findByTestId('mock-seat-editor');

    // In-page replacement: rooms table is unmounted, not rendered in a modal.
    expect(screen.queryByRole('table', { name: 'Danh sách phòng chiếu' })).toBeNull();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(within(editor).getByText('Sơ đồ ghế — Phòng 1 - IMAX')).toBeInTheDocument();
    expect(within(editor).getByTestId('seat-count')).toHaveTextContent('Số ghế hiện có: 2');
    expect(seatEditorSpy.lastProps.room).toEqual(ROOM_1_DETAIL);

    // Save failure (409) -> onSave rejects with original ApiError, editor remains open.
    await user.click(within(editor).getByRole('button', { name: 'Lưu sơ đồ ghế' }));
    expect(
      await within(editor).findByText('Phòng có suất đang mở bán hoặc đã bán vé.'),
    ).toBeInTheDocument();
    expect(seatEditorSpy.lastRejectedError).toBeInstanceOf(ApiError);
    expect(seatEditorSpy.lastRejectedError.status).toBe(409);
    expect(seatEditorSpy.lastRejectedError.code).toBe('INVALID_STATE');
    expect(screen.getByTestId('mock-seat-editor')).toBeInTheDocument();

    // Save success (200) -> resolves, parent closes editor and shows success banner.
    await user.click(within(editor).getByRole('button', { name: 'Lưu sơ đồ ghế' }));
    await waitFor(() => {
      expect(screen.queryByTestId('mock-seat-editor')).toBeNull();
    });
    expect(putBody).toEqual({
      seats: [
        { row: 'A', number: 1, type: 'standard', colSpan: 1 },
        { row: 'B', number: 1, type: 'couple', colSpan: 2 },
      ],
    });
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Đã lưu sơ đồ ghế cho phòng "Phòng 1 - IMAX".',
    );
    expect(await screen.findByRole('table', { name: 'Danh sách phòng chiếu' })).toBeInTheDocument();

    // Reopen and close via onClose -> returns to rooms table.
    await user.click(screen.getByRole('button', { name: 'Sơ đồ ghế Phòng 1 - IMAX' }));
    const reopenedEditor = await screen.findByTestId('mock-seat-editor');
    await user.click(within(reopenedEditor).getByRole('button', { name: 'Quay lại phòng chiếu' }));
    expect(await screen.findByRole('table', { name: 'Danh sách phòng chiếu' })).toBeInTheDocument();
  });

  it('chặn gửi trùng, giữ form khi 422 và cảnh báo chưa lưu khi đóng biểu mẫu phòng', async () => {
    const user = userEvent.setup();
    let patchCalls = 0;
    let releasePatch;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();

        if (url === `/api/v1/cinemas/${CINEMA.id}` && method === 'GET') {
          return jsonResponse({ data: CINEMA });
        }
        if (url.startsWith(`/api/v1/cinemas/${CINEMA.id}/rooms`) && method === 'GET') {
          return jsonResponse({
            data: [ROOM_1],
            meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
          });
        }
        if (url === `/api/v1/rooms/${ROOM_1.id}` && method === 'PATCH') {
          patchCalls += 1;
          return new Promise((resolve) => {
            releasePatch = () =>
              resolve(
                jsonResponse(
                  {
                    error: {
                      code: 'VALIDATION_ERROR',
                      message: 'Dữ liệu phòng không hợp lệ.',
                      details: [{ field: 'body.name', message: 'Tên phòng vượt quá giới hạn.' }],
                    },
                  },
                  422,
                ),
              );
          });
        }
        throw new Error(`Unexpected request: ${method} ${url}`);
      }),
    );

    renderRoomsPage();
    await screen.findByText('Phòng 1 - IMAX');

    await user.click(screen.getByRole('button', { name: 'Sửa phòng Phòng 1 - IMAX' }));
    const dialog = await screen.findByRole('dialog', { name: 'Chỉnh sửa phòng chiếu' });
    const nameInput = within(dialog).getByLabelText(/Tên phòng/i);

    await user.clear(nameInput);
    await user.type(nameInput, 'Phòng VIP Đặc Biệt');

    const saveBtn = within(dialog).getByRole('button', { name: 'Lưu thay đổi' });
    fireEvent.click(saveBtn);
    fireEvent.click(saveBtn);

    await waitFor(() => {
      expect(patchCalls).toBe(1);
    });
    expect(saveBtn).toBeDisabled();

    releasePatch();
    expect(await within(dialog).findByText('Tên phòng vượt quá giới hạn.')).toBeInTheDocument();
    expect(nameInput).toHaveValue('Phòng VIP Đặc Biệt');

    fireEvent.keyDown(window, { key: 'Escape' });
    expect(
      within(dialog).getByText('Bạn có thay đổi chưa lưu. Bạn có chắc muốn đóng biểu mẫu không?'),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Bỏ thay đổi' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('router lazy tải đúng trang cụm rạp/phòng cho admin và giữ nguyên guard #55 cho vai trò khác', async () => {
    let activeRole = 'admin';
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input) => {
        const url = typeof input === 'string' ? input : input.url;
        if (url === '/api/v1/users/me') {
          return jsonResponse({
            data: {
              id: '99999999-9999-4999-8999-999999999999',
              email: 'user@example.test',
              fullName: 'Người dùng thử',
              phone: null,
              role: activeRole,
              cinemaId: activeRole === 'manager' ? CINEMA.id : null,
            },
          });
        }
        if (url.startsWith('/api/v1/cinemas?') || url === '/api/v1/cinemas') {
          return jsonResponse({
            data: [CINEMA],
            meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
          });
        }
        if (url === `/api/v1/cinemas/${CINEMA.id}`) {
          return jsonResponse({ data: CINEMA });
        }
        if (url.startsWith(`/api/v1/cinemas/${CINEMA.id}/rooms`)) {
          return jsonResponse({
            data: [ROOM_1],
            meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
          });
        }
        throw new Error(`Unexpected GET ${url}`);
      }),
    );

    const adminRouter = createMemoryRouter(routes, {
      initialEntries: [`/admin/cinemas/${CINEMA.id}/rooms`],
    });
    const adminView = render(<App router={adminRouter} />);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Phòng và sơ đồ ghế' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Phòng 1 - IMAX')).toBeInTheDocument();
    adminView.unmount();
    adminRouter.dispose();

    // Manager must still be blocked by #55 RequireRole guard.
    activeRole = 'manager';
    setAccessToken('test-only-manager-token');
    const managerRouter = createMemoryRouter(routes, {
      initialEntries: ['/admin/cinemas'],
    });
    const managerView = render(<App router={managerRouter} />);
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Không có quyền truy cập' }),
    ).toBeInTheDocument();
    managerView.unmount();
    managerRouter.dispose();
  });

  it('chặn nút Back trình duyệt khi biểu mẫu thêm phòng chưa lưu hoặc đang gửi và giữ Tab trong modal', async () => {
    const user = userEvent.setup();
    let releaseCreate;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        if (url === `/api/v1/cinemas/${CINEMA.id}` && method === 'GET') {
          return jsonResponse({ data: CINEMA });
        }
        if (url.startsWith(`/api/v1/cinemas/${CINEMA.id}/rooms`) && method === 'GET') {
          return jsonResponse({
            data: [ROOM_1],
            meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
          });
        }
        if (url === `/api/v1/cinemas/${CINEMA.id}/rooms` && method === 'POST') {
          return new Promise((resolve) => {
            releaseCreate = () =>
              resolve(
                jsonResponse(
                  {
                    error: {
                      code: 'INVALID_STATE',
                      message: 'Tên phòng đã tồn tại trong cụm rạp.',
                    },
                  },
                  409,
                ),
              );
          });
        }
        throw new Error(`Unexpected request: ${method} ${url}`);
      }),
    );

    // Simulate navigating from /admin/cinemas -> /admin/cinemas/:cinemaId/rooms so Back returns to /admin/cinemas.
    const queryClient = createQueryClient();
    const router = createMemoryRouter(
      [
        { path: '/admin/cinemas', Component: () => <h1>Trang cụm rạp</h1> },
        { path: '/admin/cinemas/:cinemaId/rooms', Component: CinemaRoomsPage },
      ],
      {
        initialEntries: ['/admin/cinemas', `/admin/cinemas/${CINEMA.id}/rooms`],
        initialIndex: 1,
      },
    );

    render(
      <QueryClientProvider client={queryClient}>
        <RouterProvider router={router} />
      </QueryClientProvider>,
    );

    await screen.findByText('Phòng 1 - IMAX');

    const addRoomButton = screen.getByRole('button', { name: /Thêm phòng chiếu/i });
    await user.click(addRoomButton);
    const dialog = await screen.findByRole('dialog', { name: 'Thêm phòng chiếu' });
    const nameInput = within(dialog).getByLabelText(/Tên phòng/i);
    const backgroundLink = screen.getByRole('link', { name: 'Cụm rạp' });

    // Tab 3+ times must wrap inside modal and never focus links behind modal.
    expect(document.activeElement).toBe(nameInput);
    await user.tab();
    await user.tab();
    await user.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
    expect(document.activeElement).not.toBe(backgroundLink);
    expect(document.activeElement).toBe(
      within(dialog).getByRole('button', { name: 'Đóng hộp thoại' }),
    );

    // Shift+Tab from first focusable wraps to last button inside modal.
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(within(dialog).getByRole('button', { name: 'Tạo phòng' }));

    // Type draft, press browser Back -> blocked with discard prompt.
    await user.type(nameInput, 'Phòng Nháp Mới');
    await act(async () => {
      await router.navigate(-1);
    });
    expect(router.state.location.pathname).toBe(`/admin/cinemas/${CINEMA.id}/rooms`);
    expect(
      within(dialog).getByText('Bạn có thay đổi chưa lưu. Bạn có chắc muốn đóng biểu mẫu không?'),
    ).toBeInTheDocument();

    // Stay keeps draft and resets blocker.
    await user.click(within(dialog).getByRole('button', { name: 'Tiếp tục sửa' }));
    expect(nameInput).toHaveValue('Phòng Nháp Mới');
    expect(
      within(dialog).queryByText('Bạn có thay đổi chưa lưu. Bạn có chắc muốn đóng biểu mẫu không?'),
    ).toBeNull();

    // While submitting (isBusy), browser Back cannot leave the page.
    await user.click(within(dialog).getByRole('button', { name: 'Tạo phòng' }));
    await waitFor(() => {
      expect(typeof releaseCreate).toBe('function');
    });
    await act(async () => {
      await router.navigate(-1);
    });
    expect(router.state.location.pathname).toBe(`/admin/cinemas/${CINEMA.id}/rooms`);
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    // Finish submission with 409 -> form stays dirty; Back now blocks and Discard proceeds.
    releaseCreate();
    expect(
      await within(dialog).findByText('Tên phòng đã tồn tại trong cụm rạp.'),
    ).toBeInTheDocument();

    await act(async () => {
      await router.navigate(-1);
    });
    expect(router.state.location.pathname).toBe(`/admin/cinemas/${CINEMA.id}/rooms`);
    await user.click(within(dialog).getByRole('button', { name: 'Bỏ thay đổi' }));

    await waitFor(() => {
      expect(router.state.location.pathname).toBe('/admin/cinemas');
    });
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Trang cụm rạp' }),
    ).toBeInTheDocument();

    router.dispose();
  });
});
