import { describe, expect, it } from 'vitest';
import {
  BOOKING_ACTIONS,
  bookingReducer,
  bookingReset,
  comboQuantitySet,
  contactChanged,
  createInitialState,
  holdExpired,
  holdFailed,
  holdReleased,
  holdRequested,
  holdSucceeded,
  seatsSelected,
  selectCanAdvance,
  selectComboLines,
  selectHoldRemainingMs,
  selectIsHoldExpired,
  selectSelectedSeatCount,
  showtimeChanged,
  stepAdvanced,
  stepReturned,
} from './booking-reducer.js';

const EXPIRES_AT = '2026-12-20T12:40:00Z';
const EXPIRES_MS = Date.parse(EXPIRES_AT);
const FIVE_MIN_BEFORE_MS = EXPIRES_MS - 5 * 60 * 1000;

function deepFreeze(obj) {
  if (obj && typeof obj === 'object' && !Object.isFrozen(obj)) {
    Object.freeze(obj);
    for (const value of Object.values(obj)) {
      deepFreeze(value);
    }
  }
  return obj;
}

function makeActiveHoldState(overrides = {}) {
  return deepFreeze({
    ...createInitialState('st-1'),
    selectedSeatIds: ['A1', 'A2'],
    hold: {
      status: 'active',
      holdId: 'hold-1',
      seatIds: ['A1', 'A2'],
      expiresAt: EXPIRES_AT,
      serverOffsetMs: 0,
    },
    ...overrides,
  });
}

describe('bookingReducer và selectors', () => {
  it('1. createInitialState tạo đúng trạng thái ban đầu mặc định và theo showtimeId', () => {
    const initial = createInitialState();
    expect(initial).toEqual({
      showtimeId: null,
      selectedSeatIds: [],
      hold: {
        status: 'idle',
        holdId: null,
        seatIds: [],
        expiresAt: null,
        serverOffsetMs: 0,
      },
      holdError: null,
      combos: {},
      contact: { fullName: '', email: '', phone: '' },
      step: 'seats',
    });

    expect(createInitialState('st-99').showtimeId).toBe('st-99');
  });

  it('2. seatsSelected khử trùng lặp và giữ nguyên thứ tự chọn', () => {
    const state = deepFreeze(createInitialState('st-1'));
    const next = bookingReducer(state, seatsSelected(['A3', 'A1', 'A3', 'A2', 'A1']));

    expect(next.selectedSeatIds).toEqual(['A3', 'A1', 'A2']);
    expect(selectSelectedSeatCount(next)).toBe(3);
  });

  it('3. đổi tập ghế khi hold active làm hold về idle và step về seats', () => {
    const state = makeActiveHoldState({ step: 'combos' });
    const next = bookingReducer(state, seatsSelected(['A1', 'A3']));

    expect(next.selectedSeatIds).toEqual(['A1', 'A3']);
    expect(next.hold.status).toBe('idle');
    expect(next.hold.holdId).toBeNull();
    expect(next.hold.expiresAt).toBeNull();
    expect(next.step).toBe('seats');
  });

  it('4. chọn tập ghế giống hold.seatIds (khác thứ tự) thì giữ nguyên hold', () => {
    const state = makeActiveHoldState({ step: 'combos' });
    const next = bookingReducer(state, seatsSelected(['A2', 'A1']));

    expect(next.selectedSeatIds).toEqual(['A2', 'A1']);
    expect(next.hold).toBe(state.hold);
    expect(next.step).toBe('combos');
  });

  it('5. đổi tập ghế khi hold đang requesting cũng đưa hold về idle', () => {
    const state = deepFreeze({
      ...createInitialState('st-1'),
      selectedSeatIds: ['A1'],
      hold: {
        status: 'requesting',
        holdId: null,
        seatIds: ['A1'],
        expiresAt: null,
        serverOffsetMs: 0,
      },
    });
    const next = bookingReducer(state, seatsSelected(['A1', 'A2']));

    expect(next.hold.status).toBe('idle');
  });

  it('6. holdRequested với 0 ghế không làm đổi state (cùng tham chiếu)', () => {
    const state = deepFreeze(createInitialState('st-1'));
    const next = bookingReducer(state, holdRequested());

    expect(next).toBe(state);
  });

  it('7. holdRequested khi đã chọn ghế chuyển hold sang requesting và xóa holdError cũ', () => {
    const state = deepFreeze({
      ...createInitialState('st-1'),
      selectedSeatIds: ['A1'],
      holdError: { code: 'SEAT_UNAVAILABLE', message: 'Ghế đã có người chọn' },
    });
    const next = bookingReducer(state, holdRequested());

    expect(next.hold.status).toBe('requesting');
    expect(next.holdError).toBeNull();
  });

  it('8. holdSucceeded chuyển hold sang active khi đang requesting và trùng tập ghế', () => {
    const state = deepFreeze({
      ...createInitialState('st-1'),
      selectedSeatIds: ['A1', 'A2'],
      hold: {
        status: 'requesting',
        holdId: null,
        seatIds: ['A1', 'A2'],
        expiresAt: null,
        serverOffsetMs: 0,
      },
    });
    const next = bookingReducer(
      state,
      holdSucceeded({
        holdId: 'hold-123',
        seatIds: ['A2', 'A1'],
        expiresAt: EXPIRES_AT,
        serverOffsetMs: 1500,
      }),
    );

    expect(next.hold).toEqual({
      status: 'active',
      holdId: 'hold-123',
      seatIds: ['A2', 'A1'],
      expiresAt: EXPIRES_AT,
      serverOffsetMs: 1500,
    });
  });

  it('9. holdSucceeded bị bỏ qua (cùng tham chiếu) khi tập ghế đã đổi (phản hồi cũ)', () => {
    const state = deepFreeze({
      ...createInitialState('st-1'),
      selectedSeatIds: ['A1', 'A3'],
      hold: {
        status: 'requesting',
        holdId: null,
        seatIds: ['A1', 'A3'],
        expiresAt: null,
        serverOffsetMs: 0,
      },
    });
    const next = bookingReducer(
      state,
      holdSucceeded({ holdId: 'stale-hold', seatIds: ['A1', 'A2'], expiresAt: EXPIRES_AT }),
    );

    expect(next).toBe(state);
  });

  it('10. holdSucceeded bị bỏ qua khi hold không ở trạng thái requesting', () => {
    const state = deepFreeze({
      ...createInitialState('st-1'),
      selectedSeatIds: ['A1', 'A2'],
    });
    const next = bookingReducer(
      state,
      holdSucceeded({ holdId: 'hold-x', seatIds: ['A1', 'A2'], expiresAt: EXPIRES_AT }),
    );

    expect(next).toBe(state);
  });

  it('11. holdFailed đưa hold về idle, step về seats, ghi lỗi và giữ selectedSeatIds', () => {
    const state = makeActiveHoldState({ step: 'combos' });
    const next = bookingReducer(
      state,
      holdFailed({ code: 'SEAT_UNAVAILABLE', message: 'Ghế đã được giữ' }),
    );

    expect(next.hold.status).toBe('idle');
    expect(next.step).toBe('seats');
    expect(next.selectedSeatIds).toEqual(['A1', 'A2']);
    expect(next.holdError).toEqual({ code: 'SEAT_UNAVAILABLE', message: 'Ghế đã được giữ' });
  });

  it('12. holdReleased đưa hold về idle, step về seats và không ghi lỗi', () => {
    const state = makeActiveHoldState({ step: 'details' });
    const next = bookingReducer(state, holdReleased());

    expect(next.hold.status).toBe('idle');
    expect(next.step).toBe('seats');
    expect(next.holdError).toBeNull();
  });

  it('13. holdExpired đưa hold về idle, step về seats, ghi mã HOLD_EXPIRED và giữ selectedSeatIds', () => {
    const state = makeActiveHoldState({ step: 'combos' });
    const next = bookingReducer(state, holdExpired());

    expect(next.hold.status).toBe('idle');
    expect(next.step).toBe('seats');
    expect(next.selectedSeatIds).toEqual(['A1', 'A2']);
    expect(next.holdError?.code).toBe('HOLD_EXPIRED');
    expect(typeof next.holdError?.message).toBe('string');
  });

  it('14. comboQuantitySet thêm/cập nhật số lượng hợp lệ, xóa khi bằng 0, bỏ qua số âm hoặc không nguyên', () => {
    const s0 = deepFreeze(createInitialState('st-1'));
    const s1 = bookingReducer(s0, comboQuantitySet({ comboId: 'c2', quantity: 2 }));
    const s2 = bookingReducer(s1, comboQuantitySet({ comboId: 'c1', quantity: 5 }));
    expect(selectComboLines(s2)).toEqual([
      { comboId: 'c1', quantity: 5 },
      { comboId: 'c2', quantity: 2 },
    ]);

    const s3 = bookingReducer(s2, comboQuantitySet({ comboId: 'c2', quantity: 0 }));
    expect(s3.combos).toEqual({ c1: 5 });

    expect(bookingReducer(s3, comboQuantitySet({ comboId: 'c1', quantity: -1 }))).toBe(s3);
    expect(bookingReducer(s3, comboQuantitySet({ comboId: 'c1', quantity: 1.5 }))).toBe(s3);
  });

  it('15. contactChanged gộp nông chỉ nhận fullName, email, phone và bỏ qua khóa lạ', () => {
    const state = deepFreeze(createInitialState('st-1'));
    const next = bookingReducer(
      state,
      contactChanged({ fullName: 'Nguyễn An', email: 'an@example.test', isAdmin: true }),
    );

    expect(next.contact).toEqual({
      fullName: 'Nguyễn An',
      email: 'an@example.test',
      phone: '',
    });
    expect('isAdmin' in next.contact).toBe(false);

    const unchanged = bookingReducer(next, contactChanged({ unknownKey: 'x' }));
    expect(unchanged).toBe(next);
  });

  it('16. stepAdvanced bị chặn khi chưa có hold, hold hết hạn hoặc tập ghế lệch', () => {
    const noHold = deepFreeze({ ...createInitialState('st-1'), selectedSeatIds: ['A1'] });
    expect(selectCanAdvance(noHold, FIVE_MIN_BEFORE_MS)).toBe(false);
    expect(bookingReducer(noHold, stepAdvanced({ nowMs: FIVE_MIN_BEFORE_MS }))).toBe(noHold);

    const expiredHold = makeActiveHoldState();
    expect(selectCanAdvance(expiredHold, EXPIRES_MS)).toBe(false);
    expect(bookingReducer(expiredHold, stepAdvanced({ nowMs: EXPIRES_MS }))).toBe(expiredHold);

    const mismatchedHold = makeActiveHoldState({ selectedSeatIds: ['A1', 'A3'] });
    expect(selectCanAdvance(mismatchedHold, FIVE_MIN_BEFORE_MS)).toBe(false);
    expect(bookingReducer(mismatchedHold, stepAdvanced({ nowMs: FIVE_MIN_BEFORE_MS }))).toBe(
      mismatchedHold,
    );
  });

  it('17. chuyển bước hợp lệ cả hai chiều và giữ nguyên hold khi quay lại', () => {
    const sSeats = makeActiveHoldState();
    const sCombos = bookingReducer(sSeats, stepAdvanced({ nowMs: FIVE_MIN_BEFORE_MS }));
    expect(sCombos.step).toBe('combos');

    const sDetails = bookingReducer(sCombos, stepAdvanced({ nowMs: FIVE_MIN_BEFORE_MS }));
    expect(sDetails.step).toBe('details');
    // Không có bước sau details
    expect(bookingReducer(sDetails, stepAdvanced({ nowMs: FIVE_MIN_BEFORE_MS }))).toBe(sDetails);

    const backToCombos = bookingReducer(sDetails, stepReturned());
    expect(backToCombos.step).toBe('combos');
    expect(backToCombos.hold).toBe(sSeats.hold);

    const backToSeats = bookingReducer(backToCombos, stepReturned());
    expect(backToSeats.step).toBe('seats');
    // Không có bước trước seats
    expect(bookingReducer(backToSeats, stepReturned())).toBe(backToSeats);
  });

  it('18. showtimeChanged đổi suất thì reset toàn bộ, cùng suất thì trả cùng tham chiếu', () => {
    const state = makeActiveHoldState({
      step: 'combos',
      combos: { c1: 2 },
      contact: { fullName: 'An', email: 'an@example.test', phone: '0901234567' },
    });

    expect(bookingReducer(state, showtimeChanged('st-1'))).toBe(state);

    const switched = bookingReducer(state, showtimeChanged('st-2'));
    expect(switched).toEqual(createInitialState('st-2'));
  });

  it('19. bookingReset đưa về trạng thái ban đầu với showtimeId = null', () => {
    const state = makeActiveHoldState({ step: 'details', combos: { c1: 1 } });
    expect(bookingReducer(state, bookingReset())).toEqual(createInitialState(null));
  });

  it('20. hành động lạ trả về chính state cũ (cùng tham chiếu)', () => {
    const state = makeActiveHoldState();
    expect(bookingReducer(state, { type: 'booking/unknownAction' })).toBe(state);
    expect(bookingReducer(state, null)).toBe(state);
    expect(BOOKING_ACTIONS.HOLD_EXPIRED).toBe('booking/holdExpired');
  });

  it('21. các selector thời gian tính đúng với serverOffsetMs khác 0 và đúng biên 0 ms', () => {
    const state = makeActiveHoldState({
      hold: {
        status: 'active',
        holdId: 'hold-1',
        seatIds: ['A1', 'A2'],
        expiresAt: EXPIRES_AT,
        serverOffsetMs: 2000,
      },
    });

    expect(selectHoldRemainingMs(state, EXPIRES_MS - 5000)).toBe(3000);
    expect(selectIsHoldExpired(state, EXPIRES_MS - 5000)).toBe(false);

    // Đúng biên 0 ms (client + serverOffsetMs === expiresAt)
    expect(selectHoldRemainingMs(state, EXPIRES_MS - 2000)).toBe(0);
    expect(selectIsHoldExpired(state, EXPIRES_MS - 2000)).toBe(true);

    // Quá hạn không trả số âm
    expect(selectHoldRemainingMs(state, EXPIRES_MS + 5000)).toBe(0);
    expect(selectIsHoldExpired(state, EXPIRES_MS + 5000)).toBe(true);

    // Hold không active -> remaining = 0, isExpired = false
    const idle = createInitialState('st-1');
    expect(selectHoldRemainingMs(idle, FIVE_MIN_BEFORE_MS)).toBe(0);
    expect(selectIsHoldExpired(idle, FIVE_MIN_BEFORE_MS)).toBe(false);
  });
});
