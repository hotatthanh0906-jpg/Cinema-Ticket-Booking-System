import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { MAX_SEATS_PER_BOOKING } from '@cinema/shared/seat-rules';
import { SeatMap } from './seat-map.jsx';
import {
  AISLE_ROOM_SEAT_MAP,
  buildSeatMapResponse,
  FULL_ROOM_SEAT_MAP,
  SINGLE_GAP_SCENARIO_SEAT_MAP,
  SOLD_OUT_SEAT_MAP,
} from './mocks/seat-map.mock.js';

function getSeatButton(seatId) {
  const button = document.querySelector(`button[data-seat-id="${seatId}"]`);
  if (!button) {
    throw new Error(`Không tìm thấy nút ghế ${seatId}`);
  }
  return button;
}

describe('SeatMap', () => {
  it('1. với FULL_ROOM_SEAT_MAP render đủ 75 nút ghế và 8 nhãn hàng', () => {
    const { rows, seats } = FULL_ROOM_SEAT_MAP.data;
    render(<SeatMap rows={rows} seats={seats} onSelectionChange={vi.fn()} />);

    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(75);

    for (const row of rows) {
      expect(screen.getByText(row, { selector: '.seat-map__row-label' })).toBeInTheDocument();
    }
    expect(screen.getByText('Màn hình')).toBeInTheDocument();
  });

  it('2. ghế sold và held bị disabled; available và heldByMe không bị disabled', () => {
    const { rows, seats } = FULL_ROOM_SEAT_MAP.data;
    render(<SeatMap rows={rows} seats={seats} onSelectionChange={vi.fn()} />);

    expect(getSeatButton('showtime-full-room-A1')).toBeDisabled(); // sold
    expect(getSeatButton('showtime-full-room-C4')).toBeDisabled(); // held
    expect(getSeatButton('showtime-full-room-A3')).not.toBeDisabled(); // available
    expect(getSeatButton('showtime-full-room-F7')).not.toBeDisabled(); // heldByMe
  });

  it('3. ghế đôi có data-col-span="2" và data-col-start đúng với number', () => {
    const { rows, seats } = FULL_ROOM_SEAT_MAP.data;
    render(<SeatMap rows={rows} seats={seats} onSelectionChange={vi.fn()} />);

    const coupleSeat = getSeatButton('showtime-full-room-H3');
    expect(coupleSeat).toHaveAttribute('data-col-span', '2');
    expect(coupleSeat).toHaveAttribute('data-col-start', '3');

    const standardSeat = getSeatButton('showtime-full-room-A3');
    expect(standardSeat).toHaveAttribute('data-col-span', '1');
    expect(standardSeat).toHaveAttribute('data-col-start', '3');
  });

  it('4. với AISLE_ROOM_SEAT_MAP không nút nào có vùng phủ cột 5', () => {
    const { rows, seats } = AISLE_ROOM_SEAT_MAP.data;
    render(<SeatMap rows={rows} seats={seats} onSelectionChange={vi.fn()} />);

    const buttons = screen.getAllByRole('button');
    expect(buttons.length).toBe(20);

    for (const btn of buttons) {
      const colStart = Number(btn.getAttribute('data-col-start'));
      const colSpan = Number(btn.getAttribute('data-col-span'));
      const colEnd = colStart + colSpan - 1;
      expect(5 < colStart || 5 > colEnd).toBe(true);
    }
  });

  it('5. bấm ghế available gọi onSelectionChange với mảng chứa id đó', async () => {
    const user = userEvent.setup();
    const onSelectionChange = vi.fn();
    const { rows, seats } = FULL_ROOM_SEAT_MAP.data;

    render(
      <SeatMap
        rows={rows}
        seats={seats}
        selectedSeatIds={[]}
        onSelectionChange={onSelectionChange}
      />,
    );

    await user.click(getSeatButton('showtime-full-room-A3'));
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
    expect(onSelectionChange).toHaveBeenCalledWith(['showtime-full-room-A3']);
  });

  it('6. bấm ghế đã chọn gọi onSelectionChange bỏ id đó và aria-pressed phản ánh selectedSeatIds', async () => {
    const user = userEvent.setup();
    const onSelectionChange = vi.fn();
    const { rows, seats } = FULL_ROOM_SEAT_MAP.data;

    render(
      <SeatMap
        rows={rows}
        seats={seats}
        selectedSeatIds={['showtime-full-room-A3', 'showtime-full-room-A4']}
        onSelectionChange={onSelectionChange}
      />,
    );

    const seatA3 = getSeatButton('showtime-full-room-A3');
    const seatA5 = getSeatButton('showtime-full-room-A5');
    expect(seatA3).toHaveAttribute('aria-pressed', 'true');
    expect(seatA5).toHaveAttribute('aria-pressed', 'false');

    await user.click(seatA3);
    expect(onSelectionChange).toHaveBeenCalledWith(['showtime-full-room-A4']);
  });

  it('7. chọn đủ maxSeats rồi bấm thêm không gọi onSelectionChange và gọi onLimitReached(maxSeats)', async () => {
    const user = userEvent.setup();
    const onSelectionChange = vi.fn();
    const onLimitReached = vi.fn();
    const { rows, seats } = FULL_ROOM_SEAT_MAP.data;

    render(
      <SeatMap
        rows={rows}
        seats={seats}
        selectedSeatIds={['showtime-full-room-A3', 'showtime-full-room-A4']}
        onSelectionChange={onSelectionChange}
        maxSeats={2}
        onLimitReached={onLimitReached}
      />,
    );

    await user.click(getSeatButton('showtime-full-room-A5'));
    expect(onSelectionChange).not.toHaveBeenCalled();
    expect(onLimitReached).toHaveBeenCalledTimes(1);
    expect(onLimitReached).toHaveBeenCalledWith(2);
  });

  it('8. giữ đúng thứ tự chọn (chọn A3 rồi A5 cho ra mảng [A3, A5])', async () => {
    const user = userEvent.setup();
    const history = [];

    function ControlledWrapper() {
      const [selected, setSelected] = useState([]);
      return (
        <SeatMap
          rows={FULL_ROOM_SEAT_MAP.data.rows}
          seats={FULL_ROOM_SEAT_MAP.data.seats}
          selectedSeatIds={selected}
          onSelectionChange={(next) => {
            history.push(next);
            setSelected(next);
          }}
        />
      );
    }

    render(<ControlledWrapper />);
    await user.click(getSeatButton('showtime-full-room-A3'));
    await user.click(getSeatButton('showtime-full-room-A5'));

    expect(history).toEqual([
      ['showtime-full-room-A3'],
      ['showtime-full-room-A3', 'showtime-full-room-A5'],
    ]);
  });

  it('9. ghế trong selectedSeatIds nhưng đã sold không có aria-pressed="true"', () => {
    const { rows, seats } = FULL_ROOM_SEAT_MAP.data;
    render(
      <SeatMap
        rows={rows}
        seats={seats}
        selectedSeatIds={['showtime-full-room-A1']}
        onSelectionChange={vi.fn()}
      />,
    );

    const soldSeat = getSeatButton('showtime-full-room-A1');
    expect(soldSeat).toBeDisabled();
    expect(soldSeat).not.toHaveAttribute('aria-pressed', 'true');
    expect(soldSeat).toHaveAttribute('data-status', 'sold');
  });

  it('10. với SOLD_OUT_SEAT_MAP mọi ghế đều disabled', () => {
    const { rows, seats } = SOLD_OUT_SEAT_MAP.data;
    render(<SeatMap rows={rows} seats={seats} onSelectionChange={vi.fn()} />);

    const buttons = screen.getAllByRole('button');
    expect(buttons).toHaveLength(25);
    expect(buttons.every((btn) => btn.disabled)).toBe(true);
  });

  it('11. aria-label chứa hàng, số, loại, trạng thái và giá định dạng VND', () => {
    const { rows, seats } = FULL_ROOM_SEAT_MAP.data;
    render(<SeatMap rows={rows} seats={seats} onSelectionChange={vi.fn()} />);

    const standardBtn = getSeatButton('showtime-full-room-A3');
    const standardLabel = standardBtn.getAttribute('aria-label');
    expect(standardLabel).toMatch(/Ghế A3, thường, còn trống, 95\.000\s*₫/);

    const coupleBtn = getSeatButton('showtime-full-room-H1');
    const coupleLabel = coupleBtn.getAttribute('aria-label');
    expect(coupleLabel).toMatch(/Ghế H1, đôi, còn trống, 220\.000\s*₫/);
  });

  it('12. legend hiển thị đủ các trạng thái và loại ghế', () => {
    const { rows, seats } = FULL_ROOM_SEAT_MAP.data;
    render(<SeatMap rows={rows} seats={seats} onSelectionChange={vi.fn()} />);

    const legend = screen.getByLabelText('Chú thích sơ đồ ghế');
    for (const label of [
      'Còn trống',
      'Đã chọn',
      'Đang giữ',
      'Đang giữ bởi bạn',
      'Đã bán',
      'Ghế thường',
      'Ghế VIP',
      'Ghế đôi',
    ]) {
      expect(within(legend).getByText(label)).toBeInTheDocument();
    }
  });

  it('13. ghế đã sold trong selectedSeatIds bị loại ở lần gọi onSelectionChange kế tiếp và không tính vào maxSeats', async () => {
    const user = userEvent.setup();
    const onSelectionChange = vi.fn();
    const onLimitReached = vi.fn();
    const { rows, seats } = FULL_ROOM_SEAT_MAP.data;

    render(
      <SeatMap
        rows={rows}
        seats={seats}
        selectedSeatIds={['showtime-full-room-A1', 'showtime-full-room-A3']}
        onSelectionChange={onSelectionChange}
        maxSeats={2}
        onLimitReached={onLimitReached}
      />,
    );

    await user.click(getSeatButton('showtime-full-room-A5'));
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
    expect(onSelectionChange).toHaveBeenCalledWith([
      'showtime-full-room-A3',
      'showtime-full-room-A5',
    ]);
    expect(onLimitReached).not.toHaveBeenCalled();
  });

  it('14. SINGLE_GAP_SCENARIO_SEAT_MAP chọn A3 hiện cảnh báo role="alert" nhắc A4 và đặt data-warning="true" trên A4', () => {
    const { rows, seats } = SINGLE_GAP_SCENARIO_SEAT_MAP.data;
    render(
      <SeatMap
        rows={rows}
        seats={seats}
        selectedSeatIds={['showtime-single-gap-A3']}
        onSelectionChange={vi.fn()}
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('A4');
    expect(getSeatButton('showtime-single-gap-A4')).toHaveAttribute('data-warning', 'true');
  });

  it('15. SINGLE_GAP_SCENARIO_SEAT_MAP chọn cả A3 và A4 thì không có alert và không ghế nào có data-warning', () => {
    const { rows, seats } = SINGLE_GAP_SCENARIO_SEAT_MAP.data;
    render(
      <SeatMap
        rows={rows}
        seats={seats}
        selectedSeatIds={['showtime-single-gap-A3', 'showtime-single-gap-A4']}
        onSelectionChange={vi.fn()}
      />,
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(document.querySelector('[data-warning="true"]')).toBeNull();
  });

  it('16. không chọn ghế nào thì không hiển thị cảnh báo ghế lẻ', () => {
    const { rows, seats } = SINGLE_GAP_SCENARIO_SEAT_MAP.data;
    render(<SeatMap rows={rows} seats={seats} selectedSeatIds={[]} onSelectionChange={vi.fn()} />);

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('17. kịch bản sát tường: chọn B1 làm B2 lẻ thì có cảnh báo', () => {
    const { rows, seats } = SINGLE_GAP_SCENARIO_SEAT_MAP.data;
    render(
      <SeatMap
        rows={rows}
        seats={seats}
        selectedSeatIds={['showtime-single-gap-B1']}
        onSelectionChange={vi.fn()}
      />,
    );

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent('B2');
    expect(getSeatButton('showtime-single-gap-B2')).toHaveAttribute('data-warning', 'true');
  });

  it('18. ngoại lệ ghế đôi: hàng H có H1 sold, chọn H5 để trống H3 vẫn không cảnh báo', () => {
    const coupleRoom = buildSeatMapResponse({
      showtimeId: 'st-couple',
      roomName: 'Phòng mẫu ghế đôi',
      rowConfigs: [{ row: 'H', type: 'couple', colSpan: 2, numbers: [1, 3, 5, 7, 9] }],
      seatOverrides: { H1: 'sold' },
    });

    render(
      <SeatMap
        rows={coupleRoom.data.rows}
        seats={coupleRoom.data.seats}
        selectedSeatIds={['st-couple-H5']}
        onSelectionChange={vi.fn()}
      />,
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(document.querySelector('[data-warning="true"]')).toBeNull();
  });

  it('19. onValidationChange gọi khi kết quả đổi từ hợp lệ sang vi phạm và không gọi lại khi render cùng kết quả', () => {
    const onValidationChange = vi.fn();
    const { rows, seats } = SINGLE_GAP_SCENARIO_SEAT_MAP.data;

    const { rerender } = render(
      <SeatMap
        rows={rows}
        seats={seats}
        selectedSeatIds={['showtime-single-gap-A3', 'showtime-single-gap-A4']}
        onSelectionChange={vi.fn()}
        onValidationChange={onValidationChange}
      />,
    );
    expect(onValidationChange).toHaveBeenCalledTimes(1);
    expect(onValidationChange).toHaveBeenLastCalledWith(expect.objectContaining({ valid: true }));

    // Render lại với mảng mới nhưng cùng nội dung -> không gọi lại
    rerender(
      <SeatMap
        rows={rows}
        seats={seats}
        selectedSeatIds={['showtime-single-gap-A3', 'showtime-single-gap-A4']}
        onSelectionChange={vi.fn()}
        onValidationChange={onValidationChange}
      />,
    );
    expect(onValidationChange).toHaveBeenCalledTimes(1);

    // Đổi sang chọn A3 (vi phạm ghế lẻ) -> gọi lại với valid: false
    rerender(
      <SeatMap
        rows={rows}
        seats={seats}
        selectedSeatIds={['showtime-single-gap-A3']}
        onSelectionChange={vi.fn()}
        onValidationChange={onValidationChange}
      />,
    );
    expect(onValidationChange).toHaveBeenCalledTimes(2);
    expect(onValidationChange).toHaveBeenLastCalledWith(
      expect.objectContaining({
        valid: false,
        code: 'INVALID_SEAT_SELECTION',
      }),
    );
  });

  it('20. không truyền maxSeats thì dùng mặc định MAX_SEATS_PER_BOOKING khi gọi onLimitReached', async () => {
    const user = userEvent.setup();
    const onLimitReached = vi.fn();
    const { rows, seats } = FULL_ROOM_SEAT_MAP.data;
    const maxIds = Array.from(
      { length: MAX_SEATS_PER_BOOKING },
      (_, idx) => `showtime-full-room-B${idx + 1}`,
    );

    render(
      <SeatMap
        rows={rows}
        seats={seats}
        selectedSeatIds={maxIds}
        onSelectionChange={vi.fn()}
        onLimitReached={onLimitReached}
      />,
    );

    await user.click(getSeatButton('showtime-full-room-B9'));
    expect(onLimitReached).toHaveBeenCalledTimes(1);
    expect(onLimitReached).toHaveBeenCalledWith(MAX_SEATS_PER_BOOKING);
  });

  it('21. ghế đã sold nằm trong selectedSeatIds không gây cảnh báo ghế lẻ giả', () => {
    const { rows, seats } = FULL_ROOM_SEAT_MAP.data;
    render(
      <SeatMap
        rows={rows}
        seats={seats}
        selectedSeatIds={[
          'showtime-full-room-A1',
          'showtime-full-room-A3',
          'showtime-full-room-A4',
        ]}
        onSelectionChange={vi.fn()}
      />,
    );

    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('22. vẫn cho phép chọn ghế gây ra ghế lẻ (chỉ cảnh báo, không chặn)', async () => {
    const user = userEvent.setup();
    const onSelectionChange = vi.fn();
    const { rows, seats } = SINGLE_GAP_SCENARIO_SEAT_MAP.data;

    render(
      <SeatMap
        rows={rows}
        seats={seats}
        selectedSeatIds={[]}
        onSelectionChange={onSelectionChange}
      />,
    );

    await user.click(getSeatButton('showtime-single-gap-A3'));
    expect(onSelectionChange).toHaveBeenCalledTimes(1);
    expect(onSelectionChange).toHaveBeenCalledWith(['showtime-single-gap-A3']);
  });
});
