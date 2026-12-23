import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '@/lib/api-error';
import { createRefreshExchange } from '@/lib/auth-refresh-exchange';
import { createRefreshCoordinator } from '@/lib/auth-refresh-coordinator';

const harnesses = [];

function createHarness() {
  let state = null;
  let nextId = 0;
  let lockTail = Promise.resolve();

  const listeners = new Set();
  const tabs = new Set();

  function readState() {
    return state === null ? null : { ...state };
  }

  function writeState(nextState) {
    state = { ...nextState };
  }

  function lock(callback) {
    const task = lockTail.then(() => callback());
    lockTail = task.catch(() => {});
    return task;
  }

  function channelFactory(onMessage) {
    listeners.add(onMessage);

    return {
      supported: true,

      publish(message) {
        const data = structuredClone(message);

        for (const listener of listeners) {
          if (listener !== onMessage) {
            Promise.resolve().then(() => {
              if (listeners.has(listener)) {
                listener(structuredClone(data));
              }
            });
          }
        }
      },

      close() {
        listeners.delete(onMessage);
      },
    };
  }

  const harness = {
    lock,
    readState,
    writeState,

    openTab() {
      const exchange = createRefreshExchange({
        channelFactory,
        readState,
        timeoutMs: 20,
      });

      const coordinator = createRefreshCoordinator({
        lock,
        readState,
        writeState,
        exchange,
        createId: () => `test-sync-${++nextId}`,
      });

      tabs.add(coordinator);
      return coordinator;
    },

    close() {
      for (const tab of tabs) {
        tab.close();
      }

      tabs.clear();
      listeners.clear();
    },
  };

  harnesses.push(harness);
  return harness;
}

afterEach(() => {
  for (const harness of harnesses.splice(0)) {
    harness.close();
  }
});

describe('Điều phối refresh giữa các tab', () => {
  it('hai tab cùng refresh chỉ gọi callback mạng một lần', async () => {
    const harness = createHarness();
    const firstTab = harness.openTab();
    const secondTab = harness.openTab();

    const network = vi.fn().mockResolvedValue('test-only-shared-token');

    await expect(
      Promise.all([firstTab.refresh(network), secondTab.refresh(network)]),
    ).resolves.toEqual(['test-only-shared-token', 'test-only-shared-token']);

    expect(network).toHaveBeenCalledTimes(1);
  });

  it('chia sẻ lỗi refresh và cho phép thử lại sau đó', async () => {
    const harness = createHarness();
    const firstTab = harness.openTab();
    const secondTab = harness.openTab();

    const network = vi
      .fn()
      .mockRejectedValueOnce(
        new ApiError({
          status: 401,
          code: 'REFRESH_REUSED',
          message: 'Phiên đăng nhập không còn hợp lệ.',
        }),
      )
      .mockResolvedValueOnce('test-only-recovered-token');

    const results = await Promise.allSettled([
      firstTab.refresh(network),
      secondTab.refresh(network),
    ]);

    for (const result of results) {
      expect(result.status).toBe('rejected');
      expect(result.reason).toBeInstanceOf(ApiError);
      expect(result.reason).toMatchObject({
        status: 401,
        code: 'REFRESH_REUSED',
      });
    }

    expect(network).toHaveBeenCalledTimes(1);

    await expect(firstTab.refresh(network)).resolves.toBe('test-only-recovered-token');

    expect(network).toHaveBeenCalledTimes(2);
  });

  it.each(['refresh', 'runSessionOperation'])(
    'hủy thao tác %s cũ nếu phiên thay đổi trong lúc chờ khóa',
    async (method) => {
      const harness = createHarness();

      harness.writeState({
        sessionId: 'test-session-a',
        refreshId: null,
      });

      const tab = harness.openTab();
      const network = vi.fn().mockResolvedValue('test-only-token');

      let release;

      const changingSession = harness.lock(async () => {
        await new Promise((resolve) => {
          release = resolve;
        });

        harness.writeState({
          sessionId: 'test-session-b',
          refreshId: null,
        });
      });

      await Promise.resolve();

      const pending = tab[method](network);
      const rejection = expect(pending).rejects.toMatchObject({
        name: 'AbortError',
      });

      release();

      await changingSession;
      await rejection;

      expect(network).not.toHaveBeenCalled();
    },
  );

  it('đổi dấu mốc khi thao tác phiên thành công', async () => {
    const harness = createHarness();
    const original = {
      sessionId: 'test-session-a',
      refreshId: 'test-refresh-a',
    };

    harness.writeState(original);

    const tab = harness.openTab();
    const response = new Response(null, { status: 204 });

    const result = await tab.runSessionOperation(async () => response);

    expect(result.response).toBe(response);
    expect(result.sessionId).not.toBe(original.sessionId);
    expect(harness.readState()).toEqual({
      sessionId: result.sessionId,
      refreshId: null,
    });
  });

  it('giữ dấu mốc khi máy chủ từ chối thao tác phiên', async () => {
    const harness = createHarness();
    const original = {
      sessionId: 'test-session-a',
      refreshId: 'test-refresh-a',
    };

    harness.writeState(original);

    const tab = harness.openTab();
    const response = Response.json(
      {
        error: {
          code: 'INVALID_CREDENTIALS',
          message: 'Thông tin đăng nhập không hợp lệ.',
          details: [],
        },
      },
      { status: 401 },
    );

    const result = await tab.runSessionOperation(async () => response);

    expect(result.response).toBe(response);
    expect(result.sessionId).toBe(original.sessionId);
    expect(harness.readState()).toEqual(original);
  });

  it('lưu token trước khi thao tác cookie tiếp theo nhận khóa', async () => {
    const harness = createHarness();
    const tab = harness.openTab();
    const events = [];
    const refreshing = tab.refresh(
      async () => 'test-only-token',
      (token) => events.push(token),
    );
    const logout = tab.runSessionOperation(
      async () => {
        expect(events).toEqual(['test-only-token']);
        return new Response(null, { status: 204 });
      },
      () => events.push('logged-out'),
    );
    await Promise.all([refreshing, logout]);
    expect(events).toEqual(['test-only-token', 'logged-out']);
  });

  it('tab nhận token dùng chung cũng nhận callback lưu token', async () => {
    const harness = createHarness();
    const first = harness.openTab();
    const second = harness.openTab();
    const accept = vi.fn();
    await Promise.all([
      first.refresh(async () => 'test-only-shared'),
      second.refresh(async () => 'test-only-unexpected', accept),
    ]);
    expect(accept).toHaveBeenCalledWith('test-only-shared', harness.readState().sessionId);
  });
});
