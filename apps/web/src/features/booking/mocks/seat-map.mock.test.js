import { describe, expect, it } from 'vitest';
import {
  AISLE_ROOM_SEAT_MAP,
  buildSeatMapResponse,
  FULL_ROOM_SEAT_MAP,
  SEAT_STATUSES,
  SEAT_TYPES,
  SINGLE_GAP_SCENARIO_SEAT_MAP,
  SOLD_OUT_SEAT_MAP,
} from './seat-map.mock.js';

const ALL_MOCKS = [
  ['FULL_ROOM_SEAT_MAP', FULL_ROOM_SEAT_MAP],
  ['SINGLE_GAP_SCENARIO_SEAT_MAP', SINGLE_GAP_SCENARIO_SEAT_MAP],
  ['SOLD_OUT_SEAT_MAP', SOLD_OUT_SEAT_MAP],
  ['AISLE_ROOM_SEAT_MAP', AISLE_ROOM_SEAT_MAP],
];

describe('seat-map.mock', () => {
  it.each(ALL_MOCKS)('%s đúng dạng response theo API contract', (_name, response) => {
    expect(response).toHaveProperty('data');
    expect(typeof response.serverTime).toBe('string');
    expect(typeof response.data.showtimeId).toBe('string');
    expect(typeof response.data.roomName).toBe('string');
    expect(Array.isArray(response.data.rows)).toBe(true);
    expect(Array.isArray(response.data.seats)).toBe(true);
    expect(response.data.seats.length).toBeGreaterThan(0);
  });

  it.each(ALL_MOCKS)(
    '%s mọi ghế có đủ trường bắt buộc, đúng kiểu và status/type hợp lệ',
    (_name, response) => {
      for (const seat of response.data.seats) {
        expect(typeof seat.id).toBe('string');
        expect(typeof seat.row).toBe('string');
        expect(Number.isInteger(seat.number)).toBe(true);
        expect([1, 2]).toContain(seat.colSpan);
        expect(SEAT_TYPES).toContain(seat.type);
        expect(SEAT_STATUSES).toContain(seat.status);
        expect(Number.isInteger(seat.price)).toBe(true);
        expect(seat.price).toBeGreaterThan(0);
      }
    },
  );

  it.each(ALL_MOCKS)('%s không trùng (row, number) và id là duy nhất', (_name, response) => {
    const ids = new Set();
    const positions = new Set();

    for (const seat of response.data.seats) {
      expect(ids.has(seat.id)).toBe(false);
      ids.add(seat.id);

      const pos = `${seat.row}:${seat.number}`;
      expect(positions.has(pos)).toBe(false);
      positions.add(pos);
    }
  });

  it('FULL_ROOM_SEAT_MAP khớp phòng 1 của seed: 75 ghế, A-G 1..10, H 5 ghế đôi 1,3,5,7,9 và thẳng hàng', () => {
    expect(FULL_ROOM_SEAT_MAP.data.roomName).toBe('Phòng 1');
    expect(FULL_ROOM_SEAT_MAP.data.seats).toHaveLength(75);

    for (const row of ['A', 'B', 'C', 'D', 'E', 'F', 'G']) {
      const rowSeats = FULL_ROOM_SEAT_MAP.data.seats.filter((s) => s.row === row);
      expect(rowSeats).toHaveLength(10);
      expect(rowSeats.map((s) => s.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
      expect(rowSeats.reduce((sum, s) => sum + s.colSpan, 0)).toBe(10);
    }

    const coupleSeats = FULL_ROOM_SEAT_MAP.data.seats.filter((s) => s.row === 'H');
    expect(coupleSeats).toHaveLength(5);
    expect(coupleSeats.every((s) => s.type === 'couple' && s.colSpan === 2)).toBe(true);
    expect(coupleSeats.map((s) => s.number)).toEqual([1, 3, 5, 7, 9]);
    expect(coupleSeats.reduce((sum, s) => sum + s.colSpan, 0)).toBe(10);
  });

  it('FULL_ROOM_SEAT_MAP có đủ 4 trạng thái và giá riêng theo loại ghế', () => {
    const statuses = new Set(FULL_ROOM_SEAT_MAP.data.seats.map((s) => s.status));
    expect(statuses).toEqual(new Set(['available', 'sold', 'held', 'heldByMe']));

    const standardSeat = FULL_ROOM_SEAT_MAP.data.seats.find((s) => s.type === 'standard');
    const vipSeat = FULL_ROOM_SEAT_MAP.data.seats.find((s) => s.type === 'vip');
    const coupleSeat = FULL_ROOM_SEAT_MAP.data.seats.find((s) => s.type === 'couple');
    expect(standardSeat.price).toBe(95000);
    expect(vipSeat.price).toBe(115000);
    expect(coupleSeat.price).toBe(220000);
  });

  it('SINGLE_GAP_SCENARIO_SEAT_MAP dùng tên phòng trung tính và dựng đúng tình huống ghế lẻ', () => {
    expect(SINGLE_GAP_SCENARIO_SEAT_MAP.data.roomName).toBe('Phòng mẫu ghế lẻ');

    const rowA = SINGLE_GAP_SCENARIO_SEAT_MAP.data.seats.filter((s) => s.row === 'A');
    expect(rowA.filter((s) => s.status === 'available').map((s) => s.number)).toEqual([3, 4]);

    const rowB = SINGLE_GAP_SCENARIO_SEAT_MAP.data.seats.filter((s) => s.row === 'B');
    expect(rowB.filter((s) => s.status === 'available').map((s) => s.number)).toEqual([1, 2]);
  });

  it('SOLD_OUT_SEAT_MAP dùng tên phòng trung tính và tất cả ghế đều có trạng thái sold', () => {
    expect(SOLD_OUT_SEAT_MAP.data.roomName).toBe('Phòng mẫu bán hết');
    expect(SOLD_OUT_SEAT_MAP.data.seats.length).toBe(25);
    expect(SOLD_OUT_SEAT_MAP.data.seats.every((s) => s.status === 'sold')).toBe(true);
  });

  it('AISLE_ROOM_SEAT_MAP có lối đi ở cột 5, không ghế nào phủ cột 5 và mọi hàng kết thúc ở cột 9', () => {
    expect(AISLE_ROOM_SEAT_MAP.data.roomName).toBe('Phòng mẫu có lối đi');

    for (const seat of AISLE_ROOM_SEAT_MAP.data.seats) {
      const startCol = seat.number;
      const endCol = seat.number + seat.colSpan - 1;
      expect(5 < startCol || 5 > endCol).toBe(true);
    }

    for (const row of AISLE_ROOM_SEAT_MAP.data.rows) {
      const rowSeats = AISLE_ROOM_SEAT_MAP.data.seats.filter((s) => s.row === row);
      const maxCol = Math.max(...rowSeats.map((s) => s.number + s.colSpan - 1));
      expect(maxCol).toBe(9);
    }

    const rowH = AISLE_ROOM_SEAT_MAP.data.seats.filter((s) => s.row === 'H');
    expect(rowH.map((s) => s.number)).toEqual([1, 3, 6, 8]);
    expect(rowH.every((s) => s.type === 'couple' && s.colSpan === 2)).toBe(true);
  });

  it('buildSeatMapResponse tạo dữ liệu tất định với cùng đầu vào', () => {
    const params = {
      showtimeId: 'st-det',
      roomName: 'Phòng Test',
      rowConfigs: [{ row: 'A', type: 'standard', colSpan: 1, numbers: [1, 2, 3] }],
      seatOverrides: { A2: 'held' },
    };

    const first = buildSeatMapResponse(params);
    const second = buildSeatMapResponse(params);
    expect(first).toEqual(second);
  });
});
