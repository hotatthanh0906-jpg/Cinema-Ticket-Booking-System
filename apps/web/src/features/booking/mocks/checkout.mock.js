/**
 * Dữ liệu giả lập cho trang checkout ở chế độ `DEV + ?mock=1`.
 * Khớp bảng combo mẫu trong `docs/spec/05-env-and-seed.md`.
 */

export const MOCK_COMBOS = [
  {
    id: '10000000-0000-4000-8000-000000000001',
    name: 'Combo 1 người',
    description: '1 bắp rang bơ + 1 nước ngọt cỡ vừa',
    price: 79000,
    isActive: true,
  },
  {
    id: '10000000-0000-4000-8000-000000000002',
    name: 'Combo 2 người',
    description: '1 bắp rang bơ lớn + 2 nước ngọt cỡ vừa',
    price: 129000,
    isActive: true,
  },
  {
    id: '10000000-0000-4000-8000-000000000003',
    name: 'Bắp lớn',
    description: 'Bắp rang bơ cỡ lớn',
    price: 55000,
    isActive: true,
  },
  {
    id: '10000000-0000-4000-8000-000000000004',
    name: 'Nước ngọt',
    description: 'Nước ngọt có ga cỡ vừa',
    price: 35000,
    isActive: true,
  },
];

export async function fetchMockCombos() {
  return MOCK_COMBOS;
}

export async function createMockBooking({ holdId, contact, combos = [] }) {
  return {
    id: '20000000-0000-4000-8000-000000000001',
    code: 'MOCK9Q2M',
    status: 'pending_payment',
    holdId,
    contact,
    combos,
    expiresAt: new Date(Date.now() + 10 * 60 * 1000).toISOString(),
  };
}
