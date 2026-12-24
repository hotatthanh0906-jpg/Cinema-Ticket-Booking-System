import { signServiceToken } from './service-token.js';

const TIMEOUT_MS = 5000;
const MAX_RETRIES = 3;

async function authHeader(scope) {
  const token = await signServiceToken({
    aud: process.env.SERVICE_TOKEN_AUDIENCE || 'notification',
    scope,
  });
  return `Bearer ${token}`;
}

function baseHeaders() {
  return {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'X-API-Key': process.env.NOTIFICATION_API_KEY || '',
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

async function postWithRetry(url, init, attempt = 1) {
  const res = await fetchWithTimeout(url, init);
  if (res.ok || res.status < 500 || attempt >= MAX_RETRIES) {
    return res;
  }
  return postWithRetry(url, init, attempt + 1);
}

export function createNotificationClient({ baseUrl } = {}) {
  const resolvedBaseUrl = baseUrl || process.env.NOTIFICATION_BASE_URL || '';

  return {
    async sendEmailVerification({ to, fullName, verifyUrl }) {
      const res = await postWithRetry(`${resolvedBaseUrl}/v1/notifications/email-verification`, {
        method: 'POST',
        headers: {
          ...baseHeaders(),
          Authorization: await authHeader('notifications:send'),
        },
        body: JSON.stringify({ to, fullName, verifyUrl }),
      });
      if (!res.ok) {
        const error = new Error(`Send email verification failed: ${res.status}`);
        error.status = res.status;
        throw error;
      }
      return res.status === 204 ? null : res.json();
    },

    async sendPasswordReset({ to, fullName, resetUrl }) {
      const res = await postWithRetry(`${resolvedBaseUrl}/v1/notifications/password-reset`, {
        method: 'POST',
        headers: {
          ...baseHeaders(),
          Authorization: await authHeader('notifications:send'),
        },
        body: JSON.stringify({ to, fullName, resetUrl }),
      });
      if (!res.ok) {
        const error = new Error(`Send password reset failed: ${res.status}`);
        error.status = res.status;
        throw error;
      }
      return res.status === 204 ? null : res.json();
    },

    async sendBookingConfirmation({ to, booking, tickets }) {
      const res = await postWithRetry(`${resolvedBaseUrl}/v1/notifications/booking-confirmation`, {
        method: 'POST',
        headers: {
          ...baseHeaders(),
          Authorization: await authHeader('notifications:send'),
        },
        body: JSON.stringify({ to, booking, tickets }),
      });
      if (!res.ok) {
        const error = new Error(`Send booking confirmation failed: ${res.status}`);
        error.status = res.status;
        throw error;
      }
      return res.status === 204 ? null : res.json();
    },

    async sendBookingCancellation({ to, booking, refundAmount }) {
      const res = await postWithRetry(`${resolvedBaseUrl}/v1/notifications/booking-cancellation`, {
        method: 'POST',
        headers: {
          ...baseHeaders(),
          Authorization: await authHeader('notifications:send'),
        },
        body: JSON.stringify({ to, booking, refundAmount }),
      });
      if (!res.ok) {
        const error = new Error(`Send booking cancellation failed: ${res.status}`);
        error.status = res.status;
        throw error;
      }
      return res.status === 204 ? null : res.json();
    },
  };
}

export const notificationClient = createNotificationClient();
