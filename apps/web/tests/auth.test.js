import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';
import {
  getAccessToken,
  setAccessToken,
  clearAccessToken,
} from '@/lib/auth';

beforeEach(() => {
  clearAccessToken();
});

afterEach(() => {
  vi.restoreAllMocks();
  clearAccessToken();
});

describe('Lưu access token trong bộ nhớ', () => {
  it('trả null khi chưa có token', () => {
    expect(getAccessToken()).toBeNull();
  });

  it('đọc được token vừa lưu', () => {
    setAccessToken('test-only-token-a');

    expect(getAccessToken()).toBe('test-only-token-a');
  });

  it('thay token cũ bằng token mới', () => {
    setAccessToken('test-only-token-a');
    setAccessToken('test-only-token-b');

    expect(getAccessToken()).toBe('test-only-token-b');
  });

  it('xóa token khi kết thúc phiên', () => {
    setAccessToken('test-only-token-a');
    clearAccessToken();

    expect(getAccessToken()).toBeNull();
  });

  it.each([
    null,
    undefined,
    '',
    '   ',
    123,
    {},
  ])('từ chối giá trị không hợp lệ: %j', (value) => {
    setAccessToken('test-only-token-a');

    expect(() => setAccessToken(value)).toThrow(TypeError);
    expect(getAccessToken()).toBe('test-only-token-a');
  });

  it('không lưu token vào localStorage hoặc sessionStorage', () => {
    const storageWrite = vi.spyOn(Storage.prototype, 'setItem');

    setAccessToken('test-only-token-a');
    expect(getAccessToken()).toBe('test-only-token-a');

    clearAccessToken();

    expect(storageWrite).not.toHaveBeenCalled();
  });
});