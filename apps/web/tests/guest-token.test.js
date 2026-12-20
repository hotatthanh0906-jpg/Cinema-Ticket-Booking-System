import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  getGuestToken,
  setGuestToken,
  clearGuestToken,
} from '@/lib/guest-token';

const OTHER_KEY = 'test-only-other-feature';

beforeEach(() => {
  clearGuestToken();
});

afterEach(() => {
  vi.restoreAllMocks();
  clearGuestToken();
  sessionStorage.removeItem(OTHER_KEY);
});

describe('Lưu guest token trong sessionStorage', () => {
  it('trả null khi chưa có token', () => {
    expect(getGuestToken()).toBeNull();
  });

  it('đọc được token vừa lưu', () => {
    setGuestToken('test-only-guest-a');

    expect(getGuestToken()).toBe('test-only-guest-a');
  });

  it('thay token cũ bằng token mới', () => {
    setGuestToken('test-only-guest-a');
    setGuestToken('test-only-guest-b');

    expect(getGuestToken()).toBe('test-only-guest-b');
  });

  it('xóa token và giữ nguyên dữ liệu khác', () => {
    sessionStorage.setItem(OTHER_KEY, 'keep-me');
    setGuestToken('test-only-guest-a');

    clearGuestToken();

    expect(getGuestToken()).toBeNull();
    expect(sessionStorage.getItem(OTHER_KEY)).toBe('keep-me');
  });

  it.each([
    null,
    undefined,
    '',
    '   ',
    123,
    {},
  ])('từ chối giá trị không hợp lệ: %j', (value) => {
    setGuestToken('test-only-guest-a');

    expect(() => setGuestToken(value)).toThrow(TypeError);
    expect(getGuestToken()).toBe('test-only-guest-a');
  });

  it('giữ token khi module được nạp lại', async () => {
    setGuestToken('test-only-guest-a');

    vi.resetModules();
    const reloadedModule = await import('@/lib/guest-token');

    expect(reloadedModule.getGuestToken()).toBe('test-only-guest-a');
  });

  it('báo lỗi nếu trình duyệt không cho lưu token', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new DOMException('Storage bị chặn.', 'SecurityError');
    });

    expect(() => setGuestToken('test-only-guest-a'))
      .toThrow('Storage bị chặn.');
  });
});