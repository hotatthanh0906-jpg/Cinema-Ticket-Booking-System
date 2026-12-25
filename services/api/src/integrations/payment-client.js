import crypto from 'node:crypto';
import { signServiceToken } from './service-token.js';

const DEFAULT_TIMEOUT_MS = 5000;

async function fetchWithTimeout(fetchImpl, url, init, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

export function createPaymentClient({
  baseUrl,
  getApiKey = () => process.env.PAYMENT_API_KEY || '',
  tokenSigner = signServiceToken,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
} = {}) {
  const resolvedBaseUrl = baseUrl || process.env.PAYMENT_BASE_URL || '';

  async function buildHeaders(scope, requestId) {
    const token = await tokenSigner({
      aud: 'payment',
      scope,
    });
    return {
      Accept: 'application/json',
      'Content-Type': 'application/json',
      'X-API-Key': getApiKey(),
      'X-Request-Id': requestId || crypto.randomUUID(),
      Authorization: `Bearer ${token}`,
    };
  }

  return {
    async createPayment({ bookingId, amount, currency = 'VND', requestId } = {}) {
      const res = await fetchWithTimeout(
        fetchImpl,
        `${resolvedBaseUrl}/v1/payments`,
        {
          method: 'POST',
          headers: await buildHeaders('payments:create', requestId),
          body: JSON.stringify({ bookingId, amount, currency }),
        },
        timeoutMs,
      );
      if (!res.ok) {
        const error = new Error(`Create payment failed: ${res.status}`);
        error.status = res.status;
        throw error;
      }
      return res.json();
    },

    async getPayment(id, { requestId } = {}) {
      const res = await fetchWithTimeout(
        fetchImpl,
        `${resolvedBaseUrl}/v1/payments/${id}`,
        {
          method: 'GET',
          headers: await buildHeaders('payments:read', requestId),
        },
        timeoutMs,
      );
      if (!res.ok) {
        const error = new Error(`Get payment failed: ${res.status}`);
        error.status = res.status;
        throw error;
      }
      return res.json();
    },

    async simulatePayment(id, outcomeOrOptions, { requestId: optRequestId } = {}) {
      const options =
        typeof outcomeOrOptions === 'string'
          ? { outcome: outcomeOrOptions }
          : outcomeOrOptions || {};
      const { outcome, failureReason, requestId = optRequestId } = options;

      const res = await fetchWithTimeout(
        fetchImpl,
        `${resolvedBaseUrl}/v1/payments/${id}/simulate`,
        {
          method: 'POST',
          headers: await buildHeaders('payments:simulate', requestId),
          body: JSON.stringify({ outcome, failureReason }),
        },
        timeoutMs,
      );
      if (!res.ok) {
        const error = new Error(`Simulate payment failed: ${res.status}`);
        error.status = res.status;
        throw error;
      }
      return res.json();
    },

    async refundPayment(id, amountOrOptions, { requestId: optRequestId } = {}) {
      const options =
        typeof amountOrOptions === 'number' ? { amount: amountOrOptions } : amountOrOptions || {};
      const { amount, requestId = optRequestId } = options;

      const res = await fetchWithTimeout(
        fetchImpl,
        `${resolvedBaseUrl}/v1/payments/${id}/refund`,
        {
          method: 'POST',
          headers: await buildHeaders('payments:refund', requestId),
          body: JSON.stringify({ amount }),
        },
        timeoutMs,
      );
      if (!res.ok) {
        const error = new Error(`Refund payment failed: ${res.status}`);
        error.status = res.status;
        throw error;
      }
      return res.json();
    },
  };
}

export const paymentClient = createPaymentClient();
