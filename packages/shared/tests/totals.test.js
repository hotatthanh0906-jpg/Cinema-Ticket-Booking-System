import { describe, expect, it } from 'vitest';
import { calculateTotals } from '../src/totals.js';

const DEFAULT_PRICE_MAP = {
  standard: 95000,
  vip: 115000,
  couple: 220000,
};

describe('calculateTotals', () => {
  it('1. tính tiền một ghế không có combo', () => {
    const result = calculateTotals({
      seats: [{ id: 's1', row: 'A', number: 1, colSpan: 1, type: 'standard' }],
      priceMap: DEFAULT_PRICE_MAP,
    });

    expect(result).toEqual({
      seats: [{ seatId: 's1', label: 'A1', type: 'standard', price: 95000 }],
      combos: [],
      seatAmount: 95000,
      comboAmount: 0,
      totalAmount: 95000,
    });
  });

  it('2. tính tiền nhiều ghế cùng loại', () => {
    const result = calculateTotals({
      seats: [
        { id: 's1', row: 'B', number: 3, type: 'vip' },
        { id: 's2', row: 'B', number: 4, type: 'vip' },
        { id: 's3', row: 'B', number: 5, type: 'vip' },
      ],
      priceMap: DEFAULT_PRICE_MAP,
    });

    expect(result.seatAmount).toBe(345000);
    expect(result.comboAmount).toBe(0);
    expect(result.totalAmount).toBe(345000);
    expect(result.seats).toHaveLength(3);
  });

  it('3. tính tiền nhiều ghế khác loại (standard, vip, couple)', () => {
    const result = calculateTotals({
      seats: [
        { id: 's1', row: 'A', number: 1, colSpan: 1, type: 'standard' },
        { id: 's2', row: 'F', number: 7, colSpan: 1, type: 'vip' },
        { id: 's3', row: 'H', number: 5, colSpan: 2, type: 'couple' },
      ],
      priceMap: DEFAULT_PRICE_MAP,
    });

    expect(result.seatAmount).toBe(95000 + 115000 + 220000);
    expect(result.totalAmount).toBe(430000);
  });

  it('4. ghế đôi (colSpan=2) tính một dòng giá, không nhân đôi', () => {
    const result = calculateTotals({
      seats: [{ id: 'h1', row: 'H', number: 1, colSpan: 2, type: 'couple' }],
      priceMap: DEFAULT_PRICE_MAP,
    });

    expect(result.seats).toEqual([{ seatId: 'h1', label: 'H1', type: 'couple', price: 220000 }]);
    expect(result.seatAmount).toBe(220000);
    expect(result.totalAmount).toBe(220000);
  });

  it('5. tính tiền combo với số lượng lớn hơn 1', () => {
    const result = calculateTotals({
      seats: [{ id: 's1', row: 'A', number: 1, type: 'standard', price: 80000 }],
      combos: [{ comboId: 'c1', name: 'Combo 1 người', price: 79000, quantity: 3 }],
    });

    expect(result.combos).toEqual([
      {
        comboId: 'c1',
        name: 'Combo 1 người',
        quantity: 3,
        unitPrice: 79000,
        totalPrice: 237000,
      },
    ]);
    expect(result.seatAmount).toBe(80000);
    expect(result.comboAmount).toBe(237000);
    expect(result.totalAmount).toBe(317000);
  });

  it('6. tính tiền nhiều combo khác nhau', () => {
    const result = calculateTotals({
      seats: [{ id: 's1', row: 'A', number: 1, type: 'standard', price: 95000 }],
      combos: [
        { comboId: 'c1', name: 'Combo 1 người', unitPrice: 79000, quantity: 2 },
        { comboId: 'c2', name: 'Bắp lớn', unitPrice: 55000, quantity: 1 },
        { comboId: 'c3', name: 'Nước ngọt', unitPrice: 35000, quantity: 2 },
      ],
    });

    expect(result.comboAmount).toBe(79000 * 2 + 55000 + 35000 * 2);
    expect(result.totalAmount).toBe(95000 + 283000);
  });

  it('7. chấp nhận danh sách combo rỗng', () => {
    const result = calculateTotals({
      seats: [{ id: 's1', row: 'A', number: 1, type: 'standard', price: 80000 }],
      combos: [],
    });

    expect(result.combos).toEqual([]);
    expect(result.comboAmount).toBe(0);
    expect(result.totalAmount).toBe(80000);
  });

  it('8. ném RangeError khi không có ghế nào', () => {
    expect(() =>
      calculateTotals({
        seats: [],
        combos: [{ comboId: 'c1', name: 'Nước ngọt', price: 35000, quantity: 1 }],
        priceMap: DEFAULT_PRICE_MAP,
      }),
    ).toThrow(RangeError);
  });

  it('9. ném RangeError khi giá ghế hoặc giá combo âm', () => {
    expect(() =>
      calculateTotals({
        seats: [{ id: 's1', row: 'A', number: 1, type: 'standard', price: -1000 }],
      }),
    ).toThrow(RangeError);

    expect(() =>
      calculateTotals({
        seats: [{ id: 's1', row: 'A', number: 1, type: 'standard', price: 80000 }],
        combos: [{ comboId: 'c1', name: 'Combo', price: -5000, quantity: 1 }],
      }),
    ).toThrow(RangeError);
  });

  it('10. ném TypeError khi giá không phải số nguyên', () => {
    expect(() =>
      calculateTotals({
        seats: [{ id: 's1', row: 'A', number: 1, type: 'standard', price: 95000.5 }],
      }),
    ).toThrow(TypeError);

    expect(() =>
      calculateTotals({
        seats: [{ id: 's1', row: 'A', number: 1, type: 'standard', price: 95000 }],
        combos: [{ comboId: 'c1', name: 'Combo', price: '79000', quantity: 1 }],
      }),
    ).toThrow(TypeError);
  });

  it('11. ném lỗi khi số lượng combo bằng 0, âm hoặc không nguyên', () => {
    const baseSeat = [{ id: 's1', row: 'A', number: 1, type: 'standard', price: 80000 }];

    expect(() =>
      calculateTotals({
        seats: baseSeat,
        combos: [{ comboId: 'c1', name: 'Combo', price: 79000, quantity: 0 }],
      }),
    ).toThrow(RangeError);

    expect(() =>
      calculateTotals({
        seats: baseSeat,
        combos: [{ comboId: 'c1', name: 'Combo', price: 79000, quantity: -2 }],
      }),
    ).toThrow(RangeError);

    expect(() =>
      calculateTotals({
        seats: baseSeat,
        combos: [{ comboId: 'c1', name: 'Combo', price: 79000, quantity: 1.5 }],
      }),
    ).toThrow(TypeError);
  });

  it('12. tính đúng tổng lớn gồm 8 ghế IMAX/couple cộng nhiều combo', () => {
    const seats = [
      { id: 'j1', row: 'J', number: 1, colSpan: 2, type: 'couple' },
      { id: 'j3', row: 'J', number: 3, colSpan: 2, type: 'couple' },
      { id: 'j5', row: 'J', number: 5, colSpan: 2, type: 'couple' },
      { id: 'j7', row: 'J', number: 7, colSpan: 2, type: 'couple' },
      { id: 'j9', row: 'J', number: 9, colSpan: 2, type: 'couple' },
      { id: 'j11', row: 'J', number: 11, colSpan: 2, type: 'couple' },
      { id: 'g1', row: 'G', number: 1, colSpan: 1, type: 'vip' },
      { id: 'g2', row: 'G', number: 2, colSpan: 1, type: 'vip' },
    ];
    const combos = [
      { comboId: 'c1', name: 'Combo 2 người', price: 129000, quantity: 4 },
      { comboId: 'c2', name: 'Bắp lớn', price: 55000, quantity: 2 },
    ];
    const imaxWeekend = { standard: 135000, vip: 155000, couple: 300000 };

    const result = calculateTotals({ seats, combos, priceMap: imaxWeekend });

    expect(result.seatAmount).toBe(6 * 300000 + 2 * 155000);
    expect(result.comboAmount).toBe(4 * 129000 + 2 * 55000);
    expect(result.totalAmount).toBe(2110000 + 626000);
    expect(result.totalAmount).toBe(2736000);
  });

  it('13. giữ nguyên thứ tự dòng ghế và combo đúng theo thứ tự đầu vào', () => {
    const result = calculateTotals({
      seats: [
        { id: 's3', row: 'C', number: 5, type: 'vip' },
        { id: 's1', row: 'A', number: 2, type: 'standard' },
        { id: 's2', row: 'B', number: 8, type: 'couple' },
      ],
      combos: [
        { comboId: 'c2', name: 'Nước ngọt', price: 35000, quantity: 1 },
        { comboId: 'c1', name: 'Combo 1 người', price: 79000, quantity: 2 },
      ],
      priceMap: DEFAULT_PRICE_MAP,
    });

    expect(result.seats.map((s) => s.seatId)).toEqual(['s3', 's1', 's2']);
    expect(result.seats.map((s) => s.label)).toEqual(['C5', 'A2', 'B8']);
    expect(result.combos.map((c) => c.comboId)).toEqual(['c2', 'c1']);
  });

  it('14. khi truyền priceMap, chỉ lấy giá từ priceMap dù seat.price bị đặt khác', () => {
    const result = calculateTotals({
      seats: [
        { id: 's1', row: 'A', number: 1, type: 'standard', price: 1 },
        { id: 's2', row: 'F', number: 2, type: 'vip', price: 0 },
      ],
      priceMap: DEFAULT_PRICE_MAP,
    });

    expect(result.seats).toEqual([
      { seatId: 's1', label: 'A1', type: 'standard', price: 95000 },
      { seatId: 's2', label: 'F2', type: 'vip', price: 115000 },
    ]);
    expect(result.seatAmount).toBe(210000);
    expect(result.totalAmount).toBe(210000);
  });

  it('15. ném TypeError khi priceMap thiếu loại ghế của một ghế kể cả khi ghế có seat.price hợp lệ', () => {
    expect(() =>
      calculateTotals({
        seats: [{ id: 's1', row: 'H', number: 1, type: 'couple', price: 220000 }],
        priceMap: { standard: 95000, vip: 115000 },
      }),
    ).toThrow(TypeError);
  });

  it('16. hỗ trợ trường id của combo từ bảng combos bên cạnh comboId', () => {
    const result = calculateTotals({
      seats: [{ id: 's1', row: 'A', number: 1, type: 'standard', price: 95000 }],
      combos: [{ id: 'c-db-1', name: 'Bắp lớn', price: 55000, quantity: 2 }],
    });

    expect(result.combos).toEqual([
      {
        comboId: 'c-db-1',
        name: 'Bắp lớn',
        quantity: 2,
        unitPrice: 55000,
        totalPrice: 110000,
      },
    ]);
    expect(result.comboAmount).toBe(110000);
    expect(result.totalAmount).toBe(205000);
  });
});
