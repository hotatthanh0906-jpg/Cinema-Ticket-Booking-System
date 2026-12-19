import { describe, expect, it } from 'vitest';
import {
  HOLD_TTL_SECONDS,
  MAX_SEATS_PER_BOOKING,
  seatRules,
  validateSelection,
} from '../src/seat-rules.js';

function makeRow(row, count, overrides = {}, options = {}) {
  const { startNumber = 1, colSpan = 1, type = 'standard' } = options;
  const seats = [];
  for (let i = 0; i < count; i += 1) {
    const number = startNumber + i * colSpan;
    const id = `${row}${number}`;
    seats.push({
      id,
      row,
      number,
      colSpan,
      type,
      status: overrides[id] ?? 'available',
      price: type === 'couple' ? 190000 : 80000,
    });
  }
  return seats;
}

describe('seatRules.validateSelection', () => {
  it('xuất đúng hằng số và object seatRules', () => {
    expect(HOLD_TTL_SECONDS).toBe(600);
    expect(MAX_SEATS_PER_BOOKING).toBe(8);
    expect(seatRules.validateSelection).toBe(validateSelection);
  });

  it('1. từ chối khi không chọn ghế nào (mảng rỗng)', () => {
    const seats = makeRow('A', 10);
    const result = validateSelection(seats, []);

    expect(result.valid).toBe(false);
    expect(result.code).toBe('INVALID_SEAT_SELECTION');
  });

  it('2. chấp nhận chọn đúng 8 ghế liên tiếp hợp lệ', () => {
    const seats = makeRow('A', 10);
    const result = validateSelection(seats, ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7', 'A8']);

    expect(result.valid).toBe(true);
    expect(result.code).toBeNull();
  });

  it('3. từ chối khi chọn 9 ghế (vượt giới hạn tối đa 8 ghế)', () => {
    const seats = makeRow('A', 10);
    const result = validateSelection(seats, [
      'A1',
      'A2',
      'A3',
      'A4',
      'A5',
      'A6',
      'A7',
      'A8',
      'A9',
    ]);

    expect(result.valid).toBe(false);
    expect(result.code).toBe('INVALID_SEAT_SELECTION');
  });

  it('4. tính mỗi ghế đôi (colSpan=2) là 1 ghế khi đếm giới hạn 8 ghế', () => {
    const rowA = makeRow('A', 10);
    const rowH = makeRow('H', 5, {}, { colSpan: 2, type: 'couple' });
    const seats = [...rowA, ...rowH];

    // 7 ghế thường + 1 ghế đôi = 8 ghế -> hợp lệ
    const validResult = validateSelection(seats, [
      'A1',
      'A2',
      'A3',
      'A4',
      'A5',
      'A6',
      'A7',
      'H1',
    ]);
    expect(validResult.valid).toBe(true);

    // 7 ghế thường + 2 ghế đôi = 9 ghế -> bị từ chối
    const invalidResult = validateSelection(seats, [
      'A1',
      'A2',
      'A3',
      'A4',
      'A5',
      'A6',
      'A7',
      'H1',
      'H3',
    ]);
    expect(invalidResult.valid).toBe(false);
    expect(invalidResult.code).toBe('INVALID_SEAT_SELECTION');
  });

  it('5. từ chối khi chọn ghế A3 để lại ghế A4 lẻ (A1-A2 và A5-A10 không trống)', () => {
    const seats = makeRow('A', 10, {
      A1: 'sold',
      A2: 'sold',
      A5: 'sold',
      A6: 'sold',
      A7: 'sold',
      A8: 'sold',
      A9: 'sold',
      A10: 'sold',
    });

    const result = validateSelection(seats, ['A3']);

    expect(result.valid).toBe(false);
    expect(result.code).toBe('INVALID_SEAT_SELECTION');
    expect(result.details.some((d) => d.seatId === 'A4')).toBe(true);
  });

  it('6. chấp nhận khi chọn cả A3 và A4 để lấp đầy khoảng trống', () => {
    const seats = makeRow('A', 10, {
      A1: 'sold',
      A2: 'sold',
      A5: 'sold',
      A6: 'sold',
      A7: 'sold',
      A8: 'sold',
      A9: 'sold',
      A10: 'sold',
    });

    const result = validateSelection(seats, ['A3', 'A4']);

    expect(result.valid).toBe(true);
  });

  it('7. ghế lẻ sát tường: A3-A10 không trống, chọn A1 bị từ chối, chọn A1 và A2 hợp lệ', () => {
    const seats = makeRow('A', 10, {
      A3: 'sold',
      A4: 'sold',
      A5: 'sold',
      A6: 'sold',
      A7: 'sold',
      A8: 'sold',
      A9: 'sold',
      A10: 'sold',
    });

    const invalidResult = validateSelection(seats, ['A1']);
    expect(invalidResult.valid).toBe(false);
    expect(invalidResult.code).toBe('INVALID_SEAT_SELECTION');
    expect(invalidResult.details.some((d) => d.seatId === 'A2')).toBe(true);

    const validResult = validateSelection(seats, ['A1', 'A2']);
    expect(validResult.valid).toBe(true);

    // Hàng trống hoàn toàn, chọn A2 tạo ra A1 lẻ sát tường -> bị từ chối
    const wallLeftResult = validateSelection(makeRow('A', 10), ['A2']);
    expect(wallLeftResult.valid).toBe(false);
    expect(wallLeftResult.code).toBe('INVALID_SEAT_SELECTION');
    expect(wallLeftResult.details.some((d) => d.seatId === 'A1')).toBe(true);
  });

  it('8. ghế lẻ sát lối đi (ngắt quãng số ghế tạo thành 2 dãy)', () => {
    // Dãy trái A1..A4, lối đi (bỏ số 5), dãy phải A6..A10
    const left = makeRow('A', 4, {}, { startNumber: 1 });
    const right = makeRow('A', 5, {}, { startNumber: 6 });
    const seats = [...left, ...right];

    // Chọn A3 để lại A4 lẻ sát lối đi -> bị từ chối
    const invalidResult = validateSelection(seats, ['A3']);
    expect(invalidResult.valid).toBe(false);
    expect(invalidResult.code).toBe('INVALID_SEAT_SELECTION');
    expect(invalidResult.details.some((d) => d.seatId === 'A4')).toBe(true);

    // Chọn A3 và A4 sát lối đi -> hợp lệ
    const validResult = validateSelection(seats, ['A3', 'A4']);
    expect(validResult.valid).toBe(true);
  });

  it('9. từ chối khi tạo ghế lẻ nằm giữa ghế đã bán (sold) và ghế đang giữ (held)', () => {
    const seats = makeRow('A', 10, {
      A1: 'sold',
      A4: 'held',
    });

    // Chọn A3 -> để lại A2 lẻ giữa A1 (sold) và A3 (vừa chọn)
    const result1 = validateSelection(seats, ['A3']);
    expect(result1.valid).toBe(false);
    expect(result1.code).toBe('INVALID_SEAT_SELECTION');
    expect(result1.details.some((d) => d.seatId === 'A2')).toBe(true);

    // Trường hợp A1 sold, A2 trống, A3 trống, A4 held -> chọn A3 cũng làm A2 lẻ
    const seats2 = makeRow('A', 6, {
      A1: 'sold',
      A4: 'held',
    });
    const result2 = validateSelection(seats2, ['A3']);
    expect(result2.valid).toBe(false);
    expect(result2.code).toBe('INVALID_SEAT_SELECTION');
  });

  it('10. khoảng trống 1 ghế đã có từ trước không bị tính là lỗi', () => {
    const seats = makeRow('A', 10, {
      A1: 'sold',
      // A2 đang trống sẵn giữa A1 và A3
      A3: 'held',
    });

    const result = validateSelection(seats, ['A4', 'A5']);
    expect(result.valid).toBe(true);
  });

  it('11. chấp nhận lựa chọn lấp kín khoảng trống 1 ghế có sẵn', () => {
    const seats = makeRow('A', 10, {
      A1: 'sold',
      A3: 'sold',
    });

    const result = validateSelection(seats, ['A2']);
    expect(result.valid).toBe(true);
  });

  it('12. nhiều hàng cùng lúc: một hàng hợp lệ, một hàng vi phạm vẫn bị từ chối', () => {
    const rowA = makeRow('A', 10);
    const rowB = makeRow('B', 10, { B1: 'sold' });
    const seats = [...rowA, ...rowB];

    // Hàng A chọn A1, A2 hợp lệ; hàng B chọn B3 để lại B2 lẻ -> từ chối
    const result = validateSelection(seats, ['A1', 'A2', 'B3']);
    expect(result.valid).toBe(false);
    expect(result.code).toBe('INVALID_SEAT_SELECTION');
    expect(result.details.map((d) => d.seatId)).toEqual(['B2']);
  });

  it('13. từ chối khi chọn ghế đã bán (sold) hoặc đang được người khác giữ (held), cho phép chọn lại ghế heldByMe', () => {
    const seats = makeRow('A', 10, {
      A1: 'sold',
      A2: 'held',
      A3: 'heldByMe',
      A4: 'heldByMe',
    });

    const soldResult = validateSelection(seats, ['A1']);
    expect(soldResult.valid).toBe(false);
    expect(soldResult.code).toBe('SEAT_UNAVAILABLE');

    const heldResult = validateSelection(seats, ['A2']);
    expect(heldResult.valid).toBe(false);
    expect(heldResult.code).toBe('SEAT_UNAVAILABLE');

    // Chọn lại ghế heldByMe cùng ghế trống -> hợp lệ
    const heldByMeResult = validateSelection(seats, ['A3', 'A4', 'A5']);
    expect(heldByMeResult.valid).toBe(true);
  });

  it('14. từ chối đầu vào sai (kiểu dữ liệu sai, ghế không tồn tại, trùng mã ghế)', () => {
    const seats = makeRow('A', 5);

    const notArray = validateSelection(null, ['A1']);
    expect(notArray.valid).toBe(false);
    expect(notArray.code).toBe('VALIDATION_ERROR');

    const missingSeat = validateSelection(seats, ['Z99']);
    expect(missingSeat.valid).toBe(false);
    expect(missingSeat.code).toBe('VALIDATION_ERROR');
    expect(missingSeat.details[0].seatId).toBe('Z99');

    const duplicateSeat = validateSelection(seats, ['A1', 'A1']);
    expect(duplicateSeat.valid).toBe(false);
    expect(duplicateSeat.code).toBe('VALIDATION_ERROR');
  });

  it('15. hàng ghế đôi: H1 sold, chọn H5 để trống H3 ở giữa vẫn hợp lệ (quy ước nhóm: ghế đôi bán nguyên cặp)', () => {
    // Quy ước của nhóm: ghế đôi (colSpan=2) bán nguyên cặp nên không bị coi là ghế lẻ.
    const seats = makeRow('H', 5, { H1: 'sold' }, { colSpan: 2, type: 'couple' });
    const result = validateSelection(seats, ['H5']);

    expect(result.valid).toBe(true);
    expect(result.code).toBeNull();
  });

  it('16. ghế heldByMe không chọn lại được coi là trống khi tính ghế lẻ', () => {
    const seats = makeRow('A', 10, {
      A1: 'sold',
      A2: 'heldByMe',
    });

    const invalidResult = validateSelection(seats, ['A3']);
    expect(invalidResult.valid).toBe(false);
    expect(invalidResult.code).toBe('INVALID_SEAT_SELECTION');
    expect(invalidResult.details.some((d) => d.seatId === 'A2')).toBe(true);

    const validResult = validateSelection(seats, ['A2', 'A3']);
    expect(validResult.valid).toBe(true);
  });
});
