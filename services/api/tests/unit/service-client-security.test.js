import { afterEach, describe, expect, it, vi } from 'vitest';
import { createPaymentClient } from '../../src/integrations/payment-client.js';
import { createNotificationClient } from '../../src/integrations/notification-client.js';

afterEach(() => vi.useRealTimers());

describe('7.5 outgoing service requests', () => {
  it.each([
    ['payment', 'payments:create'],
    ['notification', 'notifications:send'],
  ])(
    'propagates requestId and service credentials to %s with the required scope',
    async (kind, scope) => {
      const tokenSigner = vi.fn().mockResolvedValue('test-only-token');
      const fetchImpl = vi
        .fn()
        .mockResolvedValue({ ok: true, status: 200, json: async () => ({ data: {} }) });
      const options = {
        baseUrl: 'https://service.example.test',
        apiKey: 'test-only-key',
        tokenSigner,
        fetchImpl,
      };
      if (kind === 'payment') {
        await createPaymentClient(options).createPayment({
          bookingId: 'test-only-booking',
          amount: 80000,
          requestId: 'task75-request',
        });
      } else {
        await createNotificationClient(options).sendPasswordReset({
          to: 'test@example.test',
          resetUrl: 'https://cinema.example.test/reset',
          requestId: 'task75-request',
        });
      }
      expect(tokenSigner).toHaveBeenCalledExactlyOnceWith({ aud: kind, scope });
      expect(fetchImpl).toHaveBeenCalledWith(
        expect.stringMatching(/^https:\/\/service\.example\.test\/v1\//),
        expect.objectContaining({
          headers: expect.objectContaining({
            'X-Request-Id': 'task75-request',
            'X-API-Key': 'test-only-key',
            Authorization: 'Bearer test-only-token',
          }),
          signal: expect.any(AbortSignal),
        }),
      );
    },
  );

  it.each(['payment', 'notification'])(
    'aborts a %s request that never returns headers',
    async (kind) => {
      vi.useFakeTimers();
      const fetchImpl = vi.fn(
        (_url, { signal }) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener(
              'abort',
              () => reject(new DOMException('test-only timeout', 'AbortError')),
              { once: true },
            );
          }),
      );
      const options = {
        baseUrl: 'https://service.example.test',
        apiKey: 'test-only-key',
        tokenSigner: async () => 'test-only-token',
        fetchImpl,
        timeoutMs: 50,
        maxRetries: 0,
      };
      const pending =
        kind === 'payment'
          ? createPaymentClient(options).createPayment({
              bookingId: 'test-only-booking',
              amount: 80000,
            })
          : createNotificationClient(options).sendPasswordReset({ to: 'test@example.test' });
      const assertion = expect(pending).rejects.toMatchObject({ name: 'AbortError' });
      await vi.advanceTimersByTimeAsync(51);
      await assertion;
      expect(fetchImpl).toHaveBeenCalledTimes(1);
      expect(vi.getTimerCount()).toBe(0);
    },
  );

  it('keeps the requestId across bounded notification retries', async () => {
    const fetchImpl = vi.fn().mockResolvedValue({ ok: false, status: 503, json: async () => ({}) });
    const sleepImpl = vi.fn().mockResolvedValue(undefined);
    const client = createNotificationClient({
      baseUrl: 'https://service.example.test',
      apiKey: 'test-only-key',
      tokenSigner: async () => 'test-only-token',
      fetchImpl,
      sleepImpl,
      maxRetries: 2,
      retryDelayMs: 1,
      jitterRatio: 0,
    });
    await expect(
      client.sendPasswordReset({ to: 'test@example.test', requestId: 'task75-retry' }),
    ).rejects.toMatchObject({ status: 503 });
    expect(fetchImpl).toHaveBeenCalledTimes(3);
    expect(sleepImpl.mock.calls).toEqual([[1], [2]]);
    expect(
      fetchImpl.mock.calls.every(([, init]) => init.headers['X-Request-Id'] === 'task75-retry'),
    ).toBe(true);
  });
});
