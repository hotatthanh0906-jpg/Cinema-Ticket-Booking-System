import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createMemoryRouter, Link, MemoryRouter, RouterProvider } from 'react-router';
import { describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-error.js';
import { SeatEditor } from '@/features/admin/cinemas/seat-editor.jsx';

const SAMPLE_ROOM = {
  id: 'room-101',
  cinemaId: 'cinema-1',
  name: 'Phòng 1 - IMAX',
  status: 'active',
  seats: [
    { id: 'id-a1', row: 'A', number: 1, type: 'standard', colSpan: 1 },
    { id: 'id-a2', row: 'A', number: 2, type: 'standard', colSpan: 1 },
    // col 3 intentionally left as aisle gap
    { id: 'id-a4', row: 'A', number: 4, type: 'vip', colSpan: 1 },
    // row B intentionally omitted to verify actual row labels are preserved
    { id: 'id-c1', row: 'C', number: 1, type: 'couple', colSpan: 2 },
    { id: 'id-c3', row: 'C', number: 3, type: 'standard', colSpan: 1 },
    { id: 'id-c4', row: 'C', number: 4, type: 'standard', colSpan: 1 },
  ],
};

function getCell(row, col) {
  const el = document.querySelector(`button[data-row="${row}"][data-col="${col}"]`);
  if (!el) throw new Error(`Không tìm thấy ô ${row}${col}`);
  return el;
}

function getToolButton(name) {
  const toolbar = screen.getByRole('group', { name: 'Chọn loại ghế để vẽ' });
  return within(toolbar).getByRole('button', { name });
}

describe('SeatEditor', () => {
  it('renders empty room, allows grid creation, and blocks saving 0 seats via shared schema', async () => {
    const user = userEvent.setup();
    const onSave = vi.fn();
    const onClose = vi.fn();

    render(
      <SeatEditor
        room={{ id: 'room-empty', name: 'Phòng mới 02', status: 'active', seats: [] }}
        onSave={onSave}
        onClose={onClose}
      />,
    );

    expect(screen.getByRole('heading', { name: 'Phòng mới 02' })).toBeInTheDocument();
    expect(screen.getByText('Phòng chiếu chưa có sơ đồ ghế')).toBeInTheDocument();

    // Trying to save empty room fails shared schema validation without calling onSave
    await user.click(screen.getByRole('button', { name: /Lưu sơ đồ/i }));
    expect(screen.getByRole('alert')).toHaveTextContent('Sơ đồ phải có ít nhất một ghế.');
    expect(onSave).not.toHaveBeenCalled();

    // Create custom 2 x 4 grid
    const rowsInput = screen.getByLabelText(/Số hàng/i);
    const colsInput = screen.getByLabelText(/Số cột/i);
    await user.clear(rowsInput);
    await user.type(rowsInput, '2');
    await user.clear(colsInput);
    await user.type(colsInput, '4');
    await user.click(screen.getByRole('button', { name: /Tạo lưới$/i }));

    expect(screen.getByText('Màn chiếu')).toBeInTheDocument();
    expect(screen.getByTestId('seat-total-count')).toHaveTextContent('Tổng: 8 ghế');
    expect(getCell('A', 1)).toHaveAttribute('data-seat-type', 'standard');
    expect(getCell('B', 4)).toHaveAttribute('data-seat-type', 'standard');
  });

  it('preserves row labels, aisle gaps, couple span 2, and updates counts while painting', async () => {
    const user = userEvent.setup();
    render(<SeatEditor room={SAMPLE_ROOM} onSave={vi.fn()} onClose={vi.fn()} />);

    expect(screen.getByRole('heading', { name: 'Phòng 1 - IMAX' })).toBeInTheDocument();
    expect(screen.getByText('Màn chiếu')).toBeInTheDocument();

    // Preserved rows A and C (no phantom B), aisle at A3, couple C1 spanning 2
    expect(document.querySelector('[data-row-label="A"]')).not.toBeNull();
    expect(document.querySelector('[data-row-label="B"]')).toBeNull();
    expect(document.querySelector('[data-row-label="C"]')).not.toBeNull();
    expect(getCell('A', 3)).toHaveAttribute('data-seat-type', 'aisle');
    expect(getCell('C', 1)).toHaveAttribute('data-col-span', '2');
    expect(getCell('C', 1)).toHaveTextContent('1–2');
    expect(screen.getByTestId('seat-total-count')).toHaveTextContent('Tổng: 6 ghế');

    // Select VIP tool and paint aisle A3 -> becomes VIP seat
    const vipTool = getToolButton(/VIP/i);
    await user.click(vipTool);
    expect(vipTool).toHaveAttribute('aria-pressed', 'true');

    await user.click(getCell('A', 3));
    expect(getCell('A', 3)).toHaveAttribute('data-seat-type', 'vip');
    expect(screen.getByTestId('seat-total-count')).toHaveTextContent('Tổng: 7 ghế');
    expect(screen.getByText('Chưa lưu thay đổi')).toBeInTheDocument();

    // Select Couple tool: boundary click at last column A4 is rejected with polite notice
    await user.click(getToolButton(/Đôi/i));
    await user.click(getCell('A', 4));
    expect(screen.getByText(/thiếu ô kế tiếp/i)).toBeInTheDocument();
    expect(getCell('A', 4)).toHaveAttribute('data-seat-type', 'vip');

    // Paint C3..C4 as couple seat -> merges cleanly with colSpan 2
    await user.click(getCell('C', 3));
    expect(getCell('C', 3)).toHaveAttribute('data-seat-type', 'couple');
    expect(getCell('C', 3)).toHaveAttribute('data-col-span', '2');
    expect(document.querySelector('button[data-row="C"][data-col="4"]')).toBeNull();
    expect(screen.getByTestId('seat-total-count')).toHaveTextContent('Tổng: 6 ghế');

    // Paint aisle on C1 removes couple seat and frees both cols 1 and 2
    await user.click(getToolButton(/Lối đi/i));
    await user.click(getCell('C', 1));
    expect(getCell('C', 1)).toHaveAttribute('data-seat-type', 'aisle');
    expect(getCell('C', 2)).toHaveAttribute('data-seat-type', 'aisle');
  });

  it('requires confirmation on destructive grid shrink, supports undo, discard, and back warning', async () => {
    const user = userEvent.setup();
    const onClose = vi.fn();

    render(<SeatEditor room={SAMPLE_ROOM} onSave={vi.fn()} onClose={onClose} />);

    // Clean back closes immediately without dialog
    await user.click(screen.getByRole('button', { name: /Quay lại/i }));
    expect(onClose).toHaveBeenCalledTimes(1);

    // Shrink columns from 4 to 2 -> destructive, asks confirmation
    const colsInput = screen.getByLabelText(/Số cột/i);
    await user.clear(colsInput);
    await user.type(colsInput, '2');
    await user.click(screen.getByRole('button', { name: /Áp dụng lưới/i }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText(/xóa 3 ghế/i)).toBeInTheDocument();

    // Cancel keeps original 6 seats
    await user.click(within(dialog).getByRole('button', { name: /^Hủy$/i }));
    expect(screen.getByTestId('seat-total-count')).toHaveTextContent('Tổng: 6 ghế');

    // Confirm shrink removes seats, then Undo restores all 6 seats
    await user.click(screen.getByRole('button', { name: /Áp dụng lưới/i }));
    await user.click(screen.getByRole('button', { name: /Tiếp tục thay đổi/i }));
    expect(screen.getByTestId('seat-total-count')).toHaveTextContent('Tổng: 3 ghế');

    await user.click(screen.getByRole('button', { name: /Hoàn tác/i }));
    expect(screen.getByTestId('seat-total-count')).toHaveTextContent('Tổng: 6 ghế');
    expect(screen.queryByText('Chưa lưu thay đổi')).not.toBeInTheDocument();

    // Make a dirty edit -> Back warns before closing
    await user.click(getToolButton(/VIP/i));
    await user.click(getCell('A', 1));
    expect(screen.getByText('Chưa lưu thay đổi')).toBeInTheDocument();

    // beforeunload is guarded when dirty
    const unloadEvent = new Event('beforeunload', { cancelable: true });
    window.dispatchEvent(unloadEvent);
    expect(unloadEvent.defaultPrevented).toBe(true);

    // Discard restores baseline after confirmation
    await user.click(screen.getByRole('button', { name: /Hủy thay đổi/i }));
    const discardDialog = screen.getByRole('dialog');
    await user.click(within(discardDialog).getByRole('button', { name: /Hủy thay đổi/i }));
    expect(getCell('A', 1)).toHaveAttribute('data-seat-type', 'standard');
    expect(screen.queryByText('Chưa lưu thay đổi')).not.toBeInTheDocument();

    // Dirty again -> Back -> confirm leave calls onClose
    await user.click(getCell('A', 1));
    await user.click(screen.getByRole('button', { name: /Quay lại/i }));
    const leaveDialog = screen.getByRole('dialog');
    await user.click(within(leaveDialog).getByRole('button', { name: /Rời khỏi không lưu/i }));
    expect(onClose).toHaveBeenCalledTimes(2);
  });

  it('confirms before PUT, sends clean payload without IDs, disables during save, and handles 409/422 keeping draft', async () => {
    const user = userEvent.setup();
    let rejectSave;
    const onSave = vi.fn().mockImplementation(
      () =>
        new Promise((_, reject) => {
          rejectSave = reject;
        }),
    );

    render(<SeatEditor room={SAMPLE_ROOM} onSave={onSave} onClose={vi.fn()} />);

    // Paint A1 as VIP so draft differs from baseline
    await user.click(getToolButton(/VIP/i));
    await user.click(getCell('A', 1));
    expect(getCell('A', 1)).toHaveAttribute('data-seat-type', 'vip');

    // Click save -> opens confirmation dialog before calling onSave
    await user.click(screen.getByRole('button', { name: /Lưu sơ đồ/i }));
    expect(onSave).not.toHaveBeenCalled();
    const confirmDialog = screen.getByRole('dialog');
    expect(within(confirmDialog).getByText(/thay thế toàn bộ ghế hiện có/i)).toBeInTheDocument();

    // Confirm save -> sends clean payload without IDs and disables controls while pending
    await user.click(within(confirmDialog).getByRole('button', { name: /Xác nhận lưu/i }));

    expect(onSave).toHaveBeenCalledTimes(1);
    const sentSeats = onSave.mock.calls[0][0];
    expect(sentSeats).toHaveLength(6);
    expect(sentSeats[0]).toEqual({ row: 'A', number: 1, type: 'vip', colSpan: 1 });
    for (const seat of sentSeats) {
      expect(Object.keys(seat).sort()).toEqual(['colSpan', 'number', 'row', 'type']);
    }

    expect(screen.getByRole('button', { name: /Kiểm tra lại/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Đang lưu/i })).toBeDisabled();
    expect(screen.getByRole('button', { name: /Quay lại/i, hidden: true })).toBeDisabled();
    expect(getCell('A', 1)).toBeDisabled();

    // Reject with 409 -> displays conflict error and preserves VIP draft on A1
    rejectSave(
      new ApiError({
        status: 409,
        code: 'INVALID_STATE',
        message: 'Phòng có suất đang mở bán hoặc đã bán vé.',
      }),
    );

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        'Phòng có suất đang mở bán hoặc đã bán vé.',
      );
    });
    expect(getCell('A', 1)).toHaveAttribute('data-seat-type', 'vip');
    expect(getCell('A', 1)).not.toBeDisabled();
    expect(screen.getByText('Chưa lưu thay đổi')).toBeInTheDocument();

    // Reject with 422 with field details -> displays details and preserves draft
    onSave.mockRejectedValueOnce(
      new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: 'Dữ liệu sơ đồ ghế không hợp lệ.',
        details: [{ field: 'seats.0.colSpan', message: 'Loại ghế này phải chiếm 1 ô.' }],
      }),
    );

    await user.click(screen.getByRole('button', { name: /Lưu sơ đồ/i }));
    await user.click(screen.getByRole('button', { name: /Xác nhận lưu/i }));

    await waitFor(() => {
      const alert = screen.getByRole('alert');
      expect(alert).toHaveTextContent('Dữ liệu sơ đồ ghế không hợp lệ.');
      expect(alert).toHaveTextContent('Loại ghế này phải chiếm 1 ô.');
    });
    expect(getCell('A', 1)).toHaveAttribute('data-seat-type', 'vip');
  });

  it('respects React Router contexts (MemoryRouter safe, Data Router blocks dirty navigation)', async () => {
    const user = userEvent.setup();

    // 1. Inside MemoryRouter (non-data router): mounts and operates without throwing
    const { unmount } = render(
      <MemoryRouter>
        <SeatEditor room={SAMPLE_ROOM} onSave={vi.fn()} onClose={vi.fn()} />
      </MemoryRouter>,
    );
    expect(screen.getByRole('heading', { name: 'Phòng 1 - IMAX' })).toBeInTheDocument();
    unmount();

    // 2. Inside Data Router (createMemoryRouter): blocks navigation when dirty
    const router = createMemoryRouter(
      [
        {
          path: '/admin/cinemas/1/rooms',
          element: (
            <div>
              <Link to="/admin/movies">Đi tới phim</Link>
              <SeatEditor room={SAMPLE_ROOM} onSave={vi.fn()} onClose={vi.fn()} />
            </div>
          ),
        },
        {
          path: '/admin/movies',
          element: <h1>Trang quản lý phim</h1>,
        },
      ],
      { initialEntries: ['/admin/cinemas/1/rooms'] },
    );

    render(<RouterProvider router={router} />);

    // Dirty the editor
    await user.click(getToolButton(/VIP/i));
    await user.click(getCell('A', 1));

    // Attempt SPA navigation -> blocked with dialog
    await user.click(screen.getByRole('link', { name: 'Đi tới phim' }));
    const navDialog = screen.getByRole('dialog');
    expect(within(navDialog).getByText(/Rời khỏi trang khi chưa lưu/i)).toBeInTheDocument();

    // Stay on page
    await user.click(within(navDialog).getByRole('button', { name: /Ở lại chỉnh sửa/i }));
    expect(screen.getByRole('heading', { name: 'Phòng 1 - IMAX' })).toBeInTheDocument();

    // Try navigating again and confirm proceed
    await user.click(screen.getByRole('link', { name: 'Đi tới phim' }));
    await user.click(screen.getByRole('button', { name: /Rời khỏi trang/i }));
    expect(await screen.findByRole('heading', { name: 'Trang quản lý phim' })).toBeInTheDocument();
  });

  it('supports keyboard navigation across seats and renders high-column rooms without giant allocation', async () => {
    const user = userEvent.setup();
    render(
      <SeatEditor
        room={{
          id: 'room-high',
          name: 'Phòng cột lớn',
          status: 'active',
          seats: [
            { id: 'h-1', row: 'A', number: 1, type: 'standard', colSpan: 1 },
            { id: 'h-2', row: 'A', number: 1_000_000, type: 'vip', colSpan: 1 },
            { id: 'h-bad', row: 'A', number: -3, type: 'standard', colSpan: 1 },
            { id: 'h-b1', row: 'B', number: 1, type: 'standard', colSpan: 1 },
          ],
        }}
        onSave={vi.fn()}
        onClose={vi.fn()}
      />,
    );

    // Sparse rendering: only 4 interactive buttons (A1, A1000000, B1, aisle B1000000), not 1,000,000!
    const canvasButtons = document.querySelectorAll('.seat-editor__cell');
    expect(canvasButtons.length).toBe(4);
    expect(screen.getAllByText('…').length).toBeGreaterThan(0);

    // Keyboard arrow navigation & Enter painting
    const a1 = getCell('A', 1);
    a1.focus();
    fireEvent.keyDown(a1, { key: 'ArrowRight' });
    expect(getCell('A', 1_000_000)).toHaveFocus();

    fireEvent.keyDown(getCell('A', 1_000_000), { key: 'ArrowDown' });
    expect(getCell('B', 1_000_000)).toHaveFocus();

    // Press Enter with default standard tool paints aisle B1000000 as standard seat
    await user.keyboard('{Enter}');
    expect(getCell('B', 1_000_000)).toHaveAttribute('data-seat-type', 'standard');
  });

  it('clears dirty state when onSave resolves and ignores AbortError without losing draft', async () => {
    const user = userEvent.setup();
    const onSave = vi
      .fn()
      .mockRejectedValueOnce(new DOMException('Request aborted', 'AbortError'))
      .mockResolvedValueOnce(undefined);
    const onClose = vi.fn();

    render(<SeatEditor room={SAMPLE_ROOM} onSave={onSave} onClose={onClose} />);

    await user.click(getToolButton(/VIP/i));
    await user.click(getCell('A', 1));
    expect(screen.getByText('Chưa lưu thay đổi')).toBeInTheDocument();

    // First save rejects with AbortError -> no error alert, draft kept
    await user.click(screen.getByRole('button', { name: /Lưu sơ đồ/i }));
    await user.click(screen.getByRole('button', { name: /Xác nhận lưu/i }));

    await waitFor(() => {
      expect(onSave).toHaveBeenCalledTimes(1);
    });
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(getCell('A', 1)).toHaveAttribute('data-seat-type', 'vip');
    expect(screen.getByText('Chưa lưu thay đổi')).toBeInTheDocument();

    // Second save resolves -> dirty state cleared, Back closes immediately without dialog
    await user.click(screen.getByRole('button', { name: /Lưu sơ đồ/i }));
    await user.click(screen.getByRole('button', { name: /Xác nhận lưu/i }));

    await waitFor(() => {
      expect(screen.queryByText('Chưa lưu thay đổi')).not.toBeInTheDocument();
    });
    await user.click(screen.getByRole('button', { name: /Quay lại/i }));
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('blocks save with clear Vietnamese alert for lossy invalid source data even after edits, while allowing valid sparse high-column rooms', async () => {
    const user = userEvent.setup();
    const onSaveBad = vi.fn();

    // 1. Overlapping + inconsistent colSpan source data -> save blocked permanently
    const { unmount } = render(
      <SeatEditor
        room={{
          id: 'room-bad-source',
          name: 'Phòng dữ liệu lỗi',
          status: 'active',
          seats: [
            { id: 'b-1', row: 'A', number: 1, type: 'couple', colSpan: 2 },
            { id: 'b-2', row: 'A', number: 2, type: 'standard', colSpan: 1 },
            { id: 'b-3', row: 'A', number: 4, type: 'couple', colSpan: 1 },
          ],
        }}
        onSave={onSaveBad}
        onClose={vi.fn()}
      />,
    );

    const blockAlert = screen.getByTestId('seat-source-block-alert');
    expect(blockAlert).toHaveTextContent(/2 ghế/);
    expect(blockAlert).toHaveTextContent(/khóa chức năng lưu/i);

    const saveButton = screen.getByRole('button', { name: /Lưu sơ đồ/i });
    expect(saveButton).toBeDisabled();

    // Editing a seat must NOT clear the blocking alert or re-enable Save
    await user.click(getToolButton(/VIP/i));
    await user.click(getCell('A', 1));
    expect(screen.getByTestId('seat-source-block-alert')).toBeInTheDocument();
    expect(saveButton).toBeDisabled();

    fireEvent.click(saveButton);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(onSaveBad).not.toHaveBeenCalled();
    unmount();

    // 2. Missing room.seats -> save blocked even after creating a new grid
    const onSaveMissing = vi.fn();
    const { unmount: unmountMissing } = render(
      <SeatEditor
        room={{ id: 'room-missing-seats', name: 'Phòng thiếu danh sách ghế', status: 'active' }}
        onSave={onSaveMissing}
        onClose={vi.fn()}
      />,
    );

    expect(screen.getByTestId('seat-source-block-alert')).toHaveTextContent(
      /thiếu hoặc sai định dạng/i,
    );
    await user.click(screen.getByRole('button', { name: /Tạo lưới mẫu/i }));
    expect(screen.getByTestId('seat-source-block-alert')).toBeInTheDocument();
    const missingSaveBtn = screen.getByRole('button', { name: /Lưu sơ đồ/i });
    expect(missingSaveBtn).toBeDisabled();
    fireEvent.click(missingSaveBtn);
    expect(onSaveMissing).not.toHaveBeenCalled();
    unmountMissing();

    // 3. Valid sparse high-column room (display warning only) -> MUST still allow save
    const onSaveSparse = vi.fn().mockResolvedValueOnce(undefined);
    render(
      <SeatEditor
        room={{
          id: 'room-sparse-valid',
          name: 'Phòng cột lớn hợp lệ',
          status: 'active',
          seats: [
            { id: 'sp-1', row: 'A', number: 1, type: 'standard', colSpan: 1 },
            { id: 'sp-2', row: 'A', number: 1_000_000, type: 'vip', colSpan: 1 },
          ],
        }}
        onSave={onSaveSparse}
        onClose={vi.fn()}
      />,
    );

    expect(screen.queryByTestId('seat-source-block-alert')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent(/rút gọn các khoảng trống lớn/i);
    const sparseSaveBtn = screen.getByRole('button', { name: /Lưu sơ đồ/i });
    expect(sparseSaveBtn).not.toBeDisabled();

    await user.click(sparseSaveBtn);
    await user.click(screen.getByRole('button', { name: /Xác nhận lưu/i }));
    await waitFor(() => {
      expect(onSaveSparse).toHaveBeenCalledTimes(1);
    });
  });

  it('keeps DOM button and keyboard focus when toggling seat and aisle with Space so ArrowRight continues navigating', async () => {
    const user = userEvent.setup();
    render(<SeatEditor room={SAMPLE_ROOM} onSave={vi.fn()} onClose={vi.fn()} />);

    // Direction 1: seat -> aisle via Space, then ArrowRight to A2
    await user.click(getToolButton(/Lối đi/i));
    const a1Button = getCell('A', 1);
    a1Button.focus();
    expect(a1Button).toHaveFocus();

    await user.keyboard(' ');
    expect(getCell('A', 1)).toBe(a1Button);
    expect(a1Button).toHaveAttribute('data-seat-type', 'aisle');
    expect(a1Button).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(getCell('A', 2)).toHaveFocus();

    // Direction 2: aisle -> seat via Space, then ArrowRight to A4
    await user.click(getToolButton(/VIP/i));
    const a3Button = getCell('A', 3);
    a3Button.focus();
    expect(a3Button).toHaveFocus();

    await user.keyboard(' ');
    expect(getCell('A', 3)).toBe(a3Button);
    expect(a3Button).toHaveAttribute('data-seat-type', 'vip');
    expect(a3Button).toHaveFocus();

    await user.keyboard('{ArrowRight}');
    expect(getCell('A', 4)).toHaveFocus();
  });
});
