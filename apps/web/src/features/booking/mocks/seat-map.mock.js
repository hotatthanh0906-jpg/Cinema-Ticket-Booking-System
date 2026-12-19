export const SEAT_STATUSES = ['available', 'held', 'heldByMe', 'sold'];
export const SEAT_TYPES = ['standard', 'vip', 'couple'];

const DEFAULT_PRICES = {
  standard: 95000,
  vip: 115000,
  couple: 220000,
};

/**
 * Tạo response giả lập chuẩn hợp đồng `GET /showtimes/:id/seats`.
 * Dữ liệu tất định (không dùng ngẫu nhiên).
 */
export function buildSeatMapResponse({
  showtimeId = 'showtime-mock-1',
  roomName = 'Phòng 1',
  rowConfigs = [],
  seatOverrides = {},
  defaultStatus = 'available',
  priceMap = DEFAULT_PRICES,
  serverTime = '2026-12-20T12:30:00Z',
} = {}) {
  const rows = [];
  const seats = [];

  for (const config of rowConfigs) {
    const { row, type = 'standard', colSpan = 1, numbers = [] } = config;
    rows.push(row);

    for (const number of numbers) {
      const seatKey = `${row}${number}`;
      const id = `${showtimeId}-${seatKey}`;
      const status = seatOverrides[seatKey] ?? defaultStatus;

      seats.push({
        id,
        row,
        number,
        colSpan,
        type,
        status,
        price: priceMap[type],
      });
    }
  }

  return {
    data: {
      showtimeId,
      roomName,
      rows,
      seats,
    },
    serverTime,
  };
}

// 10 ghế/hàng với lối đi giữa số 5 và số 7 (bỏ số 6)
const TEN_SEAT_WITH_AISLE = [1, 2, 3, 4, 5, 7, 8, 9, 10, 11];
const TEN_SEAT_CONTINUOUS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10];
// 5 ghế đôi colSpan=2 đánh số bước 2: 1, 3, 5, 7, 9
const FIVE_COUPLE_SEATS = [1, 3, 5, 7, 9];

/**
 * Bộ 1: Phòng đầy đủ nhiều hàng (A-E standard, F-G VIP, H couple),
 * có lối đi (nhảy số 5 -> 7), đủ 4 trạng thái available/sold/held/heldByMe.
 */
export const FULL_ROOM_SEAT_MAP = buildSeatMapResponse({
  showtimeId: 'showtime-full-room',
  roomName: 'Phòng 1',
  rowConfigs: [
    { row: 'A', type: 'standard', colSpan: 1, numbers: TEN_SEAT_WITH_AISLE },
    { row: 'B', type: 'standard', colSpan: 1, numbers: TEN_SEAT_WITH_AISLE },
    { row: 'C', type: 'standard', colSpan: 1, numbers: TEN_SEAT_WITH_AISLE },
    { row: 'D', type: 'standard', colSpan: 1, numbers: TEN_SEAT_WITH_AISLE },
    { row: 'E', type: 'standard', colSpan: 1, numbers: TEN_SEAT_WITH_AISLE },
    { row: 'F', type: 'vip', colSpan: 1, numbers: TEN_SEAT_WITH_AISLE },
    { row: 'G', type: 'vip', colSpan: 1, numbers: TEN_SEAT_WITH_AISLE },
    { row: 'H', type: 'couple', colSpan: 2, numbers: FIVE_COUPLE_SEATS },
  ],
  seatOverrides: {
    A1: 'sold',
    A2: 'sold',
    C4: 'held',
    C5: 'held',
    F7: 'heldByMe',
    F8: 'heldByMe',
    H5: 'held',
    H9: 'sold',
  },
});

/**
 * Bộ 2: Phòng nhỏ dựng sẵn tình huống ghế lẻ:
 * - Hàng A: A1-A2 và A5-A10 không trống (chọn A3 tạo ghế lẻ A4).
 * - Hàng B: B3-B10 không trống (chọn B1 sát tường tạo ghế lẻ B2).
 */
export const SINGLE_GAP_SCENARIO_SEAT_MAP = buildSeatMapResponse({
  showtimeId: 'showtime-single-gap',
  roomName: 'Phòng 2',
  rowConfigs: [
    { row: 'A', type: 'standard', colSpan: 1, numbers: TEN_SEAT_CONTINUOUS },
    { row: 'B', type: 'vip', colSpan: 1, numbers: TEN_SEAT_CONTINUOUS },
  ],
  seatOverrides: {
    A1: 'sold',
    A2: 'sold',
    A5: 'sold',
    A6: 'sold',
    A7: 'held',
    A8: 'held',
    A9: 'sold',
    A10: 'sold',
    B3: 'sold',
    B4: 'sold',
    B5: 'sold',
    B6: 'sold',
    B7: 'sold',
    B8: 'sold',
    B9: 'sold',
    B10: 'sold',
  },
});

/**
 * Bộ 3: Suất đã bán hết toàn bộ ghế.
 */
export const SOLD_OUT_SEAT_MAP = buildSeatMapResponse({
  showtimeId: 'showtime-sold-out',
  roomName: 'Phòng 3',
  defaultStatus: 'sold',
  rowConfigs: [
    { row: 'A', type: 'standard', colSpan: 1, numbers: TEN_SEAT_CONTINUOUS },
    { row: 'B', type: 'vip', colSpan: 1, numbers: TEN_SEAT_CONTINUOUS },
    { row: 'H', type: 'couple', colSpan: 2, numbers: FIVE_COUPLE_SEATS },
  ],
});
