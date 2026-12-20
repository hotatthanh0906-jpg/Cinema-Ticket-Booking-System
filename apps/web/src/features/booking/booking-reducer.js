/**
 * @typedef {'idle' | 'requesting' | 'active'} HoldStatus
 * @typedef {'seats' | 'combos' | 'details'} BookingStep
 *
 * @typedef {Object} HoldState
 * @property {HoldStatus} status
 * @property {string | null} holdId
 * @property {string[]} seatIds
 * @property {string | null} expiresAt
 * @property {number} serverOffsetMs
 *
 * @typedef {Object} HoldError
 * @property {string} code
 * @property {string} message
 *
 * @typedef {Object} ContactState
 * @property {string} fullName
 * @property {string} email
 * @property {string} phone
 *
 * @typedef {Object} BookingState
 * @property {string | null} showtimeId
 * @property {string[]} selectedSeatIds
 * @property {HoldState} hold
 * @property {HoldError | null} holdError
 * @property {Record<string, number>} combos
 * @property {ContactState} contact
 * @property {BookingStep} step
 */

export const BOOKING_ACTIONS = Object.freeze({
  SHOWTIME_CHANGED: 'booking/showtimeChanged',
  SEATS_SELECTED: 'booking/seatsSelected',
  HOLD_REQUESTED: 'booking/holdRequested',
  HOLD_SUCCEEDED: 'booking/holdSucceeded',
  HOLD_FAILED: 'booking/holdFailed',
  HOLD_RELEASED: 'booking/holdReleased',
  HOLD_EXPIRED: 'booking/holdExpired',
  COMBO_QUANTITY_SET: 'booking/comboQuantitySet',
  CONTACT_CHANGED: 'booking/contactChanged',
  STEP_ADVANCED: 'booking/stepAdvanced',
  STEP_RETURNED: 'booking/stepReturned',
  BOOKING_RESET: 'booking/bookingReset',
});

const ALLOWED_CONTACT_KEYS = ['fullName', 'email', 'phone'];
const NEXT_STEP = { seats: 'combos', combos: 'details' };
const PREV_STEP = { details: 'combos', combos: 'seats' };

const IDLE_HOLD = Object.freeze({
  status: 'idle',
  holdId: null,
  seatIds: [],
  expiresAt: null,
  serverOffsetMs: 0,
});

function createIdleHold() {
  return { ...IDLE_HOLD, seatIds: [] };
}

function dedupeIds(ids) {
  const seen = new Set();
  const result = [];
  for (const id of ids) {
    if (!seen.has(id)) {
      seen.add(id);
      result.push(id);
    }
  }
  return result;
}

function areArraysEqual(a, b) {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    if (a[i] !== b[i]) return false;
  }
  return true;
}

function areSameSeatSets(a, b) {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  if (setA.size !== b.length) return false;
  for (const id of b) {
    if (!setA.has(id)) return false;
  }
  return true;
}

/** @returns {BookingState} */
export function createInitialState(showtimeId = null) {
  return {
    showtimeId,
    selectedSeatIds: [],
    hold: createIdleHold(),
    holdError: null,
    combos: {},
    contact: {
      fullName: '',
      email: '',
      phone: '',
    },
    step: 'seats',
  };
}

// Action creators
export const showtimeChanged = (showtimeId) => ({
  type: BOOKING_ACTIONS.SHOWTIME_CHANGED,
  payload: showtimeId,
});
export const seatsSelected = (seatIds) => ({
  type: BOOKING_ACTIONS.SEATS_SELECTED,
  payload: seatIds,
});
export const holdRequested = () => ({ type: BOOKING_ACTIONS.HOLD_REQUESTED });
export const holdSucceeded = ({ holdId, seatIds, expiresAt, serverOffsetMs = 0 }) => ({
  type: BOOKING_ACTIONS.HOLD_SUCCEEDED,
  payload: { holdId, seatIds, expiresAt, serverOffsetMs },
});
export const holdFailed = ({ code, message }) => ({
  type: BOOKING_ACTIONS.HOLD_FAILED,
  payload: { code, message },
});
export const holdReleased = () => ({ type: BOOKING_ACTIONS.HOLD_RELEASED });
export const holdExpired = () => ({ type: BOOKING_ACTIONS.HOLD_EXPIRED });
export const comboQuantitySet = ({ comboId, quantity }) => ({
  type: BOOKING_ACTIONS.COMBO_QUANTITY_SET,
  payload: { comboId, quantity },
});
export const contactChanged = (partial) => ({
  type: BOOKING_ACTIONS.CONTACT_CHANGED,
  payload: partial,
});
export const stepAdvanced = ({ nowMs }) => ({
  type: BOOKING_ACTIONS.STEP_ADVANCED,
  payload: { nowMs },
});
export const stepReturned = () => ({ type: BOOKING_ACTIONS.STEP_RETURNED });
export const bookingReset = () => ({ type: BOOKING_ACTIONS.BOOKING_RESET });

// Selectors
export function selectHoldRemainingMs(state, nowMs) {
  if (state.hold.status !== 'active' || !state.hold.expiresAt) {
    return 0;
  }
  const expiresMs = Date.parse(state.hold.expiresAt);
  if (!Number.isFinite(expiresMs) || !Number.isFinite(nowMs)) {
    return 0;
  }
  const adjustedNowMs = nowMs + (state.hold.serverOffsetMs ?? 0);
  return Math.max(0, expiresMs - adjustedNowMs);
}

export function selectIsHoldExpired(state, nowMs) {
  return state.hold.status === 'active' && selectHoldRemainingMs(state, nowMs) === 0;
}

export function selectCanAdvance(state, nowMs) {
  if (state.step === 'seats') {
    return (
      state.hold.status === 'active' &&
      state.selectedSeatIds.length > 0 &&
      areSameSeatSets(state.hold.seatIds, state.selectedSeatIds) &&
      selectHoldRemainingMs(state, nowMs) > 0
    );
  }
  if (state.step === 'combos') {
    return true;
  }
  return false;
}

export function selectComboLines(state) {
  return Object.keys(state.combos)
    .sort()
    .map((comboId) => ({ comboId, quantity: state.combos[comboId] }));
}

export function selectSelectedSeatCount(state) {
  return state.selectedSeatIds.length;
}

/**
 * Reducer thuần khiết quản lý luồng đặt vé (Flux).
 * @param {BookingState} state
 * @param {{ type: string, payload?: any }} action
 * @returns {BookingState}
 */
export function bookingReducer(state, action) {
  if (!action || typeof action.type !== 'string') {
    return state;
  }

  switch (action.type) {
    case BOOKING_ACTIONS.SHOWTIME_CHANGED: {
      const nextShowtimeId = action.payload ?? null;
      if (nextShowtimeId === state.showtimeId) {
        return state;
      }
      return createInitialState(nextShowtimeId);
    }

    case BOOKING_ACTIONS.SEATS_SELECTED: {
      if (!Array.isArray(action.payload)) {
        return state;
      }
      const nextSeatIds = dedupeIds(action.payload);
      const seatsChanged = !areArraysEqual(nextSeatIds, state.selectedSeatIds);
      const shouldDropHold =
        (state.hold.status === 'requesting' || state.hold.status === 'active') &&
        !areSameSeatSets(nextSeatIds, state.hold.seatIds);

      if (!seatsChanged && !shouldDropHold) {
        return state;
      }

      return {
        ...state,
        selectedSeatIds: nextSeatIds,
        hold: shouldDropHold ? createIdleHold() : state.hold,
        step: shouldDropHold ? 'seats' : state.step,
      };
    }

    case BOOKING_ACTIONS.HOLD_REQUESTED: {
      if (state.selectedSeatIds.length === 0) {
        return state;
      }
      return {
        ...state,
        hold: {
          ...state.hold,
          status: 'requesting',
        },
        holdError: null,
      };
    }

    case BOOKING_ACTIONS.HOLD_SUCCEEDED: {
      const payload = action.payload;
      if (
        state.hold.status !== 'requesting' ||
        !payload ||
        !Array.isArray(payload.seatIds) ||
        !areSameSeatSets(payload.seatIds, state.selectedSeatIds)
      ) {
        return state;
      }
      return {
        ...state,
        hold: {
          status: 'active',
          holdId: payload.holdId,
          seatIds: dedupeIds(payload.seatIds),
          expiresAt: payload.expiresAt,
          serverOffsetMs: payload.serverOffsetMs ?? 0,
        },
        holdError: null,
      };
    }

    case BOOKING_ACTIONS.HOLD_FAILED: {
      const { code, message } = action.payload ?? {};
      return {
        ...state,
        hold: createIdleHold(),
        holdError: { code, message },
        step: 'seats',
      };
    }

    case BOOKING_ACTIONS.HOLD_RELEASED: {
      return {
        ...state,
        hold: createIdleHold(),
        holdError: null,
        step: 'seats',
      };
    }

    case BOOKING_ACTIONS.HOLD_EXPIRED: {
      return {
        ...state,
        hold: createIdleHold(),
        holdError: {
          code: 'HOLD_EXPIRED',
          message: 'Thời gian giữ ghế đã hết, vui lòng chọn lại',
        },
        step: 'seats',
      };
    }

    case BOOKING_ACTIONS.COMBO_QUANTITY_SET: {
      const { comboId, quantity } = action.payload ?? {};
      if (
        typeof comboId !== 'string' ||
        comboId.length === 0 ||
        typeof quantity !== 'number' ||
        !Number.isInteger(quantity) ||
        quantity < 0
      ) {
        return state;
      }
      if (quantity === 0) {
        if (!Object.hasOwn(state.combos, comboId)) {
          return state;
        }
        const nextCombos = { ...state.combos };
        delete nextCombos[comboId];
        return { ...state, combos: nextCombos };
      }
      if (state.combos[comboId] === quantity) {
        return state;
      }
      return {
        ...state,
        combos: {
          ...state.combos,
          [comboId]: quantity,
        },
      };
    }

    case BOOKING_ACTIONS.CONTACT_CHANGED: {
      const partial = action.payload;
      if (!partial || typeof partial !== 'object') {
        return state;
      }
      let changed = false;
      const nextContact = { ...state.contact };
      for (const key of ALLOWED_CONTACT_KEYS) {
        if (Object.hasOwn(partial, key) && partial[key] !== state.contact[key]) {
          nextContact[key] = partial[key];
          changed = true;
        }
      }
      return changed ? { ...state, contact: nextContact } : state;
    }

    case BOOKING_ACTIONS.STEP_ADVANCED: {
      if (!selectCanAdvance(state, action.payload?.nowMs)) {
        return state;
      }
      return {
        ...state,
        step: NEXT_STEP[state.step],
      };
    }

    case BOOKING_ACTIONS.STEP_RETURNED: {
      const prevStep = PREV_STEP[state.step];
      if (!prevStep) {
        return state;
      }
      return {
        ...state,
        step: prevStep,
      };
    }

    case BOOKING_ACTIONS.BOOKING_RESET: {
      return createInitialState(null);
    }

    default:
      return state;
  }
}
