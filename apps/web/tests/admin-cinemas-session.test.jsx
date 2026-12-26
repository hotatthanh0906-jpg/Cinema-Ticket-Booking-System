import { focusManager, onlineManager, QueryClientProvider } from '@tanstack/react-query';
import { act, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, RouterProvider } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createQueryClient } from '@/lib/query-client';
import { clearAccessToken, setAccessToken } from '@/lib/auth';
import { areSeatLayoutsEqual } from '@/features/admin/cinemas/cinema-admin-queries.js';
import { Component as CinemaRoomsPage } from '@/features/admin/cinemas/cinema-rooms-page.jsx';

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

const ROOM_1_V1 = {
  ...ROOM_1,
  seats: [
    { id: 's-a1', row: 'A', number: 1, type: 'standard', colSpan: 1 },
    { id: 's-a2', row: 'A', number: 2, type: 'vip', colSpan: 1 },
  ],
};

const ROOM_1_V2 = {
  ...ROOM_1,
  seats: [
    { id: 's-a1-v2', row: 'A', number: 1, type: 'standard', colSpan: 1 },
    { id: 's-a2-v2', row: 'A', number: 2, type: 'vip', colSpan: 1 },
    { id: 's-b1-v2', row: 'B', number: 1, type: 'couple', colSpan: 2 },
  ],
};

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function getCell(row, col) {
  const el = document.querySelector(`button[data-row="${row}"][data-col="${col}"]`);
  if (!el) throw new Error(`Không tìm thấy ô ${row}${col}`);
  return el;
}

function getToolButton(name) {
  const toolbar = screen.getByRole('group', { name: 'Chọn loại ghế để vẽ' });
  return within(toolbar).getByRole('button', { name });
}

function renderRoomsPage() {
  const queryClient = createQueryClient();
  const router = createMemoryRouter(
    [
      { path: '/admin/cinemas', Component: () => <h1>Trang cụm rạp</h1> },
      { path: '/admin/cinemas/:cinemaId/rooms', Component: CinemaRoomsPage },
    ],
    { initialEntries: [`/admin/cinemas/${CINEMA.id}/rooms`] },
  );

  const view = render(
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
    </QueryClientProvider>,
  );

  return { ...view, router, queryClient };
}

async function confirmSaveInEditor(user) {
  await user.click(screen.getByRole('button', { name: /Lưu sơ đồ/i }));
  const confirmDialog = await screen.findByRole('dialog');
  await user.click(within(confirmDialog).getByRole('button', { name: /Xác nhận lưu/i }));
}

beforeEach(() => {
  setAccessToken('test-only-admin-token');
  focusManager.setFocused(true);
  onlineManager.setOnline(true);
});

afterEach(() => {
  clearAccessToken();
  focusManager.setFocused(true);
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('areSeatLayoutsEqual', () => {
  it('so sánh sơ đồ ghế không phụ thuộc thứ tự, id DB hay chữ hoa/thường tên hàng', () => {
    expect(
      areSeatLayoutsEqual(
        [
          { id: 'old-2', row: 'b', number: 1, type: 'couple' },
          { id: 'old-1', row: 'A', number: 1, type: 'standard', colSpan: 1 },
        ],
        [
          { id: 'new-1', row: 'A', number: 1, type: 'standard', colSpan: 1 },
          { id: 'new-2', row: 'B', number: 1, type: 'couple', colSpan: 2 },
        ],
      ),
    ).toBe(true);

    expect(
      areSeatLayoutsEqual(ROOM_1_V1.seats, [
        { row: 'A', number: 1, type: 'vip', colSpan: 1 },
        { row: 'A', number: 2, type: 'vip', colSpan: 1 },
      ]),
    ).toBe(false);

    expect(areSeatLayoutsEqual(ROOM_1_V1.seats, ROOM_1_V2.seats)).toBe(false);
  });
});

describe('Phiên chỉnh sửa sơ đồ ghế — tải mới khi mở lại, lỗi refetch nền và chống ghi đè', () => {
  it('chờ GET mới mỗi lần mở lại cùng phòng (không dựng từ cache cũ) và cập nhật đúng sơ đồ mới', async () => {
    const user = userEvent.setup();
    let getRoomCalls = 0;
    let releaseSecondGet = null;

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
          getRoomCalls += 1;
          if (getRoomCalls === 1) {
            return jsonResponse({ data: ROOM_1_V1 });
          }
          if (getRoomCalls === 2) {
            return new Promise((resolve) => {
              releaseSecondGet = () => resolve(jsonResponse({ data: ROOM_1_V2 }));
            });
          }
          return jsonResponse({ data: ROOM_1_V2 });
        }
        throw new Error(`Unexpected request: ${method} ${url}`);
      }),
    );

    renderRoomsPage();
    await screen.findByText('Phòng 1 - IMAX');

    // Open session #1 -> V1 (2 seats).
    await user.click(screen.getByRole('button', { name: 'Sơ đồ ghế Phòng 1 - IMAX' }));
    expect(await screen.findByTestId('seat-total-count')).toHaveTextContent('Tổng: 2 ghế');
    expect(getCell('A', 1)).toHaveAttribute('data-seat-type', 'standard');

    // Close back to rooms table.
    await user.click(screen.getByRole('button', { name: /Quay lại/i }));
    await screen.findByRole('table', { name: 'Danh sách phòng chiếu' });

    // Reopen same room while GET #2 is still pending: MUST wait for fresh GET, not show stale V1.
    await user.click(screen.getByRole('button', { name: 'Sơ đồ ghế Phòng 1 - IMAX' }));
    expect(await screen.findByText('Đang tải chi tiết phòng và sơ đồ ghế…')).toBeInTheDocument();
    expect(screen.queryByTestId('seat-total-count')).toBeNull();
    expect(typeof releaseSecondGet).toBe('function');

    // Resolve fresh GET #2 with V2 (3 seats including B1 couple).
    releaseSecondGet();
    expect(await screen.findByTestId('seat-total-count')).toHaveTextContent('Tổng: 3 ghế');
    expect(getCell('B', 1)).toHaveAttribute('data-seat-type', 'couple');
    expect(getCell('B', 1)).toHaveAttribute('data-col-span', '2');
  });

  it('sau khi lưu thành công rồi mở lại cùng phòng vẫn chờ GET mới thay vì dùng lại kết quả PUT cũ', async () => {
    const user = userEvent.setup();
    let currentServerRoom = ROOM_1_V1;
    let releaseReopenGet = null;
    let getRoomCalls = 0;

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
          getRoomCalls += 1;
          if (getRoomCalls === 3) {
            return new Promise((resolve) => {
              releaseReopenGet = () => resolve(jsonResponse({ data: currentServerRoom }));
            });
          }
          return jsonResponse({ data: currentServerRoom });
        }
        if (url === `/api/v1/rooms/${ROOM_1.id}/seats` && method === 'PUT') {
          const body = JSON.parse(init.body);
          currentServerRoom = {
            ...ROOM_1,
            seats: body.seats.map((seat, idx) => ({ id: `saved-${idx}`, ...seat })),
          };
          return jsonResponse({ data: currentServerRoom });
        }
        throw new Error(`Unexpected request: ${method} ${url}`);
      }),
    );

    renderRoomsPage();
    await screen.findByText('Phòng 1 - IMAX');

    // Open -> edit A1 to VIP -> save (triggers GET #1, pre-PUT GET #2, PUT).
    await user.click(screen.getByRole('button', { name: 'Sơ đồ ghế Phòng 1 - IMAX' }));
    expect(await screen.findByTestId('seat-total-count')).toHaveTextContent('Tổng: 2 ghế');
    await user.click(getToolButton(/VIP/i));
    await user.click(getCell('A', 1));
    await confirmSaveInEditor(user);
    expect(await screen.findByRole('table', { name: 'Danh sách phòng chiếu' })).toBeInTheDocument();

    // Another admin modifies room on server to V2 after our save.
    currentServerRoom = ROOM_1_V2;

    // Reopen same room -> MUST wait for GET #3 rather than mounting stale savedRoom cache.
    await user.click(screen.getByRole('button', { name: 'Sơ đồ ghế Phòng 1 - IMAX' }));
    expect(await screen.findByText('Đang tải chi tiết phòng và sơ đồ ghế…')).toBeInTheDocument();
    expect(screen.queryByTestId('seat-total-count')).toBeNull();

    releaseReopenGet();
    expect(await screen.findByTestId('seat-total-count')).toHaveTextContent('Tổng: 3 ghế');
    expect(getCell('A', 1)).toHaveAttribute('data-seat-type', 'standard');
    expect(getCell('B', 1)).toHaveAttribute('data-seat-type', 'couple');
  });

  it('không hiển thị cache cũ khi mở lại phòng bị lỗi GET; cho phép thử lại và quay lại danh sách', async () => {
    const user = userEvent.setup();
    let getRoomCalls = 0;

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
          getRoomCalls += 1;
          if (getRoomCalls === 1) {
            return jsonResponse({ data: ROOM_1_V1 });
          }
          if (getRoomCalls === 2 || getRoomCalls === 4) {
            return jsonResponse(
              { error: { code: 'INTERNAL_ERROR', message: 'Máy chủ tạm gián đoạn.' } },
              500,
            );
          }
          return jsonResponse({ data: ROOM_1_V2 });
        }
        throw new Error(`Unexpected request: ${method} ${url}`);
      }),
    );

    renderRoomsPage();
    await screen.findByText('Phòng 1 - IMAX');

    // Session #1 succeeds with V1, then close.
    await user.click(screen.getByRole('button', { name: 'Sơ đồ ghế Phòng 1 - IMAX' }));
    expect(await screen.findByTestId('seat-total-count')).toHaveTextContent('Tổng: 2 ghế');
    await user.click(screen.getByRole('button', { name: /Quay lại/i }));
    await screen.findByRole('table', { name: 'Danh sách phòng chiếu' });

    // Reopen -> GET #2 fails: MUST show error state, NOT stale cached V1 editor.
    await user.click(screen.getByRole('button', { name: 'Sơ đồ ghế Phòng 1 - IMAX' }));
    expect(await screen.findByText('Không thể tải sơ đồ ghế của phòng')).toBeInTheDocument();
    expect(screen.getByText('Máy chủ tạm gián đoạn.')).toBeInTheDocument();
    expect(screen.queryByTestId('seat-total-count')).toBeNull();

    // Retry recovers with fresh V2.
    await user.click(screen.getByRole('button', { name: /Thử lại/i }));
    expect(await screen.findByTestId('seat-total-count')).toHaveTextContent('Tổng: 3 ghế');

    // Close and reopen -> GET #4 fails -> close button returns cleanly to rooms list.
    await user.click(screen.getByRole('button', { name: /Quay lại/i }));
    await screen.findByRole('table', { name: 'Danh sách phòng chiếu' });
    await user.click(screen.getByRole('button', { name: 'Sơ đồ ghế Phòng 1 - IMAX' }));
    expect(await screen.findByText('Không thể tải sơ đồ ghế của phòng')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /Quay lại danh sách phòng/i }));
    expect(await screen.findByRole('table', { name: 'Danh sách phòng chiếu' })).toBeInTheDocument();
  });

  it('giữ nguyên trình chỉnh sửa và bản nháp khi refetch nền (focus/reconnect) thất bại, hiển thị cảnh báo và cho phép thử tải lại', async () => {
    const user = userEvent.setup();
    let getRoomCalls = 0;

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
          getRoomCalls += 1;
          if (getRoomCalls === 1) {
            return jsonResponse({ data: ROOM_1_V1 });
          }
          if (getRoomCalls === 2) {
            return jsonResponse(
              { error: { code: 'INTERNAL_ERROR', message: 'Mất kết nối tạm thời.' } },
              500,
            );
          }
          if (getRoomCalls === 3) {
            return jsonResponse(
              { error: { code: 'INTERNAL_ERROR', message: 'Mạng chưa ổn định.' } },
              500,
            );
          }
          return jsonResponse({ data: ROOM_1_V1 });
        }
        throw new Error(`Unexpected request: ${method} ${url}`);
      }),
    );

    renderRoomsPage();
    await screen.findByText('Phòng 1 - IMAX');

    await user.click(screen.getByRole('button', { name: 'Sơ đồ ghế Phòng 1 - IMAX' }));
    expect(await screen.findByTestId('seat-total-count')).toHaveTextContent('Tổng: 2 ghế');

    // Make a dirty edit: paint A1 from standard -> vip.
    await user.click(getToolButton(/VIP/i));
    await user.click(getCell('A', 1));
    expect(getCell('A', 1)).toHaveAttribute('data-seat-type', 'vip');
    expect(screen.getByText('Chưa lưu thay đổi')).toBeInTheDocument();

    // Window focus triggers background refetch #2 -> fails.
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });

    expect(
      await screen.findByText('Không thể kiểm tra cập nhật mới nhất của sơ đồ ghế từ máy chủ.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Mất kết nối tạm thời\./)).toBeInTheDocument();
    // Editor MUST remain mounted with dirty draft intact!
    expect(getCell('A', 1)).toHaveAttribute('data-seat-type', 'vip');
    expect(screen.getByText('Chưa lưu thay đổi')).toBeInTheDocument();

    // Reconnect triggers background refetch #3 -> also fails; draft STILL intact!
    act(() => {
      onlineManager.setOnline(false);
      onlineManager.setOnline(true);
    });

    expect(await screen.findByText(/Mạng chưa ổn định\./)).toBeInTheDocument();
    expect(getCell('A', 1)).toHaveAttribute('data-seat-type', 'vip');
    expect(screen.getByText('Chưa lưu thay đổi')).toBeInTheDocument();

    // Retry button triggers GET #4 -> succeeds with same layout; warning clears and draft remains intact!
    await user.click(screen.getByRole('button', { name: /Thử tải lại/i }));
    await waitFor(() => {
      expect(
        screen.queryByText('Không thể kiểm tra cập nhật mới nhất của sơ đồ ghế từ máy chủ.'),
      ).toBeNull();
    });
    expect(getCell('A', 1)).toHaveAttribute('data-seat-type', 'vip');
    expect(screen.getByText('Chưa lưu thay đổi')).toBeInTheDocument();
  });

  it('cảnh báo khi refetch nền phát hiện máy chủ có bản mới, từ chối lưu không gọi PUT, giữ bản nháp và cho phép tải lại bản mới nhất', async () => {
    const user = userEvent.setup();
    let currentServerRoom = ROOM_1_V1;
    let putCalls = 0;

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
          return jsonResponse({ data: currentServerRoom });
        }
        if (url === `/api/v1/rooms/${ROOM_1.id}/seats` && method === 'PUT') {
          putCalls += 1;
          return jsonResponse({ data: currentServerRoom });
        }
        throw new Error(`Unexpected request: ${method} ${url}`);
      }),
    );

    renderRoomsPage();
    await screen.findByText('Phòng 1 - IMAX');

    await user.click(screen.getByRole('button', { name: 'Sơ đồ ghế Phòng 1 - IMAX' }));
    expect(await screen.findByTestId('seat-total-count')).toHaveTextContent('Tổng: 2 ghế');

    // User edits draft locally.
    await user.click(getToolButton(/VIP/i));
    await user.click(getCell('A', 1));
    expect(getCell('A', 1)).toHaveAttribute('data-seat-type', 'vip');

    // Another admin updates server layout to V2, then window focus refetches.
    currentServerRoom = ROOM_1_V2;
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });

    expect(
      await screen.findByText('Sơ đồ ghế trên máy chủ đã thay đổi sau khi bạn mở phòng này.'),
    ).toBeInTheDocument();
    // Local draft is preserved (not overwritten).
    expect(getCell('A', 1)).toHaveAttribute('data-seat-type', 'vip');
    expect(screen.getByTestId('seat-total-count')).toHaveTextContent('Tổng: 2 ghế');

    // Attempting to save rejects with 409 conflict WITHOUT calling PUT, preserving draft.
    await confirmSaveInEditor(user);
    expect(
      await screen.findByText('Không thể cập nhật sơ đồ ghế (xung đột trạng thái)'),
    ).toBeInTheDocument();
    expect(putCalls).toBe(0);
    expect(getCell('A', 1)).toHaveAttribute('data-seat-type', 'vip');
    expect(screen.getByText('Chưa lưu thay đổi')).toBeInTheDocument();

    // Explicit reload loads latest server layout (V2) into a fresh editor session.
    await user.click(screen.getByRole('button', { name: /Tải lại bản mới nhất/i }));
    expect(await screen.findByTestId('seat-total-count')).toHaveTextContent('Tổng: 3 ghế');
    expect(getCell('A', 1)).toHaveAttribute('data-seat-type', 'standard');
    expect(getCell('B', 1)).toHaveAttribute('data-seat-type', 'couple');
    expect(
      screen.queryByText('Sơ đồ ghế trên máy chủ đã thay đổi sau khi bạn mở phòng này.'),
    ).toBeNull();
  });

  it('kiểm tra GET trước khi PUT: chặn ghi đè bằng xung đột 409 nếu máy chủ đổi âm thầm và chặn PUT nếu GET kiểm tra lỗi', async () => {
    const user = userEvent.setup();
    let getRoomCalls = 0;
    let putCalls = 0;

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
          getRoomCalls += 1;
          if (getRoomCalls === 1) {
            return jsonResponse({ data: ROOM_1_V1 });
          }
          if (getRoomCalls === 2) {
            // First save attempt: pre-PUT GET fails -> must NOT call PUT and preserve draft.
            return jsonResponse(
              { error: { code: 'INTERNAL_ERROR', message: 'Không thể đồng bộ trước khi lưu.' } },
              500,
            );
          }
          // Second save attempt: pre-PUT GET reveals newer layout V2 -> must reject 409 without PUT.
          return jsonResponse({ data: ROOM_1_V2 });
        }
        if (url === `/api/v1/rooms/${ROOM_1.id}/seats` && method === 'PUT') {
          putCalls += 1;
          return jsonResponse({ data: ROOM_1_V2 });
        }
        throw new Error(`Unexpected request: ${method} ${url}`);
      }),
    );

    renderRoomsPage();
    await screen.findByText('Phòng 1 - IMAX');

    await user.click(screen.getByRole('button', { name: 'Sơ đồ ghế Phòng 1 - IMAX' }));
    expect(await screen.findByTestId('seat-total-count')).toHaveTextContent('Tổng: 2 ghế');

    // Edit draft locally without triggering any background focus/reconnect event.
    await user.click(getToolButton(/VIP/i));
    await user.click(getCell('A', 1));
    expect(getCell('A', 1)).toHaveAttribute('data-seat-type', 'vip');

    // Attempt #1: pre-PUT GET returns 500 -> PUT not called, editor stays mounted with draft.
    await confirmSaveInEditor(user);
    expect(await screen.findAllByText(/Không thể đồng bộ trước khi lưu\./)).not.toHaveLength(0);
    expect(putCalls).toBe(0);
    expect(getCell('A', 1)).toHaveAttribute('data-seat-type', 'vip');
    expect(screen.getByText('Chưa lưu thay đổi')).toBeInTheDocument();

    // Attempt #2: pre-PUT GET returns newer server layout V2 -> 409 conflict, PUT not called, draft preserved.
    await confirmSaveInEditor(user);
    expect(
      await screen.findByText('Không thể cập nhật sơ đồ ghế (xung đột trạng thái)'),
    ).toBeInTheDocument();
    expect(
      await screen.findByText('Sơ đồ ghế trên máy chủ đã thay đổi sau khi bạn mở phòng này.'),
    ).toBeInTheDocument();
    expect(putCalls).toBe(0);
    expect(getCell('A', 1)).toHaveAttribute('data-seat-type', 'vip');
    expect(screen.getByText('Chưa lưu thay đổi')).toBeInTheDocument();
  });

  it('giữ nguyên trình chỉnh sửa và bản nháp khi bấm Tải lại bản mới nhất bị lỗi mạng hoặc dữ liệu không hợp lệ, sau đó thử lại thành công', async () => {
    const user = userEvent.setup();
    let getRoomCalls = 0;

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
          getRoomCalls += 1;
          if (getRoomCalls === 1) {
            return jsonResponse({ data: ROOM_1_V1 });
          }
          if (getRoomCalls === 2) {
            return jsonResponse({ data: ROOM_1_V2 });
          }
          if (getRoomCalls === 3) {
            // Explicit reload #1 fails with network/500 error.
            return jsonResponse(
              { error: { code: 'INTERNAL_ERROR', message: 'Mất mạng khi tải bản mới nhất.' } },
              500,
            );
          }
          if (getRoomCalls === 4) {
            // Explicit reload #2 returns invalid seat source (couple with colSpan 1 -> hasInvalidSource).
            return jsonResponse({
              data: {
                ...ROOM_1,
                seats: [{ id: 'bad-couple', row: 'A', number: 1, type: 'couple', colSpan: 1 }],
              },
            });
          }
          // Explicit reload #3 succeeds with valid latest server layout V2.
          return jsonResponse({ data: ROOM_1_V2 });
        }
        throw new Error(`Unexpected request: ${method} ${url}`);
      }),
    );

    renderRoomsPage();
    await screen.findByText('Phòng 1 - IMAX');

    await user.click(screen.getByRole('button', { name: 'Sơ đồ ghế Phòng 1 - IMAX' }));
    expect(await screen.findByTestId('seat-total-count')).toHaveTextContent('Tổng: 2 ghế');

    // Make a dirty local edit.
    await user.click(getToolButton(/VIP/i));
    await user.click(getCell('A', 1));
    expect(getCell('A', 1)).toHaveAttribute('data-seat-type', 'vip');
    expect(screen.getByText('Chưa lưu thay đổi')).toBeInTheDocument();

    // Background focus refetch detects conflict (V2).
    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    expect(
      await screen.findByText('Sơ đồ ghế trên máy chủ đã thay đổi sau khi bạn mở phòng này.'),
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        /Tải lại bản mới nhất sẽ thay thế bản nháp bằng sơ đồ hiện có trên máy chủ\./,
      ),
    ).toBeInTheDocument();

    // Explicit reload #1 fails -> editor MUST remain mounted with dirty draft intact.
    await user.click(screen.getByRole('button', { name: /Tải lại bản mới nhất/i }));
    expect(
      await screen.findByText('Không thể tải lại sơ đồ ghế mới nhất từ máy chủ.'),
    ).toBeInTheDocument();
    expect(screen.getByText(/Mất mạng khi tải bản mới nhất\./)).toBeInTheDocument();
    expect(getCell('A', 1)).toHaveAttribute('data-seat-type', 'vip');
    expect(screen.getByTestId('seat-total-count')).toHaveTextContent('Tổng: 2 ghế');
    expect(screen.getByText('Chưa lưu thay đổi')).toBeInTheDocument();

    // Explicit reload #2 returns invalid source -> editor STILL keeps dirty draft intact.
    await user.click(screen.getByRole('button', { name: /Tải lại bản mới nhất/i }));
    expect(await screen.findByText(/Đã bỏ qua 1 ghế có dữ liệu không hợp lệ/)).toBeInTheDocument();
    expect(getCell('A', 1)).toHaveAttribute('data-seat-type', 'vip');
    expect(screen.getByTestId('seat-total-count')).toHaveTextContent('Tổng: 2 ghế');
    expect(screen.getByText('Chưa lưu thay đổi')).toBeInTheDocument();

    // Explicit reload #3 succeeds with valid V2 -> baseline replaced and SeatEditor remounted cleanly.
    await user.click(screen.getByRole('button', { name: /Thử tải lại/i }));
    expect(await screen.findByTestId('seat-total-count')).toHaveTextContent('Tổng: 3 ghế');
    expect(getCell('A', 1)).toHaveAttribute('data-seat-type', 'standard');
    expect(getCell('B', 1)).toHaveAttribute('data-seat-type', 'couple');
    expect(screen.queryByText('Chưa lưu thay đổi')).toBeNull();
    expect(
      screen.queryByText('Sơ đồ ghế trên máy chủ đã thay đổi sau khi bạn mở phòng này.'),
    ).toBeNull();
    expect(screen.queryByText('Không thể tải lại sơ đồ ghế mới nhất từ máy chủ.')).toBeNull();
  });

  it('bỏ qua phản hồi tải lại bản mới nhất đến muộn sau khi người dùng đã rời khỏi trình chỉnh sửa', async () => {
    const user = userEvent.setup();
    let getRoomCalls = 0;
    let releaseLateReload = null;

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
          getRoomCalls += 1;
          if (getRoomCalls === 1) {
            return jsonResponse({ data: ROOM_1_V1 });
          }
          if (getRoomCalls === 2) {
            return jsonResponse({ data: ROOM_1_V2 });
          }
          return new Promise((resolve) => {
            releaseLateReload = () => resolve(jsonResponse({ data: ROOM_1_V2 }));
          });
        }
        throw new Error(`Unexpected request: ${method} ${url}`);
      }),
    );

    renderRoomsPage();
    await screen.findByText('Phòng 1 - IMAX');

    await user.click(screen.getByRole('button', { name: 'Sơ đồ ghế Phòng 1 - IMAX' }));
    expect(await screen.findByTestId('seat-total-count')).toHaveTextContent('Tổng: 2 ghế');

    await user.click(getToolButton(/VIP/i));
    await user.click(getCell('A', 1));

    act(() => {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
    });
    expect(
      await screen.findByText('Sơ đồ ghế trên máy chủ đã thay đổi sau khi bạn mở phòng này.'),
    ).toBeInTheDocument();

    // Start explicit reload (deferred), then leave editor before it resolves.
    await user.click(screen.getByRole('button', { name: /Tải lại bản mới nhất/i }));
    await waitFor(() => {
      expect(typeof releaseLateReload).toBe('function');
    });

    await user.click(screen.getByRole('button', { name: /Quay lại/i }));
    const leaveDialog = await screen.findByRole('dialog');
    await user.click(within(leaveDialog).getByRole('button', { name: /Rời khỏi không lưu/i }));
    expect(await screen.findByRole('table', { name: 'Danh sách phòng chiếu' })).toBeInTheDocument();

    // Resolve the late reload response -> must stay on rooms table and NOT remount SeatEditor.
    await act(async () => {
      releaseLateReload();
      await Promise.resolve();
    });
    expect(screen.getByRole('table', { name: 'Danh sách phòng chiếu' })).toBeInTheDocument();
    expect(screen.queryByTestId('seat-total-count')).toBeNull();
  });
});
