function assertNonNegativeInt(value, label) {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new TypeError(`${label} phải là số nguyên`);
  }
  if (value < 0) {
    throw new RangeError(`${label} không được âm`);
  }
}

function assertPositiveInt(value, label) {
  if (typeof value !== 'number' || !Number.isInteger(value)) {
    throw new TypeError(`${label} phải là số nguyên`);
  }
  if (value < 1) {
    throw new RangeError(`${label} phải lớn hơn hoặc bằng 1`);
  }
}

function formatSeatLabel(seat) {
  if (typeof seat.row === 'string' && seat.row.length > 0 && Number.isInteger(seat.number)) {
    return `${seat.row}${seat.number}`;
  }
  throw new TypeError('Ghế thiếu thông tin row hoặc number');
}

function resolveSeatPrice(seat, label, priceMap) {
  if (priceMap !== undefined) {
    if (
      !Object.hasOwn(priceMap, seat.type) ||
      typeof priceMap[seat.type] !== 'number' ||
      !Number.isInteger(priceMap[seat.type]) ||
      priceMap[seat.type] < 0
    ) {
      throw new TypeError(`priceMap thiếu hoặc sai giá cho loại ghế ${seat.type}`);
    }
    return priceMap[seat.type];
  }

  assertNonNegativeInt(seat.price, `Giá ghế ${label}`);
  return seat.price;
}

/**
 * Tính tổng tiền đặt chỗ (số nguyên VND) và tạo danh sách dòng chụp giá (snapshot)
 * cho `booking_seats` và `booking_combos`.
 * Mỗi ghế (kể cả ghế đôi colSpan=2) tính là 1 dòng giá.
 * Nếu có `priceMap`, chỉ lấy giá từ `priceMap[seat.type]` và bỏ qua `seat.price`.
 */
export function calculateTotals({ seats, combos = [], priceMap } = {}) {
  if (!Array.isArray(seats)) {
    throw new TypeError('Danh sách ghế phải là một mảng');
  }
  if (seats.length === 0) {
    throw new RangeError('Phải có ít nhất 1 ghế để tính tổng tiền');
  }
  if (!Array.isArray(combos)) {
    throw new TypeError('Danh sách combo phải là một mảng');
  }
  if (priceMap !== undefined && (typeof priceMap !== 'object' || priceMap === null)) {
    throw new TypeError('priceMap phải là một object');
  }

  let seatAmount = 0;
  const seatItems = seats.map((seat) => {
    if (!seat || typeof seat !== 'object') {
      throw new TypeError('Phần tử ghế không hợp lệ');
    }
    if (typeof seat.id !== 'string' || seat.id.length === 0) {
      throw new TypeError('Ghế thiếu id');
    }
    if (typeof seat.type !== 'string' || seat.type.length === 0) {
      throw new TypeError('Ghế thiếu type');
    }

    const label = formatSeatLabel(seat);
    const price = resolveSeatPrice(seat, label, priceMap);

    seatAmount += price;
    return {
      seatId: seat.id,
      label,
      type: seat.type,
      price,
    };
  });

  let comboAmount = 0;
  const comboItems = combos.map((combo) => {
    if (!combo || typeof combo !== 'object') {
      throw new TypeError('Phần tử combo không hợp lệ');
    }
    const comboId = combo.comboId ?? combo.id;
    if (typeof comboId !== 'string' || comboId.length === 0) {
      throw new TypeError('Combo thiếu comboId');
    }
    if (typeof combo.name !== 'string' || combo.name.length === 0) {
      throw new TypeError('Combo thiếu tên');
    }

    const unitPrice = combo.unitPrice ?? combo.price;
    assertNonNegativeInt(unitPrice, `Đơn giá combo ${combo.name}`);
    assertPositiveInt(combo.quantity, `Số lượng combo ${combo.name}`);

    const totalPrice = unitPrice * combo.quantity;
    comboAmount += totalPrice;

    return {
      comboId,
      name: combo.name,
      quantity: combo.quantity,
      unitPrice,
      totalPrice,
    };
  });

  return {
    seats: seatItems,
    combos: comboItems,
    seatAmount,
    comboAmount,
    totalAmount: seatAmount + comboAmount,
  };
}
