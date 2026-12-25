import crypto from 'node:crypto';
import { signServiceToken } from './service-token.js';

const DEFAULT_TIMEOUT_MS = 5000;
const DEFAULT_MAX_RETRIES = 3;
const DEFAULT_RETRY_DELAY_MS = 100;

function sleep(ms) {
  if (ms <= 0) {
    return Promise.resolve();
  }
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function fetchWithTimeout(fetchImpl, url, init, timeoutMs) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetchImpl(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timeout);
  }
}

export function createNotificationClient({
  baseUrl,
  getApiKey = () => process.env.NOTIFICATION_API_KEY || '',
  tokenSigner = signServiceToken,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxRetries = DEFAULT_MAX_RETRIES,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
  sleepImpl = sleep,
  logger,
} = {}) {
  const resolvedBaseUrl = baseUrl || process.env.NOTIFICATION_BASE_URL || '';

  async function postWithRetry(path, body, { requestId } = {}) {
    const resolvedRequestId = requestId || crypto.randomUUID();
    const url = `${resolvedBaseUrl}${path}`;

    for (let attempt = 1; attempt <= maxRetries; attempt++) {
      const token = await tokenSigner({
        aud: 'notification',
        scope: 'notifications:send',
      });

      try {
        const res = await fetchWithTimeout(
          fetchImpl,
          url,
          {
            method: 'POST',
            headers: {
              Accept: 'application/json',
              'Content-Type': 'application/json',
              'X-API-Key': getApiKey(),
              'X-Request-Id': resolvedRequestId,
              Authorization: `Bearer ${token}`,
            },
            body: JSON.stringify(body),
          },
          timeoutMs,
        );

        if (res.ok || res.status < 500 || attempt >= maxRetries) {
          return res;
        }

        logger?.warn(
          { requestId: resolvedRequestId, path, status: res.status, attempt },
          'Notification service returned 5xx; retrying',
        );
      } catch (err) {
        if (attempt >= maxRetries) {
          throw err;
        }
        logger?.warn(
          { requestId: resolvedRequestId, path, err: err?.message, attempt },
          'Notification service request failed; retrying',
        );
      }

      const backoffMs = retryDelayMs * 2 ** (attempt - 1);
      await sleepImpl(backoffMs);
    }

    throw new Error('Notification retry loop exhausted unexpectedly');
  }

  async function sendAndParse(path, body, errorLabel, options) {
    const res = await postWithRetry(path, body, options);
    if (!res.ok) {
      const error = new Error(`${errorLabel}: ${res.status}`);
      error.status = res.status;
      throw error;
    }
    return res.status === 204 ? null : res.json();
  }

  return {
    sendEmailVerification({ to, fullName, verifyUrl, requestId } = {}) {
      return sendAndParse(
        '/v1/notifications/email-verification',
        { to, fullName, verifyUrl },
        'Send email verification failed',
        { requestId },
      );
    },

    sendPasswordReset({ to, fullName, resetUrl, requestId } = {}) {
      return sendAndParse(
        '/v1/notifications/password-reset',
        { to, fullName, resetUrl },
        'Send password reset failed',
        { requestId },
      );
    },

    sendBookingConfirmation({ to, booking, tickets, requestId } = {}) {
      return sendAndParse(
        '/v1/notifications/booking-confirmation',
        { to, booking, tickets },
        'Send booking confirmation failed',
        { requestId },
      );
    },

    sendBookingCancellation({ to, booking, refundAmount, requestId } = {}) {
      const normalizedBooking =
        refundAmount !== undefined && booking && booking.refundAmount === undefined
          ? { ...booking, refundAmount }
          : booking;

      return sendAndParse(
        '/v1/notifications/booking-cancellation',
        { to, booking: normalizedBooking },
        'Send booking cancellation failed',
        { requestId },
      );
    },
  };
}

export const notificationClient = createNotificationClient();
