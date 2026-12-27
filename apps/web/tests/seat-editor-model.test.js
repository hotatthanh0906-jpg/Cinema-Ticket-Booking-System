import { describe, expect, it } from 'vitest';
import { ApiError } from '@/lib/api-error.js';
import {
  buildColumnSlots,
  buildRowCells,
  MAX_CONTIGUOUS_COLUMNS,
  MAX_SEAT_NUMBER,
  MAX_UNDO_HISTORY,
  normalizeInitialRoom,
  paintCell,
  planGridResize,
} from '@/features/admin/cinemas/seat-editor-model.js';
import {
  areLayoutsEqual,
  countSeatsByType,
  createInitialEditorState,
  formatSaveError,
  seatEditorReducer,
  serializeSeats,
  validateGridDimensions,
  validateSeatsForSave,
} from '@/features/admin/cinemas/seat-editor-validation.js';

describe('seat-editor-model', () => {
  it('preserves actual row labels, gaps, and strips server seat IDs', () => {
    const initial = normalizeInitialRoom({
      id: 'room-1',
      name: 'Phòng VIP',
      seats: [
        { id: 's-1', row: 'c', number: 4, type: 'vip', colSpan: 1 },
        { id: 's-2', row: 'A', number: 1, type: 'standard', colSpan: 1 },
        { id: 's-3', row: 'A', number: 3, type: 'standard', colSpan: 1 },
        { id: 's-4', row: 'VIP1', number: 1, type: 'couple', colSpan: 2 },
      ],
    });

    expect(initial.rows).toEqual(['A', 'C', 'VIP1']);
    expect(initial.gridCols).toBe(4);
    expect(initial.loadWarnings).toEqual([]);
    expect(initial.seats).toEqual([
      { row: 'A', number: 1, type: 'standard', colSpan: 1 },
      { row: 'A', number: 3, type: 'standard', colSpan: 1 },
      { row: 'C', number: 4, type: 'vip', colSpan: 1 },
      { row: 'VIP1', number: 1, type: 'couple', colSpan: 2 },
    ]);

    const { slots } = buildColumnSlots(initial.seats, initial.gridCols);
    expect(slots).toEqual([
      { kind: 'col', number: 1 },
      { kind: 'col', number: 2 },
      { kind: 'col', number: 3 },
      { kind: 'col', number: 4 },
    ]);

    const rowACells = buildRowCells(
      initial.seats.filter((s) => s.row === 'A'),
      slots,
    );
    expect(rowACells.map((c) => `${c.kind}:${c.colNumber}`)).toEqual([
      'seat:1',
      'aisle:2',
      'seat:3',
      'aisle:4',
    ]);
  });

  it('handles extreme high column numbers and malformed seats without giant allocation', () => {
    const initial = normalizeInitialRoom({
      id: 'room-sparse',
      name: 'Phòng dữ liệu lạ',
      seats: [
        { id: 's-1', row: 'A', number: 1, type: 'standard', colSpan: 1 },
        { id: 's-high', row: 'A', number: 1_000_000, type: 'couple', colSpan: 2 },
        { id: 's-neg', row: 'A', number: -5, type: 'standard', colSpan: 1 },
        { id: 's-overflow', row: 'A', number: MAX_SEAT_NUMBER, type: 'couple', colSpan: 2 },
        { id: 's-bad-type', row: 'B', number: 1, type: 'unknown', colSpan: 1 },
        { id: 's-nan', row: 'B', number: Number.NaN, type: 'standard', colSpan: 1 },
      ],
    });

    expect(initial.seats).toEqual([
      { row: 'A', number: 1, type: 'standard', colSpan: 1 },
      { row: 'A', number: 1_000_000, type: 'couple', colSpan: 2 },
    ]);
    expect(initial.gridCols).toBe(1);
    expect(initial.loadWarnings).toHaveLength(2);
    expect(initial.loadWarnings[0]).toMatch(/4 ghế/);
    expect(initial.loadWarnings[1]).toContain(String(MAX_CONTIGUOUS_COLUMNS));

    const { slots } = buildColumnSlots(initial.seats, initial.gridCols);
    expect(slots).toEqual([
      { kind: 'col', number: 1 },
      { kind: 'gap', from: 2, to: 999_999 },
      { kind: 'col', number: 1_000_000 },
      { kind: 'col', number: 1_000_001 },
    ]);

    const rowCells = buildRowCells(initial.seats, slots);
    expect(rowCells).toHaveLength(3);
    expect(rowCells[1]).toMatchObject({ kind: 'gap', from: 2, to: 999_999 });
    expect(rowCells[2]).toMatchObject({ kind: 'seat', colNumber: 1_000_000, colSpan: 2 });
  });

  it('paints standard, vip, couple, and aisle while preventing overlaps and boundary errors', () => {
    const base = {
      rows: ['A'],
      seats: [
        { row: 'A', number: 1, type: 'standard', colSpan: 1 },
        { row: 'A', number: 2, type: 'standard', colSpan: 1 },
        { row: 'A', number: 3, type: 'standard', colSpan: 1 },
        { row: 'A', number: 4, type: 'standard', colSpan: 1 },
      ],
      gridCols: 4,
    };

    // Paint couple on last column -> boundary error rejected
    const atBoundary = paintCell(base, 'A', 4, 'couple');
    expect(atBoundary.changed).toBe(false);
    expect(atBoundary.notice).toMatch(/thiếu ô kế tiếp/);

    // Paint couple at col 2 -> spans cols 2..3 and removes col 3 cleanly (no overlap)
    const coupleAt2 = paintCell(base, 'A', 2, 'couple');
    expect(coupleAt2.changed).toBe(true);
    expect(coupleAt2.state.seats).toEqual([
      { row: 'A', number: 1, type: 'standard', colSpan: 1 },
      { row: 'A', number: 2, type: 'couple', colSpan: 2 },
      { row: 'A', number: 4, type: 'standard', colSpan: 1 },
    ]);

    // Attempting to place couple at col 1 overlaps couple at col 2..3 -> blocked
    const overlapCouple = paintCell(coupleAt2.state, 'A', 1, 'couple');
    expect(overlapCouple.changed).toBe(false);
    expect(overlapCouple.notice).toMatch(/chồng lên ghế đôi A2/);

    // Targeting second half of couple (col 3) with standard -> blocked
    const interiorClick = paintCell(coupleAt2.state, 'A', 3, 'standard');
    expect(interiorClick.changed).toBe(false);
    expect(interiorClick.notice).toMatch(/thuộc ghế đôi A2/);

    // Converting couple at col 2 to VIP frees col 3 as aisle
    const toVip = paintCell(coupleAt2.state, 'A', 2, 'vip');
    expect(toVip.changed).toBe(true);
    expect(toVip.state.seats).toEqual([
      { row: 'A', number: 1, type: 'standard', colSpan: 1 },
      { row: 'A', number: 2, type: 'vip', colSpan: 1 },
      { row: 'A', number: 4, type: 'standard', colSpan: 1 },
    ]);

    // Idempotent VIP click does not trigger change
    expect(paintCell(toVip.state, 'A', 2, 'vip').changed).toBe(false);

    // Painting aisle removes seat; clicking empty aisle is idempotent
    const removed = paintCell(toVip.state, 'A', 2, 'aisle');
    expect(removed.changed).toBe(true);
    expect(paintCell(removed.state, 'A', 2, 'aisle').changed).toBe(false);
  });

  it('plans grid creation and resize, flagging destructive changes accurately', () => {
    const empty = { rows: [], seats: [], gridCols: 0 };
    const created = planGridResize(empty, 2, 3);
    expect(created.isDestructive).toBe(false);
    expect(created.nextState.rows).toEqual(['A', 'B']);
    expect(created.nextState.seats).toHaveLength(6);

    // Non-destructive expansion preserves custom rows ['A', 'C'] and gaps, appends 'D'
    const custom = {
      rows: ['A', 'C'],
      seats: [
        { row: 'A', number: 1, type: 'vip', colSpan: 1 },
        { row: 'C', number: 1, type: 'couple', colSpan: 2 },
      ],
      gridCols: 2,
    };
    const expanded = planGridResize(custom, 3, 3, { mode: 'resize' });
    expect(expanded.isDestructive).toBe(false);
    expect(expanded.removedSeatsCount).toBe(0);
    expect(expanded.nextState.rows).toEqual(['A', 'C', 'D']);
    expect(expanded.nextState.seats).toContainEqual({
      row: 'A',
      number: 1,
      type: 'vip',
      colSpan: 1,
    });
    expect(expanded.nextState.seats).toContainEqual({
      row: 'C',
      number: 1,
      type: 'couple',
      colSpan: 2,
    });
    expect(expanded.nextState.seats.find((s) => s.row === 'A' && s.number === 2)).toBeUndefined();

    // Shrinking cols from 2 to 1 clips couple seat C1 (spans 1..2) -> destructive!
    const clipped = planGridResize(custom, 2, 1, { mode: 'resize' });
    expect(clipped.isDestructive).toBe(true);
    expect(clipped.removedSeatsCount).toBe(1);
    expect(clipped.nextState.seats).toEqual([{ row: 'A', number: 1, type: 'vip', colSpan: 1 }]);

    // Recreate on non-empty room is always destructive
    const recreated = planGridResize(custom, 2, 2, { mode: 'recreate' });
    expect(recreated.isDestructive).toBe(true);
    expect(recreated.removedSeatsCount).toBe(2);
  });

  it('validates grid dimensions, serializes cleanly without IDs, and uses shared replaceSeatsSchema', () => {
    expect(validateGridDimensions('0', '10').valid).toBe(false);
    expect(validateGridDimensions('27', '10').valid).toBe(false);
    expect(validateGridDimensions('8', '31').valid).toBe(false);
    expect(validateGridDimensions('abc', '5').valid).toBe(false);
    expect(validateGridDimensions('8', '10')).toEqual({
      valid: true,
      rows: 8,
      cols: 10,
      error: null,
    });

    const clean = serializeSeats([
      { id: 'server-id-1', row: 'B', number: 2, type: 'vip', colSpan: 1, extra: true },
      { id: 'server-id-2', row: 'A', number: 1, type: 'couple', colSpan: 2 },
    ]);
    expect(clean).toEqual([
      { row: 'A', number: 1, type: 'couple', colSpan: 2 },
      { row: 'B', number: 2, type: 'vip', colSpan: 1 },
    ]);
    expect('id' in clean[0]).toBe(false);

    expect(areLayoutsEqual(clean, [...clean].reverse())).toBe(true);
    expect(countSeatsByType(clean)).toEqual({ total: 2, standard: 0, vip: 1, couple: 1 });

    // Shared schema rejects empty array and accepts valid clean layout
    const emptyCheck = validateSeatsForSave([]);
    expect(emptyCheck.valid).toBe(false);
    expect(emptyCheck.message).toBe('Sơ đồ phải có ít nhất một ghế.');

    const validCheck = validateSeatsForSave(clean);
    expect(validCheck.valid).toBe(true);
    expect(validCheck.seats).toEqual(clean);
  });

  it('formats 409, 422, generic, and AbortError responses accurately', () => {
    const conflict = formatSaveError(
      new ApiError({
        status: 409,
        code: 'INVALID_STATE',
        message: 'Phòng có suất đang mở bán hoặc đã bán vé.',
      }),
    );
    expect(conflict.ignored).toBe(false);
    expect(conflict.status).toBe(409);
    expect(conflict.title).toMatch(/xung đột/);
    expect(conflict.message).toBe('Phòng có suất đang mở bán hoặc đã bán vé.');

    const invalid = formatSaveError(
      new ApiError({
        status: 422,
        code: 'VALIDATION_ERROR',
        message: 'Dữ liệu sơ đồ ghế không hợp lệ.',
        details: [{ field: 'seats.0.number', message: 'Ghế chồng lên vị trí của ghế khác.' }],
      }),
    );
    expect(invalid.status).toBe(422);
    expect(invalid.details).toHaveLength(1);

    const aborted = new DOMException('Aborted', 'AbortError');
    expect(formatSaveError(aborted).ignored).toBe(true);
  });

  it('caps undo history in reducer and supports undo, discard, and mark saved', () => {
    let state = createInitialEditorState({
      rows: ['A'],
      seats: [{ row: 'A', number: 1, type: 'standard', colSpan: 1 }],
      gridCols: 1,
    });

    for (let i = 0; i < MAX_UNDO_HISTORY + 10; i += 1) {
      state = seatEditorReducer(state, {
        type: 'APPLY_DRAFT',
        nextState: {
          rows: ['A'],
          seats: [{ row: 'A', number: 1, type: i % 2 === 0 ? 'vip' : 'standard', colSpan: 1 }],
          gridCols: 1,
        },
        syncInputs: false,
      });
    }
    expect(state.undoStack).toHaveLength(MAX_UNDO_HISTORY);

    const undone = seatEditorReducer(state, { type: 'UNDO' });
    expect(undone.undoStack).toHaveLength(MAX_UNDO_HISTORY - 1);

    const discarded = seatEditorReducer(undone, { type: 'DISCARD' });
    expect(discarded.draft).toEqual(state.baseline);
    expect(discarded.undoStack).toHaveLength(0);

    const saved = seatEditorReducer(state, { type: 'MARK_SAVED', seats: state.draft.seats });
    expect(saved.baseline.seats).toEqual(state.draft.seats);
    expect(saved.undoStack).toHaveLength(0);
  });

  it('flags lossy invalid source data (inconsistent colSpan, overlaps, missing/malformed seats) while allowing valid empty [] and sparse high columns', () => {
    const validEmpty = normalizeInitialRoom({ id: 'r-empty', name: 'Phòng trống', seats: [] });
    expect(validEmpty.hasInvalidSource).toBe(false);
    expect(validEmpty.saveBlockedReason).toBeNull();
    expect(validEmpty.loadWarnings).toEqual([]);

    const missingSeats = normalizeInitialRoom({ id: 'r-missing', name: 'Phòng thiếu ghế' });
    expect(missingSeats.hasInvalidSource).toBe(true);
    expect(missingSeats.saveBlockedReason).toMatch(/thiếu hoặc sai định dạng/i);

    const malformedSeats = normalizeInitialRoom({
      id: 'r-bad-seats',
      name: 'Phòng sai kiểu',
      seats: null,
    });
    expect(malformedSeats.hasInvalidSource).toBe(true);
    expect(malformedSeats.saveBlockedReason).toMatch(/thiếu hoặc sai định dạng/i);

    const inconsistentColSpan = normalizeInitialRoom({
      id: 'r-colspan',
      name: 'Phòng sai colSpan',
      seats: [
        { id: 's-ok', row: 'A', number: 1, type: 'standard', colSpan: 1 },
        { id: 's-bad-std', row: 'A', number: 2, type: 'standard', colSpan: 2 },
        { id: 's-bad-cpl', row: 'A', number: 4, type: 'couple', colSpan: 1 },
        { id: 's-missing-span', row: 'A', number: 6, type: 'vip' },
      ],
    });
    expect(inconsistentColSpan.seats).toEqual([
      { row: 'A', number: 1, type: 'standard', colSpan: 1 },
    ]);
    expect(inconsistentColSpan.hasInvalidSource).toBe(true);
    expect(inconsistentColSpan.saveBlockedReason).toMatch(/3 ghế/);

    const overlapping = normalizeInitialRoom({
      id: 'r-overlap',
      name: 'Phòng chồng ghế',
      seats: [
        { id: 'o-1', row: 'A', number: 1, type: 'couple', colSpan: 2 },
        { id: 'o-2', row: 'A', number: 2, type: 'standard', colSpan: 1 },
      ],
    });
    expect(overlapping.hasInvalidSource).toBe(true);
    expect(overlapping.saveBlockedReason).toMatch(/1 ghế/);

    const validSparseOnly = normalizeInitialRoom({
      id: 'r-sparse-ok',
      name: 'Phòng cột lớn hợp lệ',
      seats: [
        { id: 'h-1', row: 'A', number: 1, type: 'standard', colSpan: 1 },
        { id: 'h-2', row: 'A', number: 1_000_000, type: 'vip', colSpan: 1 },
      ],
    });
    expect(validSparseOnly.hasInvalidSource).toBe(false);
    expect(validSparseOnly.saveBlockedReason).toBeNull();
    expect(validSparseOnly.displayWarnings).toHaveLength(1);
    expect(validSparseOnly.displayWarnings[0]).toContain(String(MAX_CONTIGUOUS_COLUMNS));
  });

  it('keeps stable row+column keys in buildRowCells across seat and aisle transitions', () => {
    const slots = [
      { kind: 'col', number: 1 },
      { kind: 'col', number: 2 },
    ];
    const before = buildRowCells(
      [{ row: 'A', number: 1, type: 'standard', colSpan: 1 }],
      slots,
      'A',
    );
    const after = buildRowCells([{ row: 'A', number: 2, type: 'vip', colSpan: 1 }], slots, 'A');

    expect(before.map((cell) => cell.key)).toEqual(['cell-A-1', 'cell-A-2']);
    expect(after.map((cell) => cell.key)).toEqual(['cell-A-1', 'cell-A-2']);
  });
});
