/**
 * Dữ liệu giả lập cho trang thanh toán ở chế độ `DEV + ?mock=1`.
 */

const mockState = new Map();

function ensureBooking(bookingId) {
  if (!mockState.has(bookingId)) {
    mockState.set(bookingId, {
      id: bookingId,
      code: 'MOCK9Q2M',
      status: 'pending_payment',
      expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
      showtime: {
        id: '30000000-0000-4000-8000-000000000001',
        movieTitle: 'Phim Giả Lập',
        cinemaName: 'Rạp Trung Tâm',
        roomName: 'Phòng 1',
        startsAt: new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString(),
        format: '2D',
      },
      seats: [
        { label: 'A1', type: 'standard', price: 80000 },
        { label: 'A2', type: 'standard', price: 80000 },
      ],
      combos: [{ name: 'Combo 1 người', quantity: 1, unitPrice: 79000 }],
      seatAmount: 160000,
      comboAmount: 79000,
      totalAmount: 239000,
      tickets: [],
      _paymentSeq: 0,
      _paymentId: null,
    });
  }
  return mockState.get(bookingId);
}

function toPublicBooking(record) {
  return {
    id: record.id,
    code: record.code,
    status: record.status,
    expiresAt: record.expiresAt,
    showtime: record.showtime,
    seats: record.seats,
    combos: record.combos,
    seatAmount: record.seatAmount,
    comboAmount: record.comboAmount,
    totalAmount: record.totalAmount,
    tickets: record.tickets,
  };
}

export async function getMockBooking(bookingId) {
  return toPublicBooking(ensureBooking(bookingId));
}

export async function createMockPayment(bookingId) {
  const record = ensureBooking(bookingId);
  if (!record._paymentId) {
    record._paymentSeq += 1;
    record._paymentId = `70000000-0000-4000-8000-${String(record._paymentSeq).padStart(12, '0')}`;
  }
  return { paymentId: record._paymentId, status: 'pending' };
}

export async function simulateMockPayment({ bookingId, paymentId, outcome }) {
  const record = ensureBooking(bookingId);
  if (outcome === 'success') {
    setTimeout(() => {
      record.status = 'confirmed';
      record.tickets = record.seats.map((seat, idx) => ({
        ticketCode: `MOCKTICKET000000000${idx + 1}`,
        seatLabel: seat.label,
        status: 'valid',
      }));
    }, 600);
  } else {
    record._paymentId = null;
  }
  return { paymentId, status: 'pending' };
}
