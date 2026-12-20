import { afterEach, describe, expect, it } from 'vitest';
import { createRefreshExchange } from '@/lib/auth-refresh-exchange';
import { ApiError } from '@/lib/api-error';

const exchanges = [];

function createChannelFactory() {
  const listeners = new Set();

  return (onMessage) => {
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
  };
}

function openExchange(options) {
  const exchange = createRefreshExchange({
    timeoutMs: 20,
    ...options,
  });

  exchanges.push(exchange);
  return exchange;
}

afterEach(() => {
  for (const exchange of exchanges.splice(0)) {
    exchange.close();
  }
});

describe('Trao đổi kết quả refresh giữa các tab', () => {
  it('hỏi lại được kết quả khi tab nhận đã bỏ lỡ thông báo ban đầu', async () => {
    const state = {
      sessionId: 'test-session-a',
      refreshId: 'test-refresh-a',
    };
    const options = {
      channelFactory: createChannelFactory(),
      readState: () => state,
    };
    const result = {
      ...state,
      ok: true,
      accessToken: 'test-only-access-token',
    };

    const sender = openExchange(options);
    sender.publishResult(result);

    const receiver = openExchange(options);
    const received = await receiver.requestResult(state);

    expect(received).toEqual(result);
    expect(received).not.toBe(result);
  });

  it.each([
    {
      sessionId: 'test-session-b',
      refreshId: 'test-refresh-b',
    },
    {
      sessionId: 'test-session-a',
      refreshId: 'test-refresh-b',
    },
  ])('bỏ kết quả cũ khi dấu mốc đổi thành %j', async (nextState) => {
    let state = {
      sessionId: 'test-session-a',
      refreshId: 'test-refresh-a',
    };
    const options = {
      channelFactory: createChannelFactory(),
      readState: () => state,
    };

    const sender = openExchange(options);

    sender.publishResult({
      ...state,
      ok: true,
      accessToken: 'test-only-old-token',
    });

    state = nextState;

    const receiver = openExchange(options);

    await expect(receiver.requestResult(state)).resolves.toBeNull();
  });

  it('đóng kênh giải phóng ngay lời gọi đang chờ', async () => {
    const state = {
      sessionId: 'test-session-a',
      refreshId: 'test-refresh-a',
    };

    const exchange = openExchange({
      channelFactory: createChannelFactory(),
      readState: () => state,
      timeoutMs: 1000,
    });

    let settled = false;

    const pending = exchange.requestResult(state).then((result) => {
      settled = true;
      return result;
    });

    exchange.close();

    await Promise.resolve();

    expect(settled).toBe(true);
    await expect(pending).resolves.toBeNull();
  });

  it('chia sẻ lỗi bằng DTO và loại stack cùng trường ngoài hợp đồng', async () => {
    const state = {
      sessionId: 'test-session-a',
      refreshId: 'test-refresh-a',
    };
    const options = {
      channelFactory: createChannelFactory(),
      readState: () => state,
    };
    const error = new ApiError({
      status: 401,
      code: 'REFRESH_REUSED',
      message: 'Phiên đăng nhập không còn hợp lệ.',
    });

    error.debug = 'test-only-extra-detail';

    const sender = openExchange(options);

    sender.publishResult({
      ...state,
      ok: false,
      error,
    });

    const receiver = openExchange(options);
    const received = await receiver.requestResult(state);

    expect(received).toMatchObject({
      ...state,
      ok: false,
      error: {
        status: 401,
        code: 'REFRESH_REUSED',
        message: 'Phiên đăng nhập không còn hợp lệ.',
        details: [],
        requestId: null,
      },
    });

    expect(received.error).not.toHaveProperty('stack');
    expect(received.error).not.toHaveProperty('debug');
  });
});
