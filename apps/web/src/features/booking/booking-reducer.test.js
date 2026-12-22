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
      requestId: null,
      holdId: 'hold-1',
      seatIds: ['A1', 'A2'],
      expiresAt: EXPIRES_AT,
      serverOffsetMs: 0,
    },
    ...overrides,
  });
}

function run(initialState, ...actions) {
  return actions.reduce((state, action) => bookingReducer(deepFreeze(state), action), initialState);
}

function makeRequestingHoldState({ seatIds = ['A1', 'A2'], requestId = 'req-1' } = {}) {
  return run(createInitialState('st-1'), seatsSelected(seatIds), holdRequested({ requestId }));
}

describe('bookingReducer và selectors', () => {
  it('1. createInitialState tạo đúng trạng thái ban đầu mặc định và theo showtimeId/guestToken', () => {
    const initial = createInitialState();
    expect(initial).toEqual({
      showtimeId: null,
      guestToken: null,
      selectedSeatIds: [],
      hold: {
        status: 'idle',
        requestId: null,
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

    const withParams = createInitialState('st-99', 'guest-abc');
    expect(withParams.showtimeId).toBe('st-99');
    expect(withParams.guestToken).toBe('guest-abc');
  });

  it('2. seatsSelected khử trùng lặp và giữ nguyên thứ tự chọn', () => {
    const state = deepFreeze(createInitialState('st-1'));
    const next = bookingReducer(state, seatsSelected(['A3', 'A1', 'A3', 'A2', 'A1']));

    expect(next.selectedSeatIds).toEqual(['A3', 'A1', 'A2']);
    expect(selectSelectedSeatCount(next)).toBe(3);
  });

  it('3. đổi tập ghế khi hold active làm hold về idle (requestId null) và step về seats', () => {
    const state = makeActiveHoldState({ step: 'combos' });
    const next = bookingReducer(state, seatsSelected(['A1', 'A3']));

    expect(next.selectedSeatIds).toEqual(['A1', 'A3']);
    expect(next.hold.status).toBe('idle');
    expect(next.hold.requestId).toBeNull();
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

  it('5. đổi tập ghế khi hold đang requesting đưa hold về idle và xóa requestId', () => {
    const state = makeRequestingHoldState({ seatIds: ['A1'], requestId: 'req-old' });
    const next = bookingReducer(state, seatsSelected(['A1', 'A2']));

    expect(next.hold.status).toBe('idle');
    expect(next.hold.requestId).toBeNull();
  });

  it('6. holdRequested với 0 ghế hoặc thiếu requestId không làm đổi state (cùng tham chiếu)', () => {
    const empty = deepFreeze(createInitialState('st-1'));
    expect(bookingReducer(empty, holdRequested({ requestId: 'req-1' }))).toBe(empty);

    const withSeat = deepFreeze({ ...createInitialState('st-1'), selectedSeatIds: ['A1'] });
    expect(bookingReducer(withSeat, holdRequested())).toBe(withSeat);
    expect(bookingReducer(withSeat, holdRequested({ requestId: undefined }))).toBe(withSeat);
    expect(bookingReducer(withSeat, holdRequested({ requestId: null }))).toBe(withSeat);
  });

  it('7. holdRequested hợp lệ chuyển hold sang requesting, lưu requestId và xóa holdError cũ', () => {
    const state = deepFreeze({
      ...createInitialState('st-1'),
      selectedSeatIds: ['A1'],
      holdError: { code: 'SEAT_UNAVAILABLE', message: 'Ghế đã có người chọn' },
    });
    const next = bookingReducer(state, holdRequested({ requestId: 'req-42' }));

    expect(next.hold.status).toBe('requesting');
    expect(next.hold.requestId).toBe('req-42');
    expect(next.holdError).toBeNull();
  });

  it('8. holdSucceeded chuyển hold sang active, xóa requestId khi đang requesting, đúng requestId và trùng tập ghế', () => {
    const state = makeRequestingHoldState();
    const next = bookingReducer(
      state,
      holdSucceeded({
        requestId: 'req-1',
        holdId: 'hold-123',
        seatIds: ['A2', 'A1'],
        expiresAt: EXPIRES_AT,
        serverOffsetMs: 1500,
        guestToken: 'guest-token-1',
      }),
    );

    expect(next.guestToken).toBe('guest-token-1');
    expect(next.hold).toEqual({
      status: 'active',
      requestId: null,
      holdId: 'hold-123',
      seatIds: ['A2', 'A1'],
      expiresAt: EXPIRES_AT,
      serverOffsetMs: 1500,
    });
  });

  it('9. holdSucceeded bị bỏ qua (cùng tham chiếu) khi requestId lệch hoặc tập ghế đã đổi', () => {
    const state = makeRequestingHoldState();

    // Tập ghế lệch
    expect(
      bookingReducer(
        state,
        holdSucceeded({
          requestId: 'req-1',
          holdId: 'stale-hold',
          seatIds: ['A1', 'A3'],
          expiresAt: EXPIRES_AT,
        }),
      ),
    ).toBe(state);

    // requestId lệch dù tập ghế khớp
    expect(
      bookingReducer(
        state,
        holdSucceeded({
          requestId: 'req-stale',
          holdId: 'stale-hold',
          seatIds: ['A1', 'A2'],
          expiresAt: EXPIRES_AT,
        }),
      ),
    ).toBe(state);
  });

  it('10. holdSucceeded bị bỏ qua khi hold không ở trạng thái requesting', () => {
    const state = deepFreeze({
      ...createInitialState('st-1'),
      selectedSeatIds: ['A1', 'A2'],
    });
    const next = bookingReducer(
      state,
      holdSucceeded({
        requestId: 'req-1',
        holdId: 'hold-x',
        seatIds: ['A1', 'A2'],
        expiresAt: EXPIRES_AT,
      }),
    );

    expect(next).toBe(state);
  });

  it('11. holdFailed đúng requestId đưa hold về idle, step về seats, ghi lỗi và giữ selectedSeatIds', () => {
    const state = makeRequestingHoldState();
    const next = bookingReducer(
      state,
      holdFailed({
        requestId: 'req-1',
        code: 'SEAT_UNAVAILABLE',
        message: 'Ghế đã được giữ',
      }),
    );

    expect(next.hold.status).toBe('idle');
    expect(next.hold.requestId).toBeNull();
    expect(next.step).toBe('seats');
    expect(next.selectedSeatIds).toEqual(['A1', 'A2']);
    expect(next.holdError).toEqual({ code: 'SEAT_UNAVAILABLE', message: 'Ghế đã được giữ' });
  });

  it('12. holdFailed với requestId cũ bị bỏ qua (cùng tham chiếu) và yêu cầu mới vẫn thành công', () => {
    const state = makeRequestingHoldState({ requestId: 'req-new' });

    const afterStaleFail = bookingReducer(
      state,
      holdFailed({ requestId: 'req-old', code: 'SEAT_UNAVAILABLE', message: 'Lỗi cũ' }),
    );
    expect(afterStaleFail).toBe(state);

    const afterSuccess = bookingReducer(
      afterStaleFail,
      holdSucceeded({
        requestId: 'req-new',
        holdId: 'hold-new',
        seatIds: ['A1', 'A2'],
        expiresAt: EXPIRES_AT,
      }),
    );
    expect(afterSuccess.hold.status).toBe('active');
    expect(afterSuccess.hold.holdId).toBe('hold-new');
    expect(afterSuccess.hold.requestId).toBeNull();
  });

  it('13. holdReleased đưa hold về idle, step về seats và không ghi lỗi; trả cùng tham chiếu nếu đã sạch', () => {
    const initial = deepFreeze(createInitialState('st-1'));
    expect(bookingReducer(initial, holdReleased())).toBe(initial);

    const state = makeActiveHoldState({ step: 'details' });
    const next = bookingReducer(state, holdReleased());

    expect(next.hold.status).toBe('idle');
    expect(next.step).toBe('seats');
    expect(next.holdError).toBeNull();
  });

  it('14. holdExpired chỉ có hiệu lực khi hold active; khi idle trả cùng tham chiếu', () => {
    const idle = deepFreeze(createInitialState('st-1'));
    expect(bookingReducer(idle, holdExpired())).toBe(idle);

    const state = makeActiveHoldState({ step: 'combos' });
    const next = bookingReducer(state, holdExpired());

    expect(next.hold.status).toBe('idle');
    expect(next.step).toBe('seats');
    expect(next.selectedSeatIds).toEqual(['A1', 'A2']);
    expect(next.holdError?.code).toBe('HOLD_EXPIRED');
    expect(typeof next.holdError?.message).toBe('string');
  });

  it('15. guestToken được giữ xuyên suốt các hành động reset/hủy/hết hạn và ghi đè khi có token mới hợp lệ', () => {
    const req1 = makeRequestingHoldState();
    const sWithToken = bookingReducer(
      req1,
      holdSucceeded({
        requestId: 'req-1',
        holdId: 'h1',
        seatIds: ['A1', 'A2'],
        expiresAt: EXPIRES_AT,
        guestToken: 'tok-1',
      }),
    );
    expect(sWithToken.guestToken).toBe('tok-1');

    // holdReleased, holdExpired, seatsSelected làm rớt hold, bookingReset, showtimeChanged đều giữ token
    expect(bookingReducer(sWithToken, holdReleased()).guestToken).toBe('tok-1');
    expect(bookingReducer(sWithToken, holdExpired()).guestToken).toBe('tok-1');
    expect(bookingReducer(sWithToken, seatsSelected(['A1', 'A3'])).guestToken).toBe('tok-1');
    expect(bookingReducer(sWithToken, bookingReset()).guestToken).toBe('tok-1');
    expect(bookingReducer(sWithToken, showtimeChanged('st-2')).guestToken).toBe('tok-1');

    // holdFailed giữ token
    const req2 = bookingReducer(
      deepFreeze({ ...sWithToken, hold: { ...sWithToken.hold, status: 'idle', requestId: null } }),
      holdRequested({ requestId: 'req-2' }),
    );
    expect(
      bookingReducer(req2, holdFailed({ requestId: 'req-2', code: 'ERR', message: 'fail' }))
        .guestToken,
    ).toBe('tok-1');

    // Payload không có guestToken thì giữ token cũ
    const keepOld = bookingReducer(
      req2,
      holdSucceeded({
        requestId: 'req-2',
        holdId: 'h2',
        seatIds: ['A1', 'A2'],
        expiresAt: EXPIRES_AT,
      }),
    );
    expect(keepOld.guestToken).toBe('tok-1');

    // Payload có guestToken mới thì ghi đè token cũ
    const req3 = bookingReducer(
      deepFreeze({ ...keepOld, hold: { ...keepOld.hold, status: 'idle', requestId: null } }),
      holdRequested({ requestId: 'req-3' }),
    );
    const overwrite = bookingReducer(
      req3,
      holdSucceeded({
        requestId: 'req-3',
        holdId: 'h3',
        seatIds: ['A1', 'A2'],
        expiresAt: EXPIRES_AT,
        guestToken: 'tok-2',
      }),
    );
    expect(overwrite.guestToken).toBe('tok-2');
  });

  it('16. comboQuantitySet thêm/cập nhật số lượng hợp lệ, xóa khi bằng 0, bỏ qua số âm hoặc không nguyên', () => {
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

  it('17. contactChanged chỉ nhận chuỗi cho fullName, email, phone và bỏ qua khóa lạ/kiểu khác', () => {
    const state = deepFreeze(createInitialState('st-1'));
    const next = bookingReducer(
      state,
      contactChanged({
        fullName: 'Nguyễn An',
        email: 'an@example.test',
        phone: 901234567,
        isAdmin: true,
      }),
    );

    expect(next.contact).toEqual({
      fullName: 'Nguyễn An',
      email: 'an@example.test',
      phone: '',
    });
    expect('isAdmin' in next.contact).toBe(false);

    expect(bookingReducer(next, contactChanged({ unknownKey: 'x', fullName: 123 }))).toBe(next);
  });

  it('18. stepAdvanced bị chặn từ cả seats lẫn combos khi hold idle, hết hạn hoặc tập ghế lệch', () => {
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

    // Từ combos khi hold idle hoặc hết hạn cũng bị chặn
    const combosIdle = deepFreeze({ ...createInitialState('st-1'), step: 'combos' });
    expect(selectCanAdvance(combosIdle, FIVE_MIN_BEFORE_MS)).toBe(false);
    expect(bookingReducer(combosIdle, stepAdvanced({ nowMs: FIVE_MIN_BEFORE_MS }))).toBe(
      combosIdle,
    );

    const combosExpired = makeActiveHoldState({ step: 'combos' });
    expect(selectCanAdvance(combosExpired, EXPIRES_MS)).toBe(false);
    expect(bookingReducer(combosExpired, stepAdvanced({ nowMs: EXPIRES_MS }))).toBe(combosExpired);
  });

  it('19. chuyển bước hợp lệ cả hai chiều và giữ nguyên hold khi quay lại', () => {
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

  it('20. showtimeChanged đổi suất thì reset toàn bộ (giữ guestToken), cùng suất thì trả cùng tham chiếu', () => {
    const state = makeActiveHoldState({
      guestToken: 'guest-keep',
      step: 'combos',
      combos: { c1: 2 },
      contact: { fullName: 'An', email: 'an@example.test', phone: '0901234567' },
    });

    expect(bookingReducer(state, showtimeChanged('st-1'))).toBe(state);

    const switched = bookingReducer(state, showtimeChanged('st-2'));
    expect(switched).toEqual(createInitialState('st-2', 'guest-keep'));
  });

  it('21. bookingReset đưa về trạng thái ban đầu với showtimeId = null và giữ guestToken', () => {
    const state = makeActiveHoldState({
      guestToken: 'guest-keep',
      step: 'details',
      combos: { c1: 1 },
    });
    expect(bookingReducer(state, bookingReset())).toEqual(createInitialState(null, 'guest-keep'));
  });

  it('22. hành động lạ trả về chính state cũ (cùng tham chiếu)', () => {
    const state = makeActiveHoldState();
    expect(bookingReducer(state, { type: 'booking/unknownAction' })).toBe(state);
    expect(bookingReducer(state, null)).toBe(state);
    expect(BOOKING_ACTIONS.HOLD_EXPIRED).toBe('booking/holdExpired');
  });

  it('23. các selector thời gian tính đúng với serverOffsetMs khác 0 và đúng biên 0 ms', () => {
    const state = makeActiveHoldState({
      hold: {
        status: 'active',
        requestId: null,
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

  it('24. (a) chuỗi action thật: chọn lại đúng tập ghế cùng thứ tự khi đang requesting không làm rớt hold', () => {
    const requesting = run(
      createInitialState('st-1'),
      seatsSelected(['A1', 'A2']),
      holdRequested({ requestId: 1 }),
      seatsSelected(['A1', 'A2']),
    );
    expect(requesting.hold.status).toBe('requesting');
    expect(requesting.hold.requestId).toBe(1);

    const active = bookingReducer(
      requesting,
      holdSucceeded({ requestId: 1, holdId: 'h1', seatIds: ['A1', 'A2'], expiresAt: EXPIRES_AT }),
    );
    expect(active.hold.status).toBe('active');
    expect(active.hold.holdId).toBe('h1');
  });

  it('25. (b) chuỗi action thật: chọn lại đúng tập ghế khác thứ tự khi đang requesting không làm rớt hold', () => {
    const requesting = run(
      createInitialState('st-1'),
      seatsSelected(['A1', 'A2']),
      holdRequested({ requestId: 1 }),
      seatsSelected(['A2', 'A1']),
    );
    expect(requesting.hold.status).toBe('requesting');
    expect(requesting.hold.requestId).toBe(1);

    const active = bookingReducer(
      requesting,
      holdSucceeded({ requestId: 1, holdId: 'h1', seatIds: ['A1', 'A2'], expiresAt: EXPIRES_AT }),
    );
    expect(active.hold.status).toBe('active');
    expect(active.hold.holdId).toBe('h1');
  });

  it('26. (c) sau holdRequested, đổi sang tập ghế khác làm hold về idle và bỏ qua holdSucceeded cũ', () => {
    const afterChange = run(
      createInitialState('st-1'),
      seatsSelected(['A1', 'A2']),
      holdRequested({ requestId: 1 }),
      seatsSelected(['A1', 'A3']),
    );
    expect(afterChange.hold.status).toBe('idle');
    expect(afterChange.hold.requestId).toBeNull();

    const afterStaleSuccess = bookingReducer(
      afterChange,
      holdSucceeded({
        requestId: 1,
        holdId: 'h-old',
        seatIds: ['A1', 'A2'],
        expiresAt: EXPIRES_AT,
      }),
    );
    expect(afterStaleSuccess).toBe(afterChange);
  });

  it('27. (d) holdRequested lưu bản sao hold.seatIds (bằng nội dung nhưng khác tham chiếu)', () => {
    const afterSelect = run(createInitialState('st-1'), seatsSelected(['A1', 'A2']));
    const requesting = bookingReducer(deepFreeze(afterSelect), holdRequested({ requestId: 7 }));

    expect(requesting.hold.seatIds).toEqual(requesting.selectedSeatIds);
    expect(requesting.hold.seatIds).not.toBe(requesting.selectedSeatIds);
  });

  it('28. (e) re-hold từ trạng thái active: đổi sang tập ghế mới, gửi hold mới và chọn lại tập mới vẫn giữ hold', () => {
    const active = run(
      createInitialState('st-1'),
      seatsSelected(['A1', 'A2']),
      holdRequested({ requestId: 1 }),
      holdSucceeded({ requestId: 1, holdId: 'h1', seatIds: ['A1', 'A2'], expiresAt: EXPIRES_AT }),
    );
    expect(active.hold.status).toBe('active');

    const dropped = bookingReducer(active, seatsSelected(['B1', 'B2']));
    expect(dropped.hold.status).toBe('idle');

    const reHold = run(dropped, holdRequested({ requestId: 2 }), seatsSelected(['B2', 'B1']));
    expect(reHold.hold.status).toBe('requesting');
    expect(reHold.hold.requestId).toBe(2);
    expect(reHold.hold.seatIds).toEqual(['B1', 'B2']);
  });
});
