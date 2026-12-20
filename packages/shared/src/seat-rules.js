export const HOLD_TTL_SECONDS = 600;
export const MAX_SEATS_PER_BOOKING = 8;

const UNAVAILABLE_STATUSES = new Set(['sold', 'held']);

function fail(code, message, details = []) {
  return { valid: false, code, message, details };
}

function isOccupiedBefore(seat) {
  return UNAVAILABLE_STATUSES.has(seat.status);
}

/**
 * Tách một hàng ghế đã sắp xếp theo `number` thành các đoạn liên tiếp.
 * Khoảng nhảy số ghế lớn hơn `colSpan` biểu thị lối đi (aisle).
 */
function splitIntoSegments(sortedRowSeats) {
  if (sortedRowSeats.length === 0) return [];

  const segments = [[sortedRowSeats[0]]];
  for (let i = 1; i < sortedRowSeats.length; i += 1) {
    const prev = sortedRowSeats[i - 1];
    const curr = sortedRowSeats[i];
    const expectedNextNumber = prev.number + (prev.colSpan ?? 1);

    if (curr.number > expectedNextNumber) {
      segments.push([curr]);
    } else {
      segments[segments.length - 1].push(curr);
    }
  }
  return segments;
}

function findSingleSeatGapViolations(segment, selectedSet) {
  const violations = [];
  const len = segment.length;
  const before = segment.map(isOccupiedBefore);
  const after = segment.map((seat, idx) => before[idx] || selectedSet.has(seat.id));

  for (let i = 0; i < len; i += 1) {
    if (after[i]) continue;
    if ((segment[i].colSpan ?? 1) !== 1) continue;

    const leftBlockedAfter = i === 0 || after[i - 1];
    const rightBlockedAfter = i === len - 1 || after[i + 1];
    if (!leftBlockedAfter || !rightBlockedAfter) continue;

    // Khoảng trống 1 ghế đã tồn tại từ trước thì không tính là vi phạm mới.
    const leftBlockedBefore = i === 0 || before[i - 1];
    const rightBlockedBefore = i === len - 1 || before[i + 1];
    if (leftBlockedBefore && rightBlockedBefore) continue;

    violations.push(segment[i]);
  }

  return violations;
}

/**
 * Kiểm tra lựa chọn ghế theo quy tắc nghiệp vụ:
 * - Từ 1 đến 8 ghế mỗi lần (ghế đôi colSpan=2 tính là 1 ghế).
 * - Không chọn ghế đã bán (`sold`) hoặc đang được người khác giữ (`held`).
 * - Không tạo ra khoảng trống đúng 1 ghế lẻ giữa hai ghế không trống hoặc giữa tường/lối đi và ghế không trống.
 */
export function validateSelection(seatsInRoom, selectedSeatIds) {
  if (!Array.isArray(seatsInRoom) || !Array.isArray(selectedSeatIds)) {
    return fail('VALIDATION_ERROR', 'Dữ liệu ghế không hợp lệ', [
      { field: 'seatIds', message: 'Danh sách ghế không hợp lệ' },
    ]);
  }

  if (selectedSeatIds.length === 0) {
    return fail('INVALID_SEAT_SELECTION', 'Vui lòng chọn ít nhất 1 ghế', [
      { field: 'seatIds', message: 'Vui lòng chọn ít nhất 1 ghế' },
    ]);
  }

  const selectedSet = new Set(selectedSeatIds);
  if (selectedSet.size !== selectedSeatIds.length) {
    return fail('VALIDATION_ERROR', 'Danh sách ghế chứa mã ghế trùng lặp', [
      { field: 'seatIds', message: 'Danh sách ghế không được trùng lặp' },
    ]);
  }

  const seatById = new Map();
  for (const seat of seatsInRoom) {
    if (
      seat &&
      typeof seat.id === 'string' &&
      typeof seat.row === 'string' &&
      Number.isInteger(seat.number)
    ) {
      seatById.set(seat.id, seat);
    }
  }

  const missingIds = selectedSeatIds.filter((id) => !seatById.has(id));
  if (missingIds.length > 0) {
    return fail(
      'VALIDATION_ERROR',
      'Một số ghế không tồn tại trong phòng chiếu',
      missingIds.map((seatId) => ({
        field: 'seatIds',
        seatId,
        message: 'Ghế không tồn tại',
      })),
    );
  }

  if (selectedSeatIds.length > MAX_SEATS_PER_BOOKING) {
    return fail(
      'INVALID_SEAT_SELECTION',
      `Chỉ được chọn tối đa ${MAX_SEATS_PER_BOOKING} ghế mỗi lần`,
      [{ field: 'seatIds', message: `Chỉ được chọn tối đa ${MAX_SEATS_PER_BOOKING} ghế mỗi lần` }],
    );
  }

  const unavailableSeats = selectedSeatIds
    .map((id) => seatById.get(id))
    .filter((seat) => UNAVAILABLE_STATUSES.has(seat.status));

  if (unavailableSeats.length > 0) {
    return fail(
      'SEAT_UNAVAILABLE',
      'Một số ghế vừa được người khác giữ hoặc đã bán',
      unavailableSeats.map((seat) => ({
        field: 'seatIds',
        seatId: seat.id,
        message: `Ghế ${seat.row}${seat.number} không còn trống`,
      })),
    );
  }

  const seatsByRow = new Map();
  for (const seat of seatById.values()) {
    if (!seatsByRow.has(seat.row)) {
      seatsByRow.set(seat.row, []);
    }
    seatsByRow.get(seat.row).push(seat);
  }

  const violations = [];
  for (const rowSeats of seatsByRow.values()) {
    const sorted = [...rowSeats].sort((a, b) => a.number - b.number);
    const segments = splitIntoSegments(sorted);
    for (const segment of segments) {
      violations.push(...findSingleSeatGapViolations(segment, selectedSet));
    }
  }

  if (violations.length > 0) {
    return fail(
      'INVALID_SEAT_SELECTION',
      'Không được để trống 1 ghế lẻ',
      violations.map((seat) => ({
        field: 'seatIds',
        seatId: seat.id,
        message: `Không được để trống ghế ${seat.row}${seat.number}`,
      })),
    );
  }

  return { valid: true, code: null, message: null, details: [] };
}

export const seatRules = {
  validateSelection,
};
