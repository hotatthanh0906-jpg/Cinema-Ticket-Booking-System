import { signServiceToken } from './service-token.js';

const TIMEOUT_MS = 5000;

async function authHeader(scope) {
  const token = await signServiceToken({
    aud: process.env.SERVICE_TOKEN_AUDIENCE || 'payment',
    scope,
  });
  return `Bearer ${token}`;
}

function baseHeaders() {
  return {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'X-API-Key': process.env.PAYMENT_API_KEY || '',
    'X-Request-Id': crypto.randomUUID(),
  };
}

async function fetchWithTimeout(url, init) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

export function createPaymentClient({ baseUrl } = {}) {
  const resolvedBaseUrl = baseUrl || process.env.PAYMENT_BASE_URL || '';

  return {
    async createPayment({ bookingId, amount, currency = 'VND' }) {
      const res = await fetchWithTimeout(`${resolvedBaseUrl}/v1/payments`, {
        method: 'POST',
        headers: {
          ...baseHeaders(),
          Authorization: await authHeader('payments:create'),
        },
        body: JSON.stringify({ bookingId, amount, currency }),
      });
      if (!res.ok) {
        const error = new Error(`Create payment failed: ${res.status}`);
        error.status = res.status;
        throw error;
      }
      return res.json();
    },

    async getPayment(id) {
      const res = await fetchWithTimeout(`${resolvedBaseUrl}/v1/payments/${id}`, {
        method: 'GET',
        headers: {
          ...baseHeaders(),
          Authorization: await authHeader('payments:read'),
        },
      });
      if (!res.ok) {
        const error = new Error(`Get payment failed: ${res.status}`);
        error.status = res.status;
        throw error;
      }
      return res.json();
    },

    async simulatePayment(id, { outcome, failureReason }) {
      const res = await fetchWithTimeout(
        `${resolvedBaseUrl}/v1/payments/${id}/simulate`,
        {
          method: 'POST',
          headers: {
            ...baseHeaders(),
            Authorization: await authHeader('payments:simulate'),
          },
          body: JSON.stringify({ outcome, failureReason }),
        }
      );
      if (!res.ok) {
        const error = new Error(`Simulate payment failed: ${res.status}`);
        error.status = res.status;
        throw error;
      }
      return res.json();
    },

    async refundPayment(id, { amount }) {
      const res = await fetchWithTimeout(`${resolvedBaseUrl}/v1/payments/${id}/refund`, {
        method: 'POST',
        headers: {
          ...baseHeaders(),
          Authorization: await authHeader('payments:refund'),
        },
        body: JSON.stringify({ amount }),
      });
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
