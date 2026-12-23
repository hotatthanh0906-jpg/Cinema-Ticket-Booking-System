import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { clearAccessToken, getAccessToken, setAccessToken, subscribeAuthChange } from '@/lib/auth';
import { getAuthSyncRuntime, disposeAuthSyncRuntime } from '@/lib/auth-sync-runtime';
import { writeAuthSyncState } from '@/lib/auth-sync-state';
import { createQueryClient } from '@/lib/query-client';
import { installAuthSyncEnvironment } from './helpers/auth-sync-environment';

let environment;
beforeEach(() => {
  disposeAuthSyncRuntime();
  clearAccessToken();
  localStorage.removeItem('cinema.auth.sync');
  environment = installAuthSyncEnvironment();
});
afterEach(() => {
  vi.restoreAllMocks();
  disposeAuthSyncRuntime();
  clearAccessToken();
  localStorage.removeItem('cinema.auth.sync');
  vi.unstubAllGlobals();
});

describe('Vòng đời đồng bộ phiên', () => {
  it.each(['insecure', 'locks', 'channel', 'uuid'])(
    'dùng cơ chế trong tab nếu thiếu khả năng %s',
    (feature) => {
      if (feature === 'insecure') vi.stubGlobal('isSecureContext', false);
      if (feature === 'locks') vi.stubGlobal('navigator', {});
      if (feature === 'channel') vi.stubGlobal('BroadcastChannel', undefined);
      if (feature === 'uuid') vi.stubGlobal('crypto', {});
      expect(getAuthSyncRuntime()).toBeNull();
      expect(environment.channels.size).toBe(0);
    },
  );

  it('tạo một runtime và đóng channel, listener đúng một lần', () => {
    const removed = vi.spyOn(window, 'removeEventListener');
    const first = getAuthSyncRuntime();
    expect(getAuthSyncRuntime()).toBe(first);
    expect(environment.channels.size).toBe(1);
    disposeAuthSyncRuntime();
    disposeAuthSyncRuntime();
    expect(environment.channels.size).toBe(0);
    expect(removed.mock.calls.filter(([name]) => name === 'storage')).toHaveLength(1);
  });

  it('storage event đổi phiên xóa token và dữ liệu riêng, refresh trong phiên giữ cache', () => {
    writeAuthSyncState({ sessionId: 'test-session-a', refreshId: null });
    getAuthSyncRuntime();
    setAccessToken('test-only-existing');
    const client = createQueryClient();
    client.setQueryData(['users', 'me'], { data: { fullName: 'Old user' } });
    const unsubscribe = subscribeAuthChange(() => client.clear());
    try {
      writeAuthSyncState({ sessionId: 'test-session-a', refreshId: 'test-refresh-b' });
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'cinema.auth.sync', storageArea: localStorage }),
      );
      expect(getAccessToken()).toBe('test-only-existing');
      expect(client.getQueryData(['users', 'me'])).toBeDefined();
      writeAuthSyncState({ sessionId: 'test-session-b', refreshId: null });
      window.dispatchEvent(
        new StorageEvent('storage', { key: 'cinema.auth.sync', storageArea: localStorage }),
      );
      expect(getAccessToken()).toBeNull();
      expect(client.getQueryData(['users', 'me'])).toBeUndefined();
    } finally {
      unsubscribe();
      client.clear();
    }
  });

  it('ghi nhận phiên mới của chính tab trước khi nhả khóa', async () => {
    writeAuthSyncState({ sessionId: 'test-session-a', refreshId: null });
    setAccessToken('test-only-existing');
    const runtime = getAuthSyncRuntime();
    const accept = vi.fn((_response, sessionId) => {
      expect(runtime.getSessionId()).toBe(sessionId);
      setAccessToken('test-only-new-login');
    });
    await runtime.runSessionOperation(async () => new Response(null, { status: 204 }), accept);
    expect(accept).toHaveBeenCalledTimes(1);
    expect(getAccessToken()).toBe('test-only-new-login');
  });
});
