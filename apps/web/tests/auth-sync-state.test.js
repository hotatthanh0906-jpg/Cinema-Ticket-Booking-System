import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { readAuthSyncState, writeAuthSyncState } from '@/lib/auth-sync-state';

const STORAGE_KEY = 'cinema.auth.sync';

beforeEach(() => {
  localStorage.removeItem(STORAGE_KEY);
});

afterEach(() => {
  localStorage.removeItem(STORAGE_KEY);
});

describe('Dấu mốc đồng bộ phiên', () => {
  it('trả null khi chưa có dữ liệu', () => {
    expect(readAuthSyncState()).toBeNull();
  });

  it('lưu và đọc phiên chưa refresh', () => {
    const state = {
      sessionId: 'test-session-a',
      refreshId: null,
    };

    writeAuthSyncState(state);

    expect(readAuthSyncState()).toEqual(state);
  });

  it('lưu và đọc phiên đã refresh', () => {
    const state = {
      sessionId: 'test-session-a',
      refreshId: 'test-refresh-a',
    };

    writeAuthSyncState(state);

    expect(readAuthSyncState()).toEqual(state);
  });

  it.each([
    '{',
    'null',
    '{"sessionId":123,"refreshId":null}',
    '{"sessionId":"test-session-a","refreshId":[]}',
  ])('bỏ qua dữ liệu lưu sai cấu trúc: %s', (raw) => {
    localStorage.setItem(STORAGE_KEY, raw);

    expect(readAuthSyncState()).toBeNull();
  });

  it('chỉ ghi mã đánh dấu và loại trường token được truyền nhầm', () => {
    const state = {
      sessionId: 'test-session-a',
      refreshId: 'test-refresh-a',
    };

    writeAuthSyncState({
      ...state,
      accessToken: 'test-only-must-not-persist',
    });

    const raw = localStorage.getItem(STORAGE_KEY);

    expect(JSON.parse(raw)).toEqual(state);
    expect(raw).not.toContain('test-only-must-not-persist');
  });

  it('giữ dữ liệu cũ nếu trạng thái mới không hợp lệ', () => {
    const original = {
      sessionId: 'test-session-a',
      refreshId: null,
    };

    writeAuthSyncState(original);

    expect(() =>
      writeAuthSyncState({
        sessionId: 'test-session-b',
        refreshId: '',
      }),
    ).toThrow(TypeError);

    expect(readAuthSyncState()).toEqual(original);
  });
});
