import { describe, expect, it } from 'vitest';
import {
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

  it('FULL_ROOM_SEAT_MAP có hàng ghế đôi colSpan=2 đánh số nhất quán và giá riêng theo loại', () => {
    const coupleSeats = FULL_ROOM_SEAT_MAP.data.seats.filter((s) => s.type === 'couple');
    expect(coupleSeats).toHaveLength(5);
    expect(coupleSeats.every((s) => s.colSpan === 2)).toBe(true);
    expect(coupleSeats.map((s) => s.number)).toEqual([1, 3, 5, 7, 9]);

    const standardSeat = FULL_ROOM_SEAT_MAP.data.seats.find((s) => s.type === 'standard');
    const vipSeat = FULL_ROOM_SEAT_MAP.data.seats.find((s) => s.type === 'vip');
    expect(standardSeat.price).toBe(95000);
    expect(vipSeat.price).toBe(115000);
    expect(coupleSeats[0].price).toBe(220000);
  });

  it('FULL_ROOM_SEAT_MAP có lối đi (number nhảy cách) và đủ 4 trạng thái', () => {
    const rowASeats = FULL_ROOM_SEAT_MAP.data.seats.filter((s) => s.row === 'A');
    expect(rowASeats.map((s) => s.number)).toEqual([1, 2, 3, 4, 5, 7, 8, 9, 10, 11]);

    const statuses = new Set(FULL_ROOM_SEAT_MAP.data.seats.map((s) => s.status));
    expect(statuses).toEqual(new Set(['available', 'sold', 'held', 'heldByMe']));
  });

  it('SINGLE_GAP_SCENARIO_SEAT_MAP dựng đúng tình huống ghế lẻ ở hàng A và hàng B', () => {
    const rowA = SINGLE_GAP_SCENARIO_SEAT_MAP.data.seats.filter((s) => s.row === 'A');
    const availableA = rowA.filter((s) => s.status === 'available').map((s) => s.number);
    expect(availableA).toEqual([3, 4]);

    const rowB = SINGLE_GAP_SCENARIO_SEAT_MAP.data.seats.filter((s) => s.row === 'B');
    const availableB = rowB.filter((s) => s.status === 'available').map((s) => s.number);
    expect(availableB).toEqual([1, 2]);
  });

  it('SOLD_OUT_SEAT_MAP tất cả ghế đều có trạng thái sold', () => {
    expect(SOLD_OUT_SEAT_MAP.data.seats.length).toBe(25);
    expect(SOLD_OUT_SEAT_MAP.data.seats.every((s) => s.status === 'sold')).toBe(true);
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
