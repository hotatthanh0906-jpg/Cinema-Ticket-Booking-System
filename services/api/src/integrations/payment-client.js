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

async function toClientError(res, fallbackPrefix) {
  let payload = null;
  try {
    payload = await res.json();
  } catch {
    payload = null;
  }
  const serverError = payload?.error;
  const message = serverError?.message || `${fallbackPrefix}: ${res.status}`;
  const error = new Error(message);
  error.status = res.status;
  error.code = serverError?.code;
  error.details = serverError?.details;
  return error;
}

export function createPaymentClient({
  baseUrl,
  apiKey,
  getApiKey = () => apiKey ?? process.env.PAYMENT_API_KEY ?? '',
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
        throw await toClientError(res, 'Create payment failed');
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
        throw await toClientError(res, 'Get payment failed');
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
        throw await toClientError(res, 'Simulate payment failed');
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
        throw await toClientError(res, 'Refund payment failed');
      }
      return res.json();
    },
  };
}

export const paymentClient = createPaymentClient();
