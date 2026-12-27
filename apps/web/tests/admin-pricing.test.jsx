import { QueryClientProvider } from '@tanstack/react-query';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/lib/query-client';
import { clearAccessToken, setAccessToken } from '@/lib/auth';
import { Component as PricingPage } from '@/features/admin/pricing/pricing-page.jsx';

const CINEMA_1 = {
  id: '11111111-1111-4111-8111-111111111111',
  name: 'Lumia Quận 1',
  city: 'TP. Hồ Chí Minh',
};

const CINEMA_2 = {
  id: '22222222-2222-4222-8222-222222222222',
  name: 'Lumia Hoàn Kiếm',
  city: 'Hà Nội',
};

const RULE_DEFAULT = {
  id: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa',
  cinemaId: null,
  format: '2D',
  seatType: 'standard',
  dayType: 'weekday',
  price: 95000,
};

const RULE_CINEMA = {
  id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb',
  cinemaId: CINEMA_2.id,
  format: 'IMAX',
  seatType: 'vip',
  dayType: 'weekend',
  price: 185000,
};

const COMBO_1 = {
  id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  name: 'Combo 1 người',
  description: '1 bắp vừa và 1 nước ngọt',
  price: 79000,
  imageUrl: '/catalog/combo-1.webp',
  isActive: true,
};

const COMBO_2 = {
  id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  name: 'Combo Đôi',
  description: null,
  price: 129000,
  imageUrl: null,
  isActive: true,
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function emptyResponse(status = 204) {
  return new Response(null, { status });
}

function renderPricingPage(initialEntry = '/admin/pricing') {
  const queryClient = createQueryClient();
  const router = createMemoryRouter([{ path: '/admin/pricing', Component: PricingPage }], {
    initialEntries: [initialEntry],
  });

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

describe('Trang quản trị Giá vé và combo (/admin/pricing)', () => {
  it('hiển thị đúng tiêu đề H1, tải đủ mọi trang cụm rạp, hỗ trợ sắp xếp, phân trang URL và chuyển tab kèm Back', async () => {
    const requestedUrls = [];

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input) => {
        const url = typeof input === 'string' ? input : input.url;
        requestedUrls.push(url);
        const parsed = new URL(url, 'http://localhost');
        const page = Number(parsed.searchParams.get('page') ?? '1');
        const pageSize = Number(parsed.searchParams.get('pageSize') ?? '20');

        if (parsed.pathname === '/api/v1/cinemas') {
          const data = page === 2 ? [CINEMA_2] : [CINEMA_1];
          return jsonResponse({
            data,
            meta: { page, pageSize, total: 2, totalPages: 2 },
          });
        }

        if (parsed.pathname === '/api/v1/price-rules') {
          const data = page === 2 ? [RULE_CINEMA] : [RULE_DEFAULT];
          return jsonResponse({
            data,
            meta: { page, pageSize, total: 21, totalPages: 2 },
          });
        }

        if (parsed.pathname === '/api/v1/combos') {
          return jsonResponse({
            data: [COMBO_1],
            meta: { page, pageSize, total: 1, totalPages: 1 },
          });
        }

        throw new Error(`Unexpected GET ${url}`);
      }),
    );

    const { router } = renderPricingPage('/admin/pricing');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Giá vé và combo' }),
    ).toBeInTheDocument();
    expect(await screen.findByText('Mặc định')).toBeInTheDocument();
    expect(screen.getByText('Ghế thường')).toBeInTheDocument();
    expect(screen.getByText('Ngày thường')).toBeInTheDocument();
    expect(screen.queryByRole('searchbox')).toBeNull();

    // Multi-page cinema lookup ran for both pages.
    await waitFor(() => {
      expect(requestedUrls).toContain('/api/v1/cinemas?page=1&pageSize=100&sort=name%3Aasc');
      expect(requestedUrls).toContain('/api/v1/cinemas?page=2&pageSize=100&sort=name%3Aasc');
    });

    // Sort by price, then go to page 2.
    const rulesTable = screen.getByRole('table', { name: 'Danh sách quy tắc giá vé' });
    const priceHeader = within(rulesTable).getByRole('columnheader', { name: /Giá vé/i });
    fireEvent.click(within(priceHeader).getByRole('button'));

    await waitFor(() => {
      expect(router.state.location.search).toBe('?sort=price%3Aasc');
    });
    await waitFor(() => {
      expect(requestedUrls).toContain('/api/v1/price-rules?page=1&pageSize=20&sort=price%3Aasc');
    });
    await waitFor(() => {
      expect(screen.getByRole('button', { name: 'Trang sau' })).toBeEnabled();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Trang sau' }));
    await waitFor(() => {
      expect(router.state.location.search).toContain('page=2');
    });
    expect(await screen.findByText('Lumia Hoàn Kiếm')).toBeInTheDocument();

    // Switch to Combo tab -> resets irrelevant sort/page params.
    fireEvent.click(screen.getByRole('tab', { name: /Combo/i }));
    await waitFor(() => {
      expect(router.state.location.search).toBe('?tab=combos');
    });
    expect(await screen.findByText('Combo 1 người')).toBeInTheDocument();
    expect(requestedUrls).toContain('/api/v1/combos?page=1&pageSize=20&sort=name%3Aasc');

    // Sort combos by price, verify URL keeps tab=combos.
    const combosTable = screen.getByRole('table', { name: 'Danh sách combo bắp nước' });
    const comboPriceHeader = within(combosTable).getByRole('columnheader', { name: /Giá bán/i });
    fireEvent.click(within(comboPriceHeader).getByRole('button'));
    await waitFor(() => {
      expect(router.state.location.search).toBe('?tab=combos&sort=price%3Aasc');
    });
    await waitFor(() => {
      expect(requestedUrls).toContain('/api/v1/combos?page=1&pageSize=20&sort=price%3Aasc');
    });

    // Browser Back returns to ?tab=combos, then Back again restores price rules tab with sort & page.
    await act(async () => {
      await router.navigate(-1);
    });
    await waitFor(() => {
      expect(router.state.location.search).toBe('?tab=combos');
    });
    await act(async () => {
      await router.navigate(-1);
    });
    await waitFor(() => {
      expect(router.state.location.search).toBe('?sort=price%3Aasc&page=2');
    });
    expect(screen.getByRole('tab', { name: /Bảng giá/i })).toHaveAttribute('aria-selected', 'true');
  });

  it('thực hiện CRUD quy tắc giá, giữ form khi 409/422, chặn gửi trùng, cảnh báo chưa lưu và invalidate cache', async () => {
    const user = userEvent.setup();
    let rules = [RULE_DEFAULT, RULE_CINEMA];
    const postBodies = [];
    const patchBodies = [];
    let postAttempt = 0;
    let resolveDeferredPost;
    let deleteAttempt = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        const parsed = new URL(url, 'http://localhost');

        if (parsed.pathname === '/api/v1/cinemas' && method === 'GET') {
          return jsonResponse({
            data: [CINEMA_1, CINEMA_2],
            meta: { page: 1, pageSize: 100, total: 2, totalPages: 1 },
          });
        }

        if (parsed.pathname === '/api/v1/price-rules' && method === 'GET') {
          return jsonResponse({
            data: [...rules],
            meta: { page: 1, pageSize: 20, total: rules.length, totalPages: 1 },
          });
        }

        if (parsed.pathname === '/api/v1/price-rules' && method === 'POST') {
          postAttempt += 1;
          const body = JSON.parse(init.body);
          postBodies.push(body);

          if (postAttempt === 1) {
            return new Promise((resolve) => {
              resolveDeferredPost = () =>
                resolve(
                  jsonResponse(
                    {
                      error: {
                        code: 'INVALID_STATE',
                        message: 'Giá cho tổ hợp này đã tồn tại.',
                      },
                    },
                    409,
                  ),
                );
            });
          }

          if (postAttempt === 2) {
            return jsonResponse(
              {
                error: {
                  code: 'VALIDATION_ERROR',
                  message: 'Dữ liệu không hợp lệ.',
                  details: [{ field: 'cinemaId', message: 'Cụm rạp không tồn tại.' }],
                },
              },
              422,
            );
          }

          const created = {
            id: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee',
            ...body,
          };
          rules = [...rules, created];
          return jsonResponse({ data: created }, 201);
        }

        if (parsed.pathname === `/api/v1/price-rules/${RULE_CINEMA.id}` && method === 'PATCH') {
          const body = JSON.parse(init.body);
          patchBodies.push(body);
          rules = rules.map((item) => (item.id === RULE_CINEMA.id ? { ...item, ...body } : item));
          return jsonResponse({ data: rules.find((item) => item.id === RULE_CINEMA.id) });
        }

        if (parsed.pathname === `/api/v1/price-rules/${RULE_DEFAULT.id}` && method === 'DELETE') {
          deleteAttempt += 1;
          if (deleteAttempt === 1) {
            return jsonResponse(
              {
                error: {
                  code: 'INVALID_STATE',
                  message: 'Không thể xóa hoặc chuyển giá vì có suất đang mở bán sẽ thiếu giá ghế.',
                },
              },
              409,
            );
          }
          rules = rules.filter((item) => item.id !== RULE_DEFAULT.id);
          return emptyResponse(204);
        }

        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    const { queryClient } = renderPricingPage();
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    await screen.findByText('Lumia Hoàn Kiếm');

    // Open Create dialog.
    await user.click(screen.getByRole('button', { name: /Thêm quy tắc giá/i }));
    const dialog = await screen.findByRole('dialog', { name: 'Thêm quy tắc giá' });

    // Submit empty -> validation error on price.
    await user.click(within(dialog).getByRole('button', { name: 'Tạo quy tắc giá' }));
    expect(await within(dialog).findByText('Giá vé không được để trống.')).toBeInTheDocument();

    // Fill valid values and test double submit + 409 retention.
    await user.selectOptions(within(dialog).getByLabelText(/Phạm vi cụm rạp/i), CINEMA_1.id);
    await user.selectOptions(within(dialog).getByLabelText(/Định dạng/i), '3D');
    await user.selectOptions(within(dialog).getByLabelText(/Loại ghế/i), 'couple');
    await user.selectOptions(within(dialog).getByLabelText(/Loại ngày/i), 'weekend');
    await user.type(within(dialog).getByLabelText(/Giá vé \(VND\)/i), '220000');

    const submitBtn = within(dialog).getByRole('button', { name: 'Tạo quy tắc giá' });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);

    await waitFor(() => {
      expect(postBodies).toHaveLength(1);
    });

    await act(async () => {
      resolveDeferredPost();
    });

    // 409 error retains form inputs and keeps dialog open.
    expect(await within(dialog).findByText('Giá cho tổ hợp này đã tồn tại.')).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Giá vé \(VND\)/i)).toHaveValue('220000');

    // Dirty warning when attempting to close with unsaved changes.
    await user.click(within(dialog).getByRole('button', { name: 'Đóng hộp thoại' }));
    expect(
      await within(dialog).findByText(
        'Bạn có thay đổi chưa lưu. Bạn có chắc muốn đóng biểu mẫu không?',
      ),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Tiếp tục sửa' }));

    // 422 error maps field detail and retains form.
    await user.click(within(dialog).getByRole('button', { name: 'Tạo quy tắc giá' }));
    expect(await within(dialog).findByText('Cụm rạp không tồn tại.')).toBeInTheDocument();

    // Retry -> succeeds (201), invalidates ['admin','catalog'] & ['catalog'].
    await user.click(within(dialog).getByRole('button', { name: 'Tạo quy tắc giá' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(postBodies[2]).toEqual({
      cinemaId: CINEMA_1.id,
      format: '3D',
      seatType: 'couple',
      dayType: 'weekend',
      price: 220000,
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['admin', 'catalog'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['catalog'] });
    expect(await screen.findByText('Lumia Quận 1')).toBeInTheDocument();

    // Edit RULE_CINEMA: switch cinemaId back to default (null) and update price.
    await user.click(
      screen.getByRole('button', {
        name: /Sửa quy tắc giá Lumia Hoàn Kiếm/i,
      }),
    );
    const editDialog = await screen.findByRole('dialog', { name: 'Chỉnh sửa quy tắc giá' });

    // Submit unchanged -> manual message, no PATCH.
    await user.click(within(editDialog).getByRole('button', { name: 'Lưu thay đổi' }));
    expect(await within(editDialog).findByText('Chưa có thay đổi nào để lưu.')).toBeInTheDocument();
    expect(patchBodies).toHaveLength(0);

    await user.selectOptions(within(editDialog).getByLabelText(/Phạm vi cụm rạp/i), '');
    const priceInput = within(editDialog).getByLabelText(/Giá vé \(VND\)/i);
    await user.clear(priceInput);
    await user.type(priceInput, '190000');
    await user.click(within(editDialog).getByRole('button', { name: 'Lưu thay đổi' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(patchBodies).toEqual([{ cinemaId: null, price: 190000 }]);

    // Delete RULE_DEFAULT: first 409 coverage error, then 204 success.
    await user.click(
      screen.getByRole('button', {
        name: /Xóa quy tắc giá Mặc định · 2D/i,
      }),
    );
    const confirmDialog = await screen.findByRole('alertdialog', { name: 'Xóa quy tắc giá vé?' });
    await user.click(within(confirmDialog).getByRole('button', { name: 'Xóa quy tắc giá' }));
    expect(
      await within(confirmDialog).findByText(
        'Không thể xóa hoặc chuyển giá vì có suất đang mở bán sẽ thiếu giá ghế.',
      ),
    ).toBeInTheDocument();

    await user.click(within(confirmDialog).getByRole('button', { name: 'Xóa quy tắc giá' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expect(await screen.findByRole('status')).toHaveTextContent('Đã xóa quy tắc giá');
  });

  it('quản lý combo đầy đủ: tạo/sửa xóa nullable, fallback ảnh, cảnh báo Ngừng bán (hủy & xác nhận) và Xóa 409/204', async () => {
    const user = userEvent.setup();
    let combos = [COMBO_1, COMBO_2];
    const postBodies = [];
    const patchCalls = [];
    let deleteAttempt = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        const parsed = new URL(url, 'http://localhost');

        if (parsed.pathname === '/api/v1/combos' && method === 'GET') {
          return jsonResponse({
            data: combos.filter((item) => item.isActive),
            meta: {
              page: 1,
              pageSize: 20,
              total: combos.filter((item) => item.isActive).length,
              totalPages: 1,
            },
          });
        }

        if (parsed.pathname === '/api/v1/combos' && method === 'POST') {
          const body = JSON.parse(init.body);
          postBodies.push(body);
          const created = {
            id: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
            description: null,
            imageUrl: null,
            ...body,
            isActive: true,
          };
          combos = [...combos, created];
          return jsonResponse({ data: created }, 201);
        }

        if (parsed.pathname.startsWith('/api/v1/combos/') && method === 'PATCH') {
          const id = parsed.pathname.split('/').pop();
          const body = JSON.parse(init.body);
          patchCalls.push({ id, body });
          combos = combos.map((item) => (item.id === id ? { ...item, ...body } : item));
          return jsonResponse({ data: combos.find((item) => item.id === id) });
        }

        if (parsed.pathname === `/api/v1/combos/${COMBO_2.id}` && method === 'DELETE') {
          deleteAttempt += 1;
          if (deleteAttempt === 1) {
            return jsonResponse(
              {
                error: {
                  code: 'INVALID_STATE',
                  message: 'Combo đã được đặt, hãy tắt kích hoạt thay vì xóa.',
                },
              },
              409,
            );
          }
          combos = combos.filter((item) => item.id !== COMBO_2.id);
          return emptyResponse(204);
        }

        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    const { queryClient } = renderPricingPage('/admin/pricing?tab=combos');
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    expect(await screen.findByText('Combo 1 người')).toBeInTheDocument();
    expect(screen.getByText('Combo Đôi')).toBeInTheDocument();
    expect(screen.getByText('Chưa có mô tả')).toBeInTheDocument();

    // Image renders and falls back cleanly on load error.
    const comboImg = screen.getByRole('img', { name: 'Hình ảnh Combo 1 người' });
    expect(comboImg).toHaveAttribute('src', '/catalog/combo-1.webp');
    fireEvent.error(comboImg);
    expect(screen.queryByRole('img', { name: 'Hình ảnh Combo 1 người' })).toBeNull();

    // Create combo: no isActive checkbox, active only.
    await user.click(screen.getByRole('button', { name: /Thêm combo/i }));
    const createDialog = await screen.findByRole('dialog', { name: 'Thêm combo' });
    expect(within(createDialog).queryByRole('checkbox')).toBeNull();

    await user.type(within(createDialog).getByLabelText(/Tên combo/i), 'Combo Bắp Phô Mai');
    await user.type(within(createDialog).getByLabelText(/Giá combo \(VND\)/i), '89000');
    await user.type(within(createDialog).getByLabelText(/Mô tả/i), '1 bắp phô mai lớn');
    await user.type(
      within(createDialog).getByLabelText(/Đường dẫn hình ảnh/i),
      'https://cdn.example.com/popcorn.jpg',
    );
    await user.click(within(createDialog).getByRole('button', { name: 'Tạo combo' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(postBodies).toEqual([
      {
        name: 'Combo Bắp Phô Mai',
        price: 89000,
        description: '1 bắp phô mai lớn',
        imageUrl: 'https://cdn.example.com/popcorn.jpg',
        isActive: true,
      },
    ]);
    expect(await screen.findByText('Combo Bắp Phô Mai')).toBeInTheDocument();

    // Edit COMBO_1: clearing description and imageUrl sends explicit null, never isActive.
    await user.click(screen.getByRole('button', { name: 'Sửa combo Combo 1 người' }));
    const editDialog = await screen.findByRole('dialog', { name: 'Chỉnh sửa combo' });
    expect(within(editDialog).queryByRole('checkbox')).toBeNull();

    await user.clear(within(editDialog).getByLabelText(/Mô tả/i));
    await user.clear(within(editDialog).getByLabelText(/Đường dẫn hình ảnh/i));
    await user.click(within(editDialog).getByRole('button', { name: 'Lưu thay đổi' }));

    await waitFor(() => {
      expect(screen.queryByRole('dialog')).toBeNull();
    });
    expect(patchCalls[0]).toEqual({
      id: COMBO_1.id,
      body: { description: null, imageUrl: null },
    });

    // Separate Ngừng bán action: warning dialog -> Cancel does NOT PATCH.
    await user.click(screen.getByRole('button', { name: 'Ngừng bán combo Combo 1 người' }));
    const deactivateDialog = await screen.findByRole('alertdialog', {
      name: 'Ngừng bán combo "Combo 1 người"?',
    });
    expect(within(deactivateDialog).getByText(/không thể bật bán lại/i)).toBeInTheDocument();
    expect(within(deactivateDialog).getByText(/biến mất ngay khỏi danh sách/i)).toBeInTheDocument();

    await user.click(within(deactivateDialog).getByRole('button', { name: 'Hủy' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expect(patchCalls).toHaveLength(1);

    // Reopen Ngừng bán -> Confirm sends PATCH { isActive: false }, combo disappears.
    await user.click(screen.getByRole('button', { name: 'Ngừng bán combo Combo 1 người' }));
    const confirmDeactivate = await screen.findByRole('alertdialog', {
      name: 'Ngừng bán combo "Combo 1 người"?',
    });
    await user.click(within(confirmDeactivate).getByRole('button', { name: 'Xác nhận ngừng bán' }));

    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    expect(patchCalls[1]).toEqual({
      id: COMBO_1.id,
      body: { isActive: false },
    });
    await waitFor(() => {
      expect(screen.queryByText('Combo 1 người')).toBeNull();
    });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['admin', 'catalog'] });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: ['catalog'] });

    // Separate permanent delete on COMBO_2: 409 reference error first, then 204 success.
    await user.click(screen.getByRole('button', { name: 'Xóa combo Combo Đôi' }));
    const deleteDialog = await screen.findByRole('alertdialog', {
      name: 'Xóa vĩnh viễn combo "Combo Đôi"?',
    });
    await user.click(within(deleteDialog).getByRole('button', { name: 'Xóa vĩnh viễn' }));
    expect(
      await within(deleteDialog).findByText('Combo đã được đặt, hãy tắt kích hoạt thay vì xóa.'),
    ).toBeInTheDocument();

    await user.click(within(deleteDialog).getByRole('button', { name: 'Xóa vĩnh viễn' }));
    await waitFor(() => {
      expect(screen.queryByRole('alertdialog')).toBeNull();
    });
    await waitFor(() => {
      expect(screen.queryByText('Combo Đôi')).toBeNull();
    });
  });

  it('hiển thị trạng thái lỗi và thử lại cho danh sách giá vé và danh sách cụm rạp', async () => {
    let priceRuleAttempts = 0;
    let cinemaAttempts = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input) => {
        const url = typeof input === 'string' ? input : input.url;
        const parsed = new URL(url, 'http://localhost');

        if (parsed.pathname === '/api/v1/cinemas') {
          cinemaAttempts += 1;
          if (cinemaAttempts === 1) {
            return jsonResponse(
              { error: { code: 'INTERNAL_ERROR', message: 'Lỗi tải cụm rạp.' } },
              500,
            );
          }
          return jsonResponse({
            data: [CINEMA_2],
            meta: { page: 1, pageSize: 100, total: 1, totalPages: 1 },
          });
        }

        if (parsed.pathname === '/api/v1/price-rules') {
          priceRuleAttempts += 1;
          if (priceRuleAttempts === 1) {
            return jsonResponse(
              { error: { code: 'INTERNAL_ERROR', message: 'Không thể tải bảng giá.' } },
              500,
            );
          }
          return jsonResponse({
            data: [RULE_CINEMA],
            meta: { page: 1, pageSize: 20, total: 1, totalPages: 1 },
          });
        }

        throw new Error(`Unexpected GET ${url}`);
      }),
    );

    renderPricingPage();

    expect(await screen.findByText('Không thể tải bảng giá.')).toBeInTheDocument();
    expect(await screen.findByText(/Lỗi tải cụm rạp\./i)).toBeInTheDocument();

    const retryButtons = screen.getAllByRole('button', { name: /Thử lại/i });
    for (const btn of retryButtons) {
      fireEvent.click(btn);
    }

    expect(await screen.findByText('Lumia Hoàn Kiếm')).toBeInTheDocument();
  });

  it('hiển thị trạng thái rỗng, lỗi và giữ form combo khi máy chủ trả 422', async () => {
    const user = userEvent.setup();
    let comboAttempts = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input, init = {}) => {
        const url = typeof input === 'string' ? input : input.url;
        const method = (init.method ?? 'GET').toUpperCase();
        const parsed = new URL(url, 'http://localhost');

        if (parsed.pathname === '/api/v1/combos' && method === 'GET') {
          comboAttempts += 1;
          if (comboAttempts === 1) {
            return jsonResponse(
              { error: { code: 'INTERNAL_ERROR', message: 'Không thể tải danh sách combo.' } },
              500,
            );
          }
          return jsonResponse({
            data: [],
            meta: { page: 1, pageSize: 20, total: 0, totalPages: 0 },
          });
        }

        if (parsed.pathname === '/api/v1/combos' && method === 'POST') {
          return jsonResponse(
            {
              error: {
                code: 'VALIDATION_ERROR',
                message: 'Dữ liệu combo không hợp lệ.',
                details: [{ field: 'imageUrl', message: 'Đường dẫn ảnh không được chấp nhận.' }],
              },
            },
            422,
          );
        }

        throw new Error(`Unexpected ${method} ${url}`);
      }),
    );

    renderPricingPage('/admin/pricing?tab=combos');

    expect(await screen.findByText('Không thể tải danh sách combo.')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /Thử lại/i }));
    expect(await screen.findByText('Chưa có dữ liệu.')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /Thêm combo/i }));
    const dialog = await screen.findByRole('dialog', { name: 'Thêm combo' });
    await user.type(within(dialog).getByLabelText(/Tên combo/i), 'Combo Test 422');
    await user.type(within(dialog).getByLabelText(/Giá combo \(VND\)/i), '55000');
    await user.type(within(dialog).getByLabelText(/Đường dẫn hình ảnh/i), '/catalog/test.webp');
    await user.click(within(dialog).getByRole('button', { name: 'Tạo combo' }));

    expect(
      await within(dialog).findByText('Đường dẫn ảnh không được chấp nhận.'),
    ).toBeInTheDocument();
    expect(within(dialog).getByLabelText(/Tên combo/i)).toHaveValue('Combo Test 422');
    expect(within(dialog).getByLabelText(/Giá combo \(VND\)/i)).toHaveValue('55000');
  });
});
