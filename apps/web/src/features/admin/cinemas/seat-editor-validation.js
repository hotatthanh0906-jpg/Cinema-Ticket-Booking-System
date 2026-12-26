import { replaceSeatsSchema } from '../../../../../../packages/shared/src/catalog/schema.js';
import {
  DEFAULT_GRID_COLS,
  DEFAULT_GRID_ROWS,
  MAX_GRID_COLS,
  MAX_GRID_ROWS,
  MAX_UNDO_HISTORY,
  MIN_GRID_COLS,
  MIN_GRID_ROWS,
  sortSeats,
} from './seat-editor-model.js';

const INTEGER_INPUT_PATTERN = /^\d+$/;

export function validateGridDimensions(rawRows, rawCols) {
  const rowText = String(rawRows ?? '').trim();
  const colText = String(rawCols ?? '').trim();

  if (!INTEGER_INPUT_PATTERN.test(rowText) || !INTEGER_INPUT_PATTERN.test(colText)) {
    return {
      valid: false,
      rows: null,
      cols: null,
      error: 'Số hàng và số cột phải là số nguyên dương.',
    };
  }

  const rows = Number(rowText);
  const cols = Number(colText);

  if (rows < MIN_GRID_ROWS || rows > MAX_GRID_ROWS) {
    return {
      valid: false,
      rows: null,
      cols: null,
      error: `Số hàng phải nằm trong khoảng từ ${MIN_GRID_ROWS} đến ${MAX_GRID_ROWS}.`,
    };
  }

  if (cols < MIN_GRID_COLS || cols > MAX_GRID_COLS) {
    return {
      valid: false,
      rows: null,
      cols: null,
      error: `Số cột phải nằm trong khoảng từ ${MIN_GRID_COLS} đến ${MAX_GRID_COLS}.`,
    };
  }

  return { valid: true, rows, cols, error: null };
}

export function serializeSeats(seats) {
  return sortSeats(seats).map(({ row, number, type, colSpan }) => ({
    row,
    number,
    type,
    colSpan,
  }));
}

export function areLayoutsEqual(seatsA, seatsB) {
  const a = serializeSeats(seatsA);
  const b = serializeSeats(seatsB);
  if (a.length !== b.length) return false;
  for (let index = 0; index < a.length; index += 1) {
    if (
      a[index].row !== b[index].row ||
      a[index].number !== b[index].number ||
      a[index].type !== b[index].type ||
      a[index].colSpan !== b[index].colSpan
    ) {
      return false;
    }
  }
  return true;
}

export function countSeatsByType(seats) {
  let standard = 0;
  let vip = 0;
  let couple = 0;
  for (const seat of seats) {
    if (seat.type === 'standard') standard += 1;
    else if (seat.type === 'vip') vip += 1;
    else if (seat.type === 'couple') couple += 1;
  }
  return { total: standard + vip + couple, standard, vip, couple };
}

export function validateSeatsForSave(seats) {
  const payload = serializeSeats(seats);
  const result = replaceSeatsSchema.safeParse({ seats: payload });
  if (result.success) {
    return { valid: true, seats: result.data.seats, message: null, details: [] };
  }

  const seen = new Set();
  const details = [];
  for (const issue of result.error.issues) {
    const field = issue.path.join('.');
    const key = `${field}:${issue.message}`;
    if (!seen.has(key)) {
      seen.add(key);
      details.push({ field, message: issue.message });
    }
  }

  return {
    valid: false,
    seats: null,
    message: details[0]?.message ?? 'Sơ đồ ghế chưa hợp lệ. Vui lòng kiểm tra lại.',
    details,
  };
}

export function formatSaveError(error) {
  if (error?.name === 'AbortError') {
    return { ignored: true, status: 0, title: '', message: '', details: [] };
  }

  const status = Number.isInteger(error?.status) ? error.status : 0;
  const rawMessage =
    typeof error?.message === 'string' && error.message.trim() !== ''
      ? error.message.trim()
      : 'Không thể lưu sơ đồ ghế. Vui lòng thử lại.';

  const details = Array.isArray(error?.details)
    ? error.details
        .filter((item) => typeof item?.message === 'string' && item.message.trim() !== '')
        .map((item) => ({
          field: typeof item.field === 'string' ? item.field : '',
          message: item.message.trim(),
        }))
    : [];

  let title = 'Không thể lưu sơ đồ ghế';
  if (status === 409) {
    title = 'Không thể cập nhật sơ đồ ghế (xung đột trạng thái)';
  } else if (status === 422) {
    title = 'Dữ liệu sơ đồ ghế không hợp lệ';
  }

  return { ignored: false, status, title, message: rawMessage, details };
}

function toGridInputs(layout) {
  return {
    rowsInput: String(
      layout.rows.length > 0 ? Math.min(layout.rows.length, MAX_GRID_ROWS) : DEFAULT_GRID_ROWS,
    ),
    colsInput: String(
      layout.gridCols > 0 ? Math.min(layout.gridCols, MAX_GRID_COLS) : DEFAULT_GRID_COLS,
    ),
  };
}

export function createInitialEditorState(initial) {
  const snapshot = { rows: initial.rows, seats: initial.seats, gridCols: initial.gridCols };
  return {
    baseline: snapshot,
    draft: snapshot,
    undoStack: [],
    ...toGridInputs(snapshot),
  };
}

export function seatEditorReducer(state, action) {
  switch (action.type) {
    case 'APPLY_DRAFT': {
      const nextUndo = [...state.undoStack.slice(-(MAX_UNDO_HISTORY - 1)), state.draft];
      return {
        ...state,
        draft: action.nextState,
        undoStack: nextUndo,
        ...(action.syncInputs ? toGridInputs(action.nextState) : {}),
      };
    }
    case 'UNDO': {
      if (state.undoStack.length === 0) return state;
      const previous = state.undoStack[state.undoStack.length - 1];
      return {
        ...state,
        draft: previous,
        undoStack: state.undoStack.slice(0, -1),
        ...toGridInputs(previous),
      };
    }
    case 'DISCARD':
      return {
        ...state,
        draft: state.baseline,
        undoStack: [],
        ...toGridInputs(state.baseline),
      };
    case 'MARK_SAVED': {
      const saved = { ...state.draft, seats: action.seats };
      return {
        ...state,
        baseline: saved,
        draft: saved,
        undoStack: [],
      };
    }
    case 'SET_ROWS_INPUT':
      return { ...state, rowsInput: action.value };
    case 'SET_COLS_INPUT':
      return { ...state, colsInput: action.value };
    default:
      return state;
  }
}
