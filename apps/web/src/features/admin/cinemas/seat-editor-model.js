export const SEAT_TOOLS = Object.freeze(['standard', 'vip', 'couple', 'aisle']);
export const DEFAULT_GRID_ROWS = 8;
export const DEFAULT_GRID_COLS = 10;
export const MIN_GRID_ROWS = 1;
export const MAX_GRID_ROWS = 26;
export const MIN_GRID_COLS = 1;
export const MAX_GRID_COLS = 30;
export const MAX_CONTIGUOUS_COLUMNS = 40;
export const MAX_SEAT_NUMBER = 2_147_483_647;
export const MAX_UNDO_HISTORY = 50;

const VALID_SEAT_TYPES = new Set(['standard', 'vip', 'couple']);
const ALPHA_ROW_PATTERN = /^[A-Z]+$/;

export function compareRowLabels(a, b) {
  if (a === b) return 0;
  const aAlpha = ALPHA_ROW_PATTERN.test(a);
  const bAlpha = ALPHA_ROW_PATTERN.test(b);
  if (aAlpha && bAlpha) {
    if (a.length !== b.length) return a.length - b.length;
    return a < b ? -1 : 1;
  }
  return a.localeCompare(b, 'vi', { numeric: true });
}

export function generateRowLabel(index) {
  let n = index;
  let label = '';
  do {
    label = String.fromCharCode(65 + (n % 26)) + label;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return label;
}

function rowLabelToAlphaIndex(label) {
  if (!ALPHA_ROW_PATTERN.test(label) || label.length > 2) return -1;
  let value = 0;
  for (let i = 0; i < label.length; i += 1) {
    value = value * 26 + (label.charCodeAt(i) - 64);
  }
  return value - 1;
}

export function nextAvailableRowLabels(existingRows, countNeeded) {
  if (countNeeded <= 0) return [];
  const used = new Set(existingRows);
  let maxIndex = -1;
  for (const row of existingRows) {
    const idx = rowLabelToAlphaIndex(row);
    if (idx > maxIndex) maxIndex = idx;
  }

  const added = [];
  let cursor = maxIndex + 1;

  while (added.length < countNeeded) {
    const candidate = generateRowLabel(cursor);
    cursor += 1;
    if (!used.has(candidate)) {
      used.add(candidate);
      added.push(candidate);
    }
  }
  return added;
}

function isValidSeatNumber(value) {
  return Number.isSafeInteger(value) && value >= 1 && value <= MAX_SEAT_NUMBER;
}

export function sortSeats(seats) {
  return [...seats].sort((a, b) => {
    const rowDiff = compareRowLabels(a.row, b.row);
    if (rowDiff !== 0) return rowDiff;
    return a.number - b.number;
  });
}

export function normalizeInitialRoom(room) {
  const hasValidSeatsArray = Array.isArray(room?.seats);
  const rawSeats = hasValidSeatsArray ? room.seats : [];
  const rowSet = new Set();
  const occupied = new Set();
  const seats = [];
  let skippedInvalid = 0;
  let maxLowColumn = 0;
  let hasSparseHighColumn = false;

  for (const item of rawSeats) {
    if (!item || typeof item !== 'object') {
      skippedInvalid += 1;
      continue;
    }

    const row = typeof item.row === 'string' ? item.row.trim().toUpperCase() : '';
    const number = item.number;
    const type = item.type;

    if (!row || !isValidSeatNumber(number) || !VALID_SEAT_TYPES.has(type)) {
      skippedInvalid += 1;
      continue;
    }

    const expectedColSpan = type === 'couple' ? 2 : 1;
    if (item.colSpan !== expectedColSpan) {
      skippedInvalid += 1;
      continue;
    }

    if (expectedColSpan === 2 && number + 1 > MAX_SEAT_NUMBER) {
      skippedInvalid += 1;
      continue;
    }

    let overlaps = false;
    for (let offset = 0; offset < expectedColSpan; offset += 1) {
      if (occupied.has(`${row}:${number + offset}`)) {
        overlaps = true;
      }
    }
    if (overlaps) {
      skippedInvalid += 1;
      continue;
    }

    for (let offset = 0; offset < expectedColSpan; offset += 1) {
      occupied.add(`${row}:${number + offset}`);
    }

    rowSet.add(row);
    seats.push({ row, number, type, colSpan: expectedColSpan });

    const endCol = number + expectedColSpan - 1;
    if (endCol <= MAX_CONTIGUOUS_COLUMNS) {
      if (endCol > maxLowColumn) maxLowColumn = endCol;
    } else {
      hasSparseHighColumn = true;
    }
  }

  const rows = Array.from(rowSet).sort(compareRowLabels);
  const loadWarnings = [];
  const displayWarnings = [];
  let saveBlockedReason = null;

  if (!hasValidSeatsArray) {
    const message =
      'Dữ liệu danh sách ghế gốc bị thiếu hoặc sai định dạng. Đã khóa chức năng lưu để tránh ghi đè mất dữ liệu.';
    loadWarnings.push(message);
    saveBlockedReason = message;
  } else if (skippedInvalid > 0) {
    loadWarnings.push(
      `Đã bỏ qua ${skippedInvalid} ghế có dữ liệu không hợp lệ hoặc chồng chéo khi tải sơ đồ.`,
    );
    saveBlockedReason = `Đã bỏ qua ${skippedInvalid} ghế có dữ liệu không hợp lệ hoặc chồng chéo khi tải sơ đồ. Đã khóa chức năng lưu để tránh ghi đè mất dữ liệu gốc.`;
  }

  if (hasSparseHighColumn) {
    const sparseWarning = `Phòng có ghế ở số cột lớn hơn ${MAX_CONTIGUOUS_COLUMNS}; trình chỉnh sửa hiển thị dạng rút gọn các khoảng trống lớn để bảo đảm hiệu năng.`;
    loadWarnings.push(sparseWarning);
    displayWarnings.push(sparseWarning);
  }

  return {
    rows,
    seats: sortSeats(seats),
    gridCols: maxLowColumn,
    loadWarnings,
    displayWarnings,
    hasInvalidSource: Boolean(saveBlockedReason),
    saveBlockedReason,
  };
}

export function buildColumnSlots(seats, gridCols = 0) {
  const highColumns = new Set();
  let maxLowCol = Math.min(Math.max(0, Math.trunc(gridCols)), MAX_CONTIGUOUS_COLUMNS);

  for (const seat of seats) {
    const span = seat.colSpan === 2 ? 2 : 1;
    for (let offset = 0; offset < span; offset += 1) {
      const col = seat.number + offset;
      if (!isValidSeatNumber(col)) continue;
      if (col <= MAX_CONTIGUOUS_COLUMNS) {
        if (col > maxLowCol) maxLowCol = col;
      } else {
        highColumns.add(col);
      }
    }
  }

  const numbers = [];
  for (let col = 1; col <= maxLowCol; col += 1) {
    numbers.push(col);
  }
  const sortedHigh = Array.from(highColumns).sort((a, b) => a - b);
  for (const col of sortedHigh) {
    numbers.push(col);
  }

  const slots = [];
  const editableColSet = new Set();

  for (let index = 0; index < numbers.length; index += 1) {
    const number = numbers[index];
    if (index > 0 && number > numbers[index - 1] + 1) {
      slots.push({ kind: 'gap', from: numbers[index - 1] + 1, to: number - 1 });
    }
    slots.push({ kind: 'col', number });
    editableColSet.add(number);
  }

  return { slots, editableColSet, contiguousCols: maxLowCol };
}

export function buildRowCells(rowSeats, columnSlots, rowLabel = '') {
  const seatByStart = new Map();
  const occupiedTail = new Set();

  for (const seat of rowSeats) {
    seatByStart.set(seat.number, seat);
    if (seat.colSpan === 2) {
      occupiedTail.add(seat.number + 1);
    }
  }

  const cells = [];

  for (let index = 0; index < columnSlots.length; index += 1) {
    const slot = columnSlots[index];
    if (slot.kind === 'gap') {
      cells.push({ kind: 'gap', key: `gap-${slot.from}-${slot.to}`, ...slot });
      continue;
    }

    if (occupiedTail.has(slot.number)) continue;

    const stableKey = rowLabel ? `cell-${rowLabel}-${slot.number}` : `cell-${slot.number}`;
    const seat = seatByStart.get(slot.number);
    if (seat) {
      const nextSlot = columnSlots[index + 1];
      const canSpanTwo =
        seat.colSpan === 2 && nextSlot?.kind === 'col' && nextSlot.number === slot.number + 1;
      cells.push({
        kind: 'seat',
        key: stableKey,
        colNumber: seat.number,
        colSpan: canSpanTwo ? 2 : 1,
        seat,
      });
      continue;
    }

    cells.push({
      kind: 'aisle',
      key: stableKey,
      colNumber: slot.number,
      colSpan: 1,
    });
  }

  return cells;
}

function findSeatCovering(rowSeats, colNumber) {
  return rowSeats.find(
    (seat) => colNumber >= seat.number && colNumber < seat.number + seat.colSpan,
  );
}

export function paintCell(state, rowLabel, colNumber, tool) {
  if (
    !SEAT_TOOLS.includes(tool) ||
    !state.rows.includes(rowLabel) ||
    !isValidSeatNumber(colNumber)
  ) {
    return { state, changed: false, notice: null };
  }

  const { slots, editableColSet } = buildColumnSlots(state.seats, state.gridCols);
  if (!editableColSet.has(colNumber)) {
    return { state, changed: false, notice: null };
  }

  const rowSeats = state.seats.filter((seat) => seat.row === rowLabel);
  const target = findSeatCovering(rowSeats, colNumber);

  if (tool === 'aisle') {
    if (!target) return { state, changed: false, notice: null };
    const nextSeats = state.seats.filter(
      (seat) => !(seat.row === target.row && seat.number === target.number),
    );
    return { state: { ...state, seats: nextSeats }, changed: true, notice: null };
  }

  if (target && target.number !== colNumber) {
    return {
      state,
      changed: false,
      notice: `Ô ${rowLabel}${colNumber} đang thuộc ghế đôi ${rowLabel}${target.number}. Hãy xóa ghế đôi trước khi đổi.`,
    };
  }

  if (tool === 'standard' || tool === 'vip') {
    if (target && target.type === tool && target.colSpan === 1) {
      return { state, changed: false, notice: null };
    }
    const withoutTarget = state.seats.filter(
      (seat) => !(seat.row === rowLabel && seat.number === colNumber),
    );
    const nextSeats = sortSeats([
      ...withoutTarget,
      { row: rowLabel, number: colNumber, type: tool, colSpan: 1 },
    ]);
    return { state: { ...state, seats: nextSeats }, changed: true, notice: null };
  }

  if (target && target.type === 'couple' && target.colSpan === 2) {
    return { state, changed: false, notice: null };
  }

  const nextCol = colNumber + 1;
  const colIndex = slots.findIndex((slot) => slot.kind === 'col' && slot.number === colNumber);
  const nextSlot = colIndex >= 0 ? slots[colIndex + 1] : null;
  const hasAdjacentCol =
    isValidSeatNumber(nextCol) && nextSlot?.kind === 'col' && nextSlot.number === nextCol;

  if (!hasAdjacentCol) {
    return {
      state,
      changed: false,
      notice: `Không thể đặt ghế đôi tại ${rowLabel}${colNumber} vì thiếu ô kế tiếp trong giới hạn hàng.`,
    };
  }

  const nextTarget = findSeatCovering(rowSeats, nextCol);
  if (nextTarget && nextTarget.colSpan === 2) {
    return {
      state,
      changed: false,
      notice: `Không thể đặt ghế đôi tại ${rowLabel}${colNumber} vì chồng lên ghế đôi ${rowLabel}${nextTarget.number}. Hãy xóa ${rowLabel}${nextTarget.number} trước.`,
    };
  }

  const withoutCovered = state.seats.filter(
    (seat) => !(seat.row === rowLabel && (seat.number === colNumber || seat.number === nextCol)),
  );
  const nextSeats = sortSeats([
    ...withoutCovered,
    { row: rowLabel, number: colNumber, type: 'couple', colSpan: 2 },
  ]);
  return { state: { ...state, seats: nextSeats }, changed: true, notice: null };
}

export function planGridResize(state, targetRows, targetCols, { mode = 'resize' } = {}) {
  const shouldRecreate = mode === 'recreate' || state.seats.length === 0;

  if (shouldRecreate) {
    const rows = Array.from({ length: targetRows }, (_, index) => generateRowLabel(index));
    const seats = [];
    for (const row of rows) {
      for (let col = 1; col <= targetCols; col += 1) {
        seats.push({ row, number: col, type: 'standard', colSpan: 1 });
      }
    }
    return {
      nextState: { rows, seats, gridCols: targetCols },
      removedSeatsCount: state.seats.length,
      isDestructive: state.seats.length > 0,
    };
  }

  const keptRows = state.rows.slice(0, targetRows);
  const addedRows = nextAvailableRowLabels(keptRows, targetRows - keptRows.length);
  const nextRows = [...keptRows, ...addedRows];
  const keptRowSet = new Set(keptRows);

  const keptSeats = state.seats.filter(
    (seat) =>
      keptRowSet.has(seat.row) && seat.number >= 1 && seat.number + seat.colSpan - 1 <= targetCols,
  );
  const removedSeatsCount = state.seats.length - keptSeats.length;

  const { contiguousCols } = buildColumnSlots(state.seats, state.gridCols);
  const nextSeats = [...keptSeats];

  if (targetCols > contiguousCols) {
    for (const row of keptRows) {
      for (let col = contiguousCols + 1; col <= targetCols; col += 1) {
        nextSeats.push({ row, number: col, type: 'standard', colSpan: 1 });
      }
    }
  }

  for (const row of addedRows) {
    for (let col = 1; col <= targetCols; col += 1) {
      nextSeats.push({ row, number: col, type: 'standard', colSpan: 1 });
    }
  }

  return {
    nextState: { rows: nextRows, seats: sortSeats(nextSeats), gridCols: targetCols },
    removedSeatsCount,
    isDestructive: removedSeatsCount > 0,
  };
}
