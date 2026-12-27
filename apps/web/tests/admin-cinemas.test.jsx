import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/lib/query-client';
import { setAccessToken, clearAccessToken } from '@/lib/auth';
import { AdminDialog } from '@/features/admin/cinemas/admin-dialog.jsx';
import {
  buildUpdateCinemaPayload,
  createCinemaEditFormSchema,
} from '@/features/admin/cinemas/cinema-admin-api.js';
import { Component as CinemasPage } from '@/features/admin/cinemas/cinemas-page.jsx';

const CINEMA_1 = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Lumia Quận 1',
  address: '123 Lê Lợi, Phường Bến Thành',
  city: 'TP. Hồ Chí Minh',
  phone: '028 3822 1111',
};

const CINEMA_2 = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Lumia Hoàn Kiếm',
  address: '45 Tràng Tiền, Hoàn Kiếm',
  city: 'Hà Nội',
  phone: null,
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function renderCinemasPage(initialEntry = '/admin/cinemas') {
  const queryClient = createQueryClient();
  const router = createMemoryRouter(
    [
      { path: '/admin/cinemas', Component: CinemasPage },
      { path: '/admin/cinemas/:cinemaId/rooms', Component: () => <div>Trang phòng</div> },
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
});

afterEach(() => {
  clearAccessToken();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Trang quản trị Cụm rạp (/admin/cinemas)', () => {
  it('tải danh sách cụm rạp, không hiển thị bộ lọc giả và hỗ trợ sắp xếp, phân trang theo URL', async () => {
    const requestedUrls = [];
    const fetchMock = vi.fn(async (input) => {
      const url = typeof input === 'string' ? input : input.url;
      requestedUrls.push(url);
      const parsed = new URL(url, 'http://localhost');
      const page = Number(parsed.searchParams.get('page') ?? '1');
      const pageSize = Number(parsed.searchParams.get('pageSize') ?? '20');
      const data = page === 2 ? [CINEMA_2] : [CINEMA_1];
      return jsonResponse({
        data,
        meta: { page, pageSize, total: 21, totalPages: 2 },
      });
    });
    vi.stubGlobal('fetch', fetchMock);

    const { router } = renderCinemasPage('/admin/cinemas');

    expect(await screen.findByRole('heading', { level: 1, name: 'Cụm rạp' })).toBeInTheDocument();
    expect(await screen.findByText('Lumia Quận 1')).toBeInTheDocument();
    expect(screen.getByText('123 Lê Lợi, Phường Bến Thành')).toBeInTheDocument();
    expect(screen.getByText('TP. Hồ Chí Minh')).toBeInTheDocument();
    expect(screen.getByText('028 3822 1111')).toBeInTheDocument();

    // No fake search input or filter controls.
    expect(screen.queryByRole('searchbox')).toBeNull();
    expect(screen.getByRole('link', { name: /Phòng chiếu/i })).toHaveAttribute(
      'href',
      `/admin/cinemas/${CINEMA_1.id}/rooms`,
    );

    expect(requestedUrls[0]).toBe('/api/v1/cinemas?page=1&pageSize=20&sort=name%3Aasc');

    // Sort by city.
    const table = screen.getByRole('table', { name: 'Danh sách cụm rạp' });
    const cityHeader = within(table).getByRole('columnheader', { name: /Thành phố/i });
    fireEvent.click(within(cityHeader).getByRole('button'));

    await waitFor(() => {
      expect(router.state.location.search).toBe('?sort=city%3Aasc');
    });
    await waitFor(() => {
      expect(requestedUrls).toContain('/api/v1/cinemas?page=1&pageSize=20&sort=city%3Aasc');
    });

    // Go to page 2.
    fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }));
    await waitFor(() => {
      expect(router.state.location.search).toContain('page=2');
    });
    expect(await screen.findByText('Lumia Hoàn Kiếm')).toBeInTheDocument();
  });

  it('hiển thị lỗi và cho phép thử lại khi tải danh sách thất bại', async () => {
    let attempts = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        attempts += 1;
        if (attempts === 1) {
          return jsonResponse(
            { error: { code: 'INTERNAL_ERROR', message: 'Không thể kết nối CSDL.' } },
            500,
          );
        }
        return jsonResponse({
          data: [CINEMA_1],
          meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
        });
      }),
    );

    renderCinemasPage();

    expect(await screen.findByText('Không thể kết nối CSDL.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Thử lại/i }));
    expect(await screen.findByText('Lumia Quận 1')).toBeInTheDocument();
  });

  it('tạo cụm rạp thành công, kiểm tra Zod dùng chung và bỏ phone khi để trống', async () => {
    const user = userEvent.setup();
    const cinemas = [CINEMA_1];
    const postBodies = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        if (url.startsWith('/api/v1/cinemas') && method === 'GET') {
          return jsonResponse({
            data: [...cinemas],
            meta: { page: 1, pageSize: 20, total: cinemas.length, totalPages: 1 },
          });
        }
        if (url === '/api/v1/cinemas' && method === 'POST') {
          const parsed = JSON.parse(init.body);
          postBodies.push(parsed);
          const created = {
            id: '33333333-3333-4333-8333-333333333333',
            ...parsed,
            phone: parsed.phone ?? null,
          };
          cinemas.push(created);
          return jsonResponse({ data: created }, 201);
        }
        throw new Error(`Unexpected request: ${method} ${url}`);
      }),
    );

    renderCinemasPage();
    await screen.findByText('Lumia Quận 1');

    await user.click(screen.getByRole('button', { name: /Thêm cụm rạp/i }));
    const dialog = await screen.findByRole('dialog', { name: 'Thêm cụm rạp' });

    // Submit empty form -> shared Zod validation errors.
    await user.click(within(dialog).getByRole('button', { name: 'Tạo cụm rạp' }));
    expect(await within(dialog).findByText('Tên cụm rạp không được để trống.')).toBeInTheDocument();
    expect(within(dialog).getByText('Thành phố không được để trống.')).toBeInTheDocument();
    expect(within(dialog).getByText('Địa chỉ không được để trống.')).toBeInTheDocument();
    expect(postBodies).toHaveLength(0);

    // Fill valid required fields, leave phone empty.
    await user.type(within(dialog).getByLabelText(/Tên cụm rạp/i), '  Lumia Đà Nẵng  ');
    await user.type(within(dialog).getByLabelText(/Thành phố/i), 'Đà Nẵng');
    await user.type(within(dialog).getByLabelText(/Địa chỉ/i), '99 Bạch Đằng');
    await user.click(within(dialog).getByRole('button', { name: 'Tạo cụm rạp' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    expect(postBodies).toEqual([
      {
        name: 'Lumia Đà Nẵng',
        address: '99 Bạch Đằng',
        city: 'Đà Nẵng',
      },
    ]);
    expect(Object.hasOwn(postBodies[0], 'phone')).toBe(false);
    expect(await screen.findByRole('status')).toHaveTextContent('Đã tạo cụm rạp "Lumia Đà Nẵng".');
    expect(await screen.findByText('Lumia Đà Nẵng')).toBeInTheDocument();
  });

  it('giữ nguyên biểu mẫu khi tạo cụm rạp bị lỗi 409 và 422, chặn gửi trùng và cảnh báo chưa lưu', async () => {
    const user = userEvent.setup();
    let postCount = 0;
    let resolveDeferred;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        if (url.startsWith('/api/v1/cinemas') && method === 'GET') {
          return jsonResponse({
            data: [CINEMA_1],
            meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
          });
        }
        if (url === '/api/v1/cinemas' && method === 'POST') {
          postCount += 1;
          if (postCount === 1) {
            return new Promise((resolve) => {
              resolveDeferred = () =>
                resolve(
                  jsonResponse(
                    {
                      error: {
                        code: 'INVALID_STATE',
                        message: 'Tên cụm rạp đã tồn tại.',
                      },
                    },
                    409,
                  ),
                );
            });
          }
          return jsonResponse(
            {
              error: {
                code: 'VALIDATION_ERROR',
                message: 'Dữ liệu cụm rạp không hợp lệ.',
                details: [{ field: 'body.address', message: 'Địa chỉ chưa đầy đủ.' }],
              },
            },
            422,
          );
        }
        throw new Error(`Unexpected request: ${method} ${url}`);
      }),
    );

    renderCinemasPage();
    await screen.findByText('Lumia Quận 1');

    await user.click(screen.getByRole('button', { name: /Thêm cụm rạp/i }));
    const dialog = await screen.findByRole('dialog', { name: 'Thêm cụm rạp' });

    const nameInput = within(dialog).getByLabelText(/Tên cụm rạp/i);
    const cityInput = within(dialog).getByLabelText(/Thành phố/i);
    const addressInput = within(dialog).getByLabelText(/Địa chỉ/i);

    await user.type(nameInput, 'Lumia Quận 1');
    await user.type(cityInput, 'TP. Hồ Chí Minh');
    await user.type(addressInput, '123 Lê Lợi');

    // Rapid double click should only trigger one POST.
    const submitButton = within(dialog).getByRole('button', { name: 'Tạo cụm rạp' });
    fireEvent.click(submitButton);
    fireEvent.click(submitButton);

    await waitFor(() => {
      expect(postCount).toBe(1);
    });
    expect(submitButton).toBeDisabled();

    // Resolve first request with 409 -> form stays open with values retained.
    resolveDeferred();
    expect(await within(dialog).findByText('Tên cụm rạp đã tồn tại.')).toBeInTheDocument();
    expect(nameInput).toHaveValue('Lumia Quận 1');
    expect(cityInput).toHaveValue('TP. Hồ Chí Minh');

    // Retry submit -> 422 with field detail, values still retained.
    await user.click(within(dialog).getByRole('button', { name: 'Tạo cụm rạp' }));
    expect(await within(dialog).findByText('Địa chỉ chưa đầy đủ.')).toBeInTheDocument();
    expect(addressInput).toHaveValue('123 Lê Lợi');

    // Attempt to close dirty dialog -> shows discard confirmation.
    await user.click(within(dialog).getByRole('button', { name: 'Hủy' }));
    expect(
      within(dialog).getByText('Bạn có thay đổi chưa lưu. Bạn có chắc muốn đóng biểu mẫu không?'),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Tiếp tục sửa' }));
    expect(screen.getByRole('dialog')).toBeInTheDocument();
    expect(nameInput).toHaveValue('Lumia Quận 1');

    await user.click(within(dialog).getByRole('button', { name: 'Hủy' }));
    await user.click(within(dialog).getByRole('button', { name: 'Bỏ thay đổi' }));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  it('sửa và xóa cụm rạp (bao gồm xử lý 204 và lỗi 409 khi có dữ liệu liên kết)', async () => {
    const user = userEvent.setup();
    let cinemas = [CINEMA_1, CINEMA_2];
    let patchBody = null;
    let deleteAttempt = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();

        if (url.startsWith('/api/v1/cinemas') && method === 'GET') {
          return jsonResponse({
            data: [...cinemas],
            meta: { page: 1, pageSize: 20, total: cinemas.length, totalPages: 1 },
          });
        }
        if (url === `/api/v1/cinemas/${CINEMA_1.id}` && method === 'PATCH') {
          patchBody = JSON.parse(init.body);
          cinemas = cinemas.map((item) =>
            item.id === CINEMA_1.id ? { ...item, ...patchBody } : item,
          );
          return jsonResponse({ data: cinemas[0] });
        }
        if (url === `/api/v1/cinemas/${CINEMA_2.id}` && method === 'DELETE') {
          deleteAttempt += 1;
          if (deleteAttempt === 1) {
            return jsonResponse(
              {
                error: {
                  code: 'INVALID_STATE',
                  message: 'Không thể xóa cụm rạp đang có dữ liệu liên kết.',
                },
              },
              409,
            );
          }
          cinemas = cinemas.filter((item) => item.id !== CINEMA_2.id);
          return new Response(null, { status: 204 });
        }
        throw new Error(`Unexpected request: ${method} ${url}`);
      }),
    );

    renderCinemasPage();
    await screen.findByText('Lumia Quận 1');

    // Edit cinema 1.
    await user.click(screen.getByRole('button', { name: 'Sửa cụm rạp Lumia Quận 1' }));
    const editDialog = await screen.findByRole('dialog', { name: 'Chỉnh sửa cụm rạp' });
    const nameInput = within(editDialog).getByLabelText(/Tên cụm rạp/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Lumia Sài Gòn Center');
    await user.click(within(editDialog).getByRole('button', { name: 'Lưu thay đổi' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(patchBody).toEqual({ name: 'Lumia Sài Gòn Center' });
    expect(await screen.findByText('Lumia Sài Gòn Center')).toBeInTheDocument();

    // Delete cinema 2 -> first attempt returns 409, dialog stays open with error.
    await user.click(screen.getByRole('button', { name: 'Xóa cụm rạp Lumia Hoàn Kiếm' }));
    const confirmDialog = await screen.findByRole('alertdialog');
    await user.click(within(confirmDialog).getByRole('button', { name: 'Xóa cụm rạp' }));
    expect(
      await within(confirmDialog).findByText('Không thể xóa cụm rạp đang có dữ liệu liên kết.'),
    ).toBeInTheDocument();

    // Retry delete -> 204 succeeds and closes dialog.
    await user.click(within(confirmDialog).getByRole('button', { name: 'Xóa cụm rạp' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Đã xóa cụm rạp "Lumia Hoàn Kiếm".',
    );
    await waitFor(() => {
      expect(screen.queryByText('Lumia Hoàn Kiếm')).toBeNull();
    });
  });

  it('chặn điều hướng SPA khi biểu mẫu cụm rạp chưa lưu, giữ Tab trong hộp thoại và khôi phục focus', async () => {
    const user = userEvent.setup();
    vi.stubGlobal(
      'fetch',
      vi.fn(async () =>
        jsonResponse({
          data: [CINEMA_1],
          meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
        }),
      ),
    );

    const { router } = renderCinemasPage('/admin/cinemas');
    await screen.findByText('Lumia Quận 1');

    const triggerButton = screen.getByRole('button', { name: /Thêm cụm rạp/i });
    await user.click(triggerButton);
    const dialog = await screen.findByRole('dialog', { name: 'Thêm cụm rạp' });
    const nameInput = within(dialog).getByLabelText(/Tên cụm rạp/i);
    expect(document.activeElement).toBe(nameInput);

    // Tab and Shift+Tab must remain contained inside the visible dialog.
    for (let step = 0; step < 8; step += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    const closeButton = within(dialog).getByRole('button', { name: 'Đóng hộp thoại' });
    closeButton.focus();
    await user.tab({ shift: true });
    expect(document.activeElement).toBe(
      within(dialog).getByRole('button', { name: 'Tạo cụm rạp' }),
    );

    // Dirty form blocks SPA navigation, stay keeps draft and resets blocker, discard proceeds.
    await user.type(nameInput, 'Lumia Mới Chưa Lưu');
    await act(async () => {
      await router.navigate(`/admin/cinemas/${CINEMA_1.id}/rooms`);
    });

    expect(router.state.location.pathname).toBe('/admin/cinemas');
    expect(
      within(dialog).getByText('Bạn có thay đổi chưa lưu. Bạn có chắc muốn đóng biểu mẫu không?'),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Tiếp tục sửa' }));
    expect(nameInput).toHaveValue('Lumia Mới Chưa Lưu');
    expect(router.state.location.pathname).toBe('/admin/cinemas');

    await act(async () => {
      await router.navigate(`/admin/cinemas/${CINEMA_1.id}/rooms`);
    });
    expect(router.state.location.pathname).toBe('/admin/cinemas');

    await user.click(within(dialog).getByRole('button', { name: 'Bỏ thay đổi' }));
    await waitFor(() => {
      expect(router.state.location.pathname).toBe(`/admin/cinemas/${CINEMA_1.id}/rooms`);
    });
  });

  it('AdminDialog chạy độc lập không cần Data Router, giữ beforeunload và khôi phục focus khi đóng', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    const { rerender } = render(
      <div>
        <button type="button">Nút mở</button>
        <AdminDialog open={false} title="Hộp thoại thử" onClose={onClose}>
          <input aria-label="Ô nhập" />
        </AdminDialog>
      </div>,
    );

    const openBtn = screen.getByRole('button', { name: 'Nút mở' });
    openBtn.focus();

    rerender(
      <div>
        <button type="button">Nút mở</button>
        <AdminDialog open isDirty title="Hộp thoại thử" onClose={onClose}>
          <input aria-label="Ô nhập" />
        </AdminDialog>
      </div>,
    );

    const dialog = screen.getByRole('dialog', { name: 'Hộp thoại thử' });
    expect(document.activeElement).toBe(within(dialog).getByLabelText('Ô nhập'));

    const beforeUnloadEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(beforeUnloadEvent);
    expect(beforeUnloadEvent.defaultPrevented).toBe(true);

    await user.click(within(dialog).getByRole('button', { name: 'Đóng hộp thoại' }));
    await user.click(within(dialog).getByRole('button', { name: 'Bỏ thay đổi' }));
    expect(onClose).toHaveBeenCalledOnce();

    rerender(
      <div>
        <button type="button">Nút mở</button>
        <AdminDialog open={false} title="Hộp thoại thử" onClose={onClose}>
          <input aria-label="Ô nhập" />
        </AdminDialog>
      </div>,
    );
    expect(document.activeElement).toBe(openBtn);
  });

  it('cho phép sửa chỉ tên trên cụm rạp seed/legacy thiếu address và city, hiển thị nhãn/gợi ý chính xác và chỉ PATCH trường đổi', async () => {
    const user = userEvent.setup();
    const seedCinema = {
      id: '44444444-4444-4444-8444-444444444444',
      name: 'Lumia Seed',
      address: null,
      city: null,
      phone: null,
    };
    let cinemas = [seedCinema];
    const patchBodies = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        if (url.startsWith('/api/v1/cinemas') && method === 'GET') {
          return jsonResponse({
            data: [...cinemas],
            meta: { page: 1, pageSize: 20, total: cinemas.length, totalPages: 1 },
          });
        }
        if (url === `/api/v1/cinemas/${seedCinema.id}` && method === 'PATCH') {
          const parsed = JSON.parse(init.body);
          patchBodies.push(parsed);
          cinemas = cinemas.map((item) =>
            item.id === seedCinema.id ? { ...item, ...parsed } : item,
          );
          return jsonResponse({ data: cinemas[0] });
        }
        throw new Error(`Unexpected request: ${method} ${url}`);
      }),
    );

    renderCinemasPage();
    await screen.findByText('Lumia Seed');

    await user.click(screen.getByRole('button', { name: 'Sửa cụm rạp Lumia Seed' }));
    const dialog = await screen.findByRole('dialog', { name: 'Chỉnh sửa cụm rạp' });

    // Labels accurately reflect required vs previously missing nullable fields.
    expect(within(dialog).getByText('Tên cụm rạp').textContent).toContain('*');
    expect(within(dialog).getByText('Thành phố').textContent).not.toContain('*');
    expect(within(dialog).getByText('Địa chỉ').textContent).not.toContain('*');
    expect(
      within(dialog).getByText('Chưa có thành phố. Có thể để trống nếu chưa cần cập nhật.'),
    ).toBeInTheDocument();
    expect(
      within(dialog).getByText('Chưa có địa chỉ. Có thể để trống nếu chưa cần cập nhật.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByText('Không bắt buộc.')).toBeInTheDocument();

    // Update only name while leaving missing address, city, and phone blank.
    const nameInput = within(dialog).getByLabelText(/Tên cụm rạp/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Lumia Seed Đổi Tên');
    await user.click(within(dialog).getByRole('button', { name: 'Lưu thay đổi' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });

    expect(patchBodies).toEqual([{ name: 'Lumia Seed Đổi Tên' }]);
    expect(await screen.findByText('Lumia Seed Đổi Tên')).toBeInTheDocument();

    // Re-open and fill previously missing address only -> PATCH sends only address.
    await user.click(screen.getByRole('button', { name: 'Sửa cụm rạp Lumia Seed Đổi Tên' }));
    const editAgain = await screen.findByRole('dialog', { name: 'Chỉnh sửa cụm rạp' });
    await user.type(within(editAgain).getByLabelText(/Địa chỉ/i), '88 Đồng Khởi');
    await user.click(within(editAgain).getByRole('button', { name: 'Lưu thay đổi' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(patchBodies).toEqual([{ name: 'Lumia Seed Đổi Tên' }, { address: '88 Đồng Khởi' }]);
  });

  it('chặn xóa trống các trường bắt buộc đã có, giữ hành vi phone tùy chọn và tránh gửi PATCH không có thay đổi', async () => {
    const user = userEvent.setup();
    let cinemas = [CINEMA_1];
    const patchBodies = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        if (url.startsWith('/api/v1/cinemas') && method === 'GET') {
          return jsonResponse({
            data: [...cinemas],
            meta: { page: 1, pageSize: 20, total: cinemas.length, totalPages: 1 },
          });
        }
        if (url === `/api/v1/cinemas/${CINEMA_1.id}` && method === 'PATCH') {
          const parsed = JSON.parse(init.body);
          patchBodies.push(parsed);
          cinemas = cinemas.map((item) =>
            item.id === CINEMA_1.id ? { ...item, ...parsed } : item,
          );
          return jsonResponse({ data: cinemas[0] });
        }
        throw new Error(`Unexpected request: ${method} ${url}`);
      }),
    );

    renderCinemasPage();
    await screen.findByText('Lumia Quận 1');

    await user.click(screen.getByRole('button', { name: 'Sửa cụm rạp Lumia Quận 1' }));
    const dialog = await screen.findByRole('dialog', { name: 'Chỉnh sửa cụm rạp' });

    // Existing required fields keep required indicator, phone shows keep-current hint.
    expect(within(dialog).getByText('Thành phố').textContent).toContain('*');
    expect(within(dialog).getByText('Địa chỉ').textContent).toContain('*');
    expect(
      within(dialog).getByText('Để trống sẽ giữ nguyên số điện thoại hiện tại.'),
    ).toBeInTheDocument();

    // Submitting without changes avoids a no-op PATCH.
    await user.click(within(dialog).getByRole('button', { name: 'Lưu thay đổi' }));
    expect(await within(dialog).findByText('Chưa có thay đổi nào để lưu.')).toBeInTheDocument();
    expect(patchBodies).toHaveLength(0);

    // Clearing optional phone alone also produces no effective change -> no-op PATCH avoided.
    const phoneInput = within(dialog).getByLabelText(/Số điện thoại/i);
    await user.clear(phoneInput);
    await user.click(within(dialog).getByRole('button', { name: 'Lưu thay đổi' }));
    expect(await within(dialog).findByText('Chưa có thay đổi nào để lưu.')).toBeInTheDocument();
    expect(patchBodies).toHaveLength(0);

    // Blanking existing required address and city is rejected.
    const cityInput = within(dialog).getByLabelText(/Thành phố/i);
    const addressInput = within(dialog).getByLabelText(/Địa chỉ/i);
    await user.clear(cityInput);
    await user.clear(addressInput);
    await user.click(within(dialog).getByRole('button', { name: 'Lưu thay đổi' }));
    expect(await within(dialog).findByText('Thành phố không được để trống.')).toBeInTheDocument();
    expect(within(dialog).getByText('Địa chỉ không được để trống.')).toBeInTheDocument();
    expect(patchBodies).toHaveLength(0);

    // Restore required fields, change name while keeping phone blank -> preserves existing phone.
    await user.type(cityInput, CINEMA_1.city);
    await user.type(addressInput, CINEMA_1.address);
    const nameInput = within(dialog).getByLabelText(/Tên cụm rạp/i);
    await user.clear(nameInput);
    await user.type(nameInput, 'Lumia Quận 1 Mới');
    await user.click(within(dialog).getByRole('button', { name: 'Lưu thay đổi' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(patchBodies).toEqual([{ name: 'Lumia Quận 1 Mới' }]);
    expect(Object.hasOwn(patchBodies[0], 'phone')).toBe(false);
  });

  it('kiểm tra trực tiếp schema sửa và buildUpdateCinemaPayload (no-op, bỏ trống trường đã có, chỉ gửi trường đổi)', () => {
    const legacyCinema = {
      name: 'Lumia Cũ',
      address: null,
      city: null,
      phone: null,
    };

    const legacyParsed = createCinemaEditFormSchema(legacyCinema).parse({
      name: '  Lumia Mới  ',
      address: '   ',
      city: '',
      phone: '',
    });
    expect(buildUpdateCinemaPayload(legacyParsed, legacyCinema)).toEqual({ name: 'Lumia Mới' });

    const unchangedParsed = createCinemaEditFormSchema(CINEMA_1).parse({
      name: `  ${CINEMA_1.name}  `,
      address: CINEMA_1.address,
      city: CINEMA_1.city,
      phone: '',
    });
    expect(buildUpdateCinemaPayload(unchangedParsed, CINEMA_1)).toBeNull();

    expect(() =>
      buildUpdateCinemaPayload(
        { name: CINEMA_1.name, address: '   ', city: CINEMA_1.city, phone: '' },
        CINEMA_1,
      ),
    ).toThrow('Địa chỉ không được để trống.');
  });
});
