import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { Component } from './checkout-page.jsx';

const fixture = vi.hoisted(() => ({
  user: null,
  contact: {},
  fetchCombos: vi.fn(),
  createBooking: vi.fn(),
  updateContact: vi.fn(),
}));

vi.mock('@/features/auth/use-auth', () => ({ useAuth: () => ({ user: fixture.user }) }));
vi.mock('./booking-api.js', () => ({
  bookingApi: { fetchCombos: fixture.fetchCombos, createBooking: fixture.createBooking },
}));
vi.mock('./booking-provider.jsx', () => ({
  useBooking: () => ({
    state: {
      showtimeId: '30000000-0000-4000-8000-000000000001',
      hold: { holdId: '50000000-0000-4000-8000-000000000001' },
      contact: fixture.contact,
      combos: {},
    },
    setComboQuantity: vi.fn(),
    updateContact: fixture.updateContact,
  }),
}));
vi.mock('./use-hold-countdown.js', () => ({
  useHoldCountdown: () => ({ formatted: '09:59', isActive: true, isExpired: false }),
}));

const CUSTOMER = {
  id: '11111111-1111-4111-8111-111111111111',
  role: 'customer',
  fullName: 'Nguyễn Văn An',
  email: 'an@example.test',
  phone: '+84901234567',
};
const LABELS = { fullName: 'Họ và tên', email: 'Email nhận vé', phone: 'Số điện thoại' };
const input = (field) => screen.getByLabelText(LABELS[field]);
const change = (field, value) => fireEvent.change(input(field), { target: { value } });
function page() {
  return (
    <MemoryRouter initialEntries={['/checkout']}>
      <Component />
    </MemoryRouter>
  );
}

beforeEach(() => {
  fixture.user = { ...CUSTOMER };
  fixture.contact = { fullName: '', email: '', phone: '' };
  fixture.fetchCombos.mockReset().mockResolvedValue([]);
  fixture.createBooking.mockReset().mockResolvedValue({ id: 'test-only-booking' });
  fixture.updateContact.mockReset();
});

describe('checkout điền sẵn thông tin từ hồ sơ customer (5.7)', () => {
  it('lấy đủ tên, email và số điện thoại từ useAuth mà không ghi hồ sơ lên server', async () => {
    render(page());
    for (const field of Object.keys(LABELS)) {
      expect(input(field)).toHaveValue(CUSTOMER[field]);
    }
    expect(fixture.createBooking).not.toHaveBeenCalled();
    expect(fixture.updateContact).not.toHaveBeenCalled();
  });

  it.each([null, 'staff', 'manager', 'admin'])('không điền hồ sơ cho vai trò %s', (role) => {
    fixture.user = role ? { ...CUSTOMER, role } : null;
    render(page());
    for (const field of Object.keys(LABELS)) expect(input(field)).toHaveValue('');
  });

  it('hồ sơ tải chậm chỉ điền các ô còn trống, giữ tên và email khách đã nhập', async () => {
    fixture.user = null;
    const view = render(page());
    change('fullName', 'Người nhận vé khác');
    change('email', 'other@example.test');
    fixture.user = { ...CUSTOMER };
    view.rerender(page());
    expect(input('fullName')).toHaveValue('Người nhận vé khác');
    expect(input('email')).toHaveValue('other@example.test');
    expect(input('phone')).toHaveValue(CUSTOMER.phone);
  });

  it('giữ ô khách đã chủ động xóa ngay cả khi hồ sơ chưa tải xong', () => {
    fixture.user = null;
    const view = render(page());
    change('fullName', 'Tên vừa nhập');
    change('fullName', '');
    fixture.user = { ...CUSTOMER };
    view.rerender(page());
    expect(input('fullName')).toHaveValue('');
    expect(input('email')).toHaveValue(CUSTOMER.email);
  });

  it('refetch hồ sơ không ghi đè hoặc điền lại ô đã được khách sửa/xóa', () => {
    const view = render(page());
    change('fullName', 'Tên nhận vé');
    change('phone', '');
    fixture.user = { ...CUSTOMER, fullName: 'Tên hồ sơ mới', phone: '+84987654321' };
    view.rerender(page());
    expect(input('fullName')).toHaveValue('Tên nhận vé');
    expect(input('phone')).toHaveValue('');
  });

  it('giữ toàn bộ thông tin đã lưu trong BookingProvider khi quay lại checkout', () => {
    fixture.contact = {
      fullName: 'Thông tin đã lưu',
      email: 'saved@example.test',
      phone: '+84912345678',
    };
    render(page());
    for (const field of Object.keys(LABELS)) {
      expect(input(field)).toHaveValue(fixture.contact[field]);
    }
  });

  it('hồ sơ chưa có số điện thoại vẫn bắt buộc khách nhập số trước khi đặt chỗ', async () => {
    fixture.user = { ...CUSTOMER, phone: null };
    render(page());
    expect(input('fullName')).toHaveValue(CUSTOMER.fullName);
    expect(input('email')).toHaveValue(CUSTOMER.email);
    expect(input('phone')).toHaveValue('');
    fireEvent.click(screen.getByRole('button', { name: 'Đặt chỗ và thanh toán' }));
    expect(await screen.findByText('Vui lòng nhập số điện thoại')).toBeInTheDocument();
    expect(fixture.createBooking).not.toHaveBeenCalled();
  });

  it('gửi thông tin đã được khách chỉnh sửa, không ép dùng lại thông tin hồ sơ', async () => {
    render(page());
    change('fullName', 'Người nhận vé khác');
    fireEvent.click(screen.getByRole('button', { name: 'Đặt chỗ và thanh toán' }));
    await waitFor(() => expect(fixture.createBooking).toHaveBeenCalledTimes(1));
    expect(fixture.createBooking).toHaveBeenCalledWith({
      holdId: '50000000-0000-4000-8000-000000000001',
      contact: { fullName: 'Người nhận vé khác', email: CUSTOMER.email, phone: CUSTOMER.phone },
      combos: [],
    });
  });
});
