import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { apiFetch, refreshAccessToken } from '@/lib/api';
import { clearAccessToken, getAccessToken, setAccessToken } from '@/lib/auth';
import { REQUEST_TIMEOUT_MS, withRequestTimeout } from '@/lib/request-timeout';

beforeEach(() => {
  vi.useFakeTimers();
  clearAccessToken();
  vi.stubGlobal('fetch', vi.fn());
});
afterEach(() => {
  vi.useRealTimers();
  clearAccessToken();
  vi.unstubAllGlobals();
});

describe('Hạn chờ HTTP', () => {
  it('kết thúc dù fetch bỏ qua tín hiệu hủy và cho phép refresh lại', async () => {
    setAccessToken('test-only-existing');
    fetch.mockImplementationOnce(() => new Promise(() => {}));
    const rejected = expect(refreshAccessToken()).rejects.toMatchObject({
      name: 'ApiError',
      status: 0,
    });
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    await rejected;
    expect(getAccessToken()).toBe('test-only-existing');
    fetch.mockResolvedValueOnce(Response.json({ data: { accessToken: 'test-only-recovered' } }));
    await expect(refreshAccessToken()).resolves.toBe('test-only-recovered');
    expect(vi.getTimerCount()).toBe(0);
  });

  it('giữ hạn chờ khi headers đến nhưng body treo', async () => {
    fetch.mockResolvedValue({
      status: 200,
      ok: true,
      headers: new Headers(),
      json: () => new Promise(() => {}),
    });
    const rejected = expect(apiFetch('/movies')).rejects.toMatchObject({
      name: 'ApiError',
      status: 0,
    });
    await vi.advanceTimersByTimeAsync(REQUEST_TIMEOUT_MS);
    await rejected;
    expect(fetch.mock.calls[0][1].signal.aborted).toBe(true);
  });

  it('giữ nguyên lý do hủy của caller và dọn timer', async () => {
    const controller = new AbortController();
    const reason = new DOMException('test-only-cancel', 'AbortError');
    const pending = withRequestTimeout(() => new Promise(() => {}), controller.signal);
    const rejected = expect(pending).rejects.toBe(reason);
    controller.abort(reason);
    await rejected;
    expect(vi.getTimerCount()).toBe(0);
  });

  it('không gọi operation nếu signal đã bị hủy', async () => {
    const controller = new AbortController();
    controller.abort();
    const operation = vi.fn();
    await expect(withRequestTimeout(operation, controller.signal)).rejects.toMatchObject({
      name: 'AbortError',
    });
    expect(operation).not.toHaveBeenCalled();
    expect(vi.getTimerCount()).toBe(0);
  });
});
