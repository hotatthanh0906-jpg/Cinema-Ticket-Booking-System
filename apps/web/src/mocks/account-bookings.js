const items = Array.from({ length: 23 }, (_, index) => ({
  id: `11111111-1111-4111-8111-${String(index + 1).padStart(12, '0')}`,
  code: `DEMAAA${'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[Math.floor(index / 32)]}${'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[index % 32]}`,
  status: index % 3 === 0 ? 'cancelled' : 'confirmed',
  totalAmount: 190000,
  createdAt: new Date(Date.UTC(2026, 11, 23, 12) - index * 86400000).toISOString(),
}));

export function getMockBookingHistory(page) {
  return {
    data: items.slice((page - 1) * 20, page * 20),
    meta: { page, pageSize: 20, total: items.length, totalPages: 2 },
  };
}
