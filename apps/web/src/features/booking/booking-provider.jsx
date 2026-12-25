/**
 * Context Provider và hook `useBooking` điều phối luồng đặt vé (Flux: Context + useReducer).
 *
 * Hai quyết định thiết kế quan trọng:
 * 1. KHÔNG tự hủy hold khi đổi lựa chọn ghế: phía server thay thế hold cũ bằng hold mới
 *    trong cùng transaction; tự hủy trước sẽ tạo khoảng hở cho người khác giành ghế.
 * 2. KHÔNG tự hủy hold khi Provider unmount: rời trang chọn ghế để sang checkout/thanh toán
 *    không có nghĩa là người dùng bỏ ghế.
 *
 * Prop `showtimeId` là tùy chọn để có thể mount Provider ở cấp luồng đặt vé (dùng chung
 * giữa nhiều route). Khi `showtimeId` là `undefined`/`null`, Provider không tự reset state;
 * các trang gọi `setShowtime(showtimeId)` khi cần gán hoặc đổi suất chiếu.
 */

import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useReducer,
  useRef,
} from 'react';
import {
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
  selectHoldRemainingMs,
  showtimeChanged,
  stepAdvanced,
  stepReturned,
} from './booking-reducer.js';

/**
 * @typedef {Object} HoldResponse
 * @property {string} holdId
 * @property {string[]} seatIds
 * @property {string} expiresAt
 * @property {string} [guestToken]
 */

/**
 * @typedef {Object} BookingApi
 * @property {(params: { showtimeId: string | null, seatIds: string[] }) => Promise<HoldResponse>} createHold
 * @property {(holdId: string) => Promise<unknown>} releaseHold
 */

/**
 * @typedef {Object} GuestTokenStore
 * @property {() => string | null} get
 * @property {(token: string) => void} set
 */

const BookingContext = createContext(null);

function areSameSeatSets(a, b) {
  if (a.length !== b.length) return false;
  const setA = new Set(a);
  if (setA.size !== b.length) return false;
  for (const id of b) {
    if (!setA.has(id)) return false;
  }
  return true;
}

function releaseHoldBestEffort(bookingApi, holdId) {
  if (!holdId) {
    return Promise.resolve();
  }
  try {
    return Promise.resolve(bookingApi.releaseHold(holdId)).catch(() => {
      // Hủy giữ ghế kiểu cố gắng hết sức; không làm gián đoạn luồng đặt vé.
    });
  } catch {
    return Promise.resolve();
  }
}

/**
 * Provider quản lý trạng thái đặt vé và điều phối các thao tác giữ/nhả ghế.
 *
 * @param {Object} props
 * @param {string | null} [props.showtimeId] Suất chiếu tùy chọn; nếu bỏ qua, trang gọi `setShowtime`.
 * @param {BookingApi} props.bookingApi
 * @param {GuestTokenStore} props.guestTokenStore
 * @param {() => number} [props.now]
 * @param {import('react').ReactNode} props.children
 */
export function BookingProvider({
  showtimeId = null,
  bookingApi,
  guestTokenStore,
  now = Date.now,
  children,
}) {
  const [state, rawDispatch] = useReducer(bookingReducer, null, () =>
    createInitialState(showtimeId ?? null, guestTokenStore.get()),
  );

  // Mọi thay đổi state đều đi qua hàm `dispatch` bọc ngoài nên `stateRef.current` luôn đúng.
  const stateRef = useRef(state);
  const bookingApiRef = useRef(bookingApi);
  const guestTokenStoreRef = useRef(guestTokenStore);
  const nowRef = useRef(now);
  const requestIdRef = useRef(0);
  const serverOffsetMsRef = useRef(0);

  useEffect(() => {
    bookingApiRef.current = bookingApi;
  }, [bookingApi]);

  useEffect(() => {
    guestTokenStoreRef.current = guestTokenStore;
  }, [guestTokenStore]);

  useEffect(() => {
    nowRef.current = now;
  }, [now]);

  const dispatch = useCallback((action) => {
    // Cập nhật ref ngay để các lời gọi liên tiếp trong cùng tick thấy state mới nhất.
    stateRef.current = bookingReducer(stateRef.current, action);
    rawDispatch(action);
  }, []);

  useEffect(() => {
    // Không dispatch khi prop vắng mặt hoặc rỗng để tránh reset state khi sang route không có showtimeId.
    if (typeof showtimeId !== 'string' || showtimeId.length === 0) {
      return;
    }
    dispatch(showtimeChanged(showtimeId));
  }, [showtimeId, dispatch]);

  const setShowtime = useCallback(
    (nextShowtimeId) => {
      dispatch(showtimeChanged(nextShowtimeId));
    },
    [dispatch],
  );

  const selectSeats = useCallback(
    (ids) => {
      dispatch(seatsSelected(ids));
    },
    [dispatch],
  );

  const syncServerTime = useCallback((serverTimeIso) => {
    if (typeof serverTimeIso !== 'string') {
      return;
    }
    const serverMs = Date.parse(serverTimeIso);
    if (!Number.isFinite(serverMs)) {
      return;
    }
    serverOffsetMsRef.current = serverMs - nowRef.current();
  }, []);

  const getHoldRemainingMs = useCallback(() => {
    return selectHoldRemainingMs(stateRef.current, nowRef.current());
  }, []);

  const requestHold = useCallback(async () => {
    const current = stateRef.current;
    if (
      !current.showtimeId ||
      current.selectedSeatIds.length === 0 ||
      current.hold.status === 'requesting'
    ) {
      return { ok: false };
    }

    // Tái sử dụng hold còn hạn cho cùng tập ghế để tránh gia hạn bộ đếm và gọi API thừa.
    if (
      current.hold.status === 'active' &&
      areSameSeatSets(current.hold.seatIds, current.selectedSeatIds) &&
      selectHoldRemainingMs(current, nowRef.current()) > 0
    ) {
      return { ok: true, reused: true };
    }

    const requestId = requestIdRef.current + 1;
    requestIdRef.current = requestId;
    const seatIds = [...current.selectedSeatIds];

    dispatch(holdRequested({ requestId }));

    try {
      const result = await bookingApiRef.current.createHold({
        showtimeId: current.showtimeId,
        seatIds,
      });

      if (typeof result?.guestToken === 'string' && result.guestToken.length > 0) {
        guestTokenStoreRef.current.set(result.guestToken);
      }

      const successAction = holdSucceeded({
        requestId,
        holdId: result.holdId,
        seatIds: result.seatIds,
        expiresAt: result.expiresAt,
        serverOffsetMs: serverOffsetMsRef.current,
        guestToken: result.guestToken,
      });

      const nextState = bookingReducer(stateRef.current, successAction);
      if (nextState === stateRef.current) {
        await releaseHoldBestEffort(bookingApiRef.current, result.holdId);
        return { ok: false, stale: true };
      }

      dispatch(successAction);
      return { ok: true };
    } catch (error) {
      const code =
        typeof error?.code === 'string' && error.code.length > 0 ? error.code : 'HOLD_FAILED';
      const message =
        typeof error?.message === 'string' && error.message.length > 0
          ? error.message
          : 'Không thể giữ ghế, vui lòng thử lại';
      dispatch(holdFailed({ requestId, code, message }));
      return { ok: false, error };
    }
  }, [dispatch]);

  const releaseHold = useCallback(async () => {
    const current = stateRef.current;
    const holdIdToRelease = current.hold.status === 'active' ? current.hold.holdId : null;
    dispatch(holdReleased());
    if (holdIdToRelease) {
      await releaseHoldBestEffort(bookingApiRef.current, holdIdToRelease);
    }
  }, [dispatch]);

  const setComboQuantity = useCallback(
    (comboId, quantity) => {
      dispatch(comboQuantitySet({ comboId, quantity }));
    },
    [dispatch],
  );

  const updateContact = useCallback(
    (partial) => {
      dispatch(contactChanged(partial));
    },
    [dispatch],
  );

  const nextStep = useCallback(() => {
    dispatch(stepAdvanced({ nowMs: nowRef.current() }));
  }, [dispatch]);

  const previousStep = useCallback(() => {
    dispatch(stepReturned());
  }, [dispatch]);

  const expireHold = useCallback(() => {
    dispatch(holdExpired());
  }, [dispatch]);

  const reset = useCallback(() => {
    dispatch(bookingReset());
  }, [dispatch]);

  const value = useMemo(
    () => ({
      state,
      setShowtime,
      selectSeats,
      requestHold,
      releaseHold,
      setComboQuantity,
      updateContact,
      nextStep,
      previousStep,
      expireHold,
      reset,
      syncServerTime,
      getHoldRemainingMs,
    }),
    [
      state,
      setShowtime,
      selectSeats,
      requestHold,
      releaseHold,
      setComboQuantity,
      updateContact,
      nextStep,
      previousStep,
      expireHold,
      reset,
      syncServerTime,
      getHoldRemainingMs,
    ],
  );

  return <BookingContext.Provider value={value}>{children}</BookingContext.Provider>;
}

/**
 * Lấy trạng thái và các hàm điều phối đặt vé từ `BookingProvider`.
 */
export function useBooking() {
  const context = useContext(BookingContext);
  if (!context) {
    throw new Error('useBooking phải được dùng bên trong BookingProvider');
  }
  return context;
}
