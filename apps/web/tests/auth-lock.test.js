import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { withAuthLock } from '@/lib/auth-lock';
import { REQUEST_TIMEOUT_MS } from '@/lib/request-timeout';

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Khóa cookie theo origin', () => {
  it('yêu cầu khóa độc quyền và trả kết quả callback', async () => {
    const request = vi.fn((_name, _options, callback) => Promise.resolve(callback()));
    vi.stubGlobal('navigator', { locks: { request } });
    await expect(withAuthLock(() => 'test-result')).resolves.toBe('test-result');
    expect(request).toHaveBeenCalledWith(
      'cinema.auth.session',
      expect.objectContaining({ mode: 'exclusive', signal: expect.any(AbortSignal) }),
      expect.any(Function),
    );
    expect(vi.getTimerCount()).toBe(0);
  });

  it('hủy khi chờ khóa quá lâu và không chạy callback sau đó', async () => {
    const request = vi.fn(
      (_name, { signal }) =>
        new Promise((_, reject) => {
          signal.addEventListener('abort', () => reject(signal.reason), { once: true });
        }),
    );
    vi.stubGlobal('navigator', { locks: { request } });
    const callback = vi.fn();
    const rejected = expect(withAuthLock(callback)).rejects.toMatchObject({
      name: 'ApiError',
      status: 0,
    });
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    await rejected;
    expect(callback).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('giải phóng timer khi callback thất bại', async () => {
    vi.stubGlobal('navigator', {
      locks: { request: (_name, _options, callback) => Promise.resolve().then(callback) },
    });
    await expect(
      withAuthLock(() => {
        throw new Error('test-only-error');
      }),
    ).rejects.toThrow('test-only-error');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('vẫn chạy callback khi nền tảng không có Web Locks', async () => {
    vi.stubGlobal('navigator', {});
    await expect(withAuthLock(() => 42)).resolves.toBe(42);
    expect(vi.getTimerCount()).toBe(0);
  });
});
