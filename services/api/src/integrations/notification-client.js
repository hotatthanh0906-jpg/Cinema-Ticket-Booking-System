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

export function createNotificationClient({
  baseUrl,
  apiKey,
  getApiKey = () => apiKey ?? process.env.NOTIFICATION_API_KEY ?? '',
  tokenSigner = signServiceToken,
  fetchImpl = fetch,
  timeoutMs = DEFAULT_TIMEOUT_MS,
  maxRetries = DEFAULT_MAX_RETRIES,
  retryDelayMs = DEFAULT_RETRY_DELAY_MS,
  jitterRatio = 0.2,
  sleepImpl = sleep,
  logger,
} = {}) {
  const resolvedBaseUrl = baseUrl || process.env.NOTIFICATION_BASE_URL || '';

  async function postWithRetry(path, body, { requestId } = {}) {
    const resolvedRequestId = requestId || crypto.randomUUID();
    const url = `${resolvedBaseUrl}${path}`;
    const totalAttempts = 1 + maxRetries;

    for (let attempt = 1; attempt <= totalAttempts; attempt++) {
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

        if (res.ok || res.status < 500 || attempt >= totalAttempts) {
          return res;
        }

        logger?.warn(
          { requestId: resolvedRequestId, path, status: res.status, attempt },
          'Notification service returned 5xx; retrying',
        );
      } catch (err) {
        if (attempt >= totalAttempts) {
          throw err;
        }
        logger?.warn(
          { requestId: resolvedRequestId, path, err: err?.message, attempt },
          'Notification service request failed; retrying',
        );
      }

      const baseDelay = retryDelayMs * 2 ** (attempt - 1);
      const jitter = Math.round(baseDelay * jitterRatio * Math.random());
      await sleepImpl(baseDelay + jitter);
    }

    throw new Error('Notification retry loop exhausted unexpectedly');
  }

  async function sendAndParse(path, body, errorLabel, options) {
    const res = await postWithRetry(path, body, options);
    if (!res.ok) {
      throw await toClientError(res, errorLabel);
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
      return sendAndParse(
        '/v1/notifications/booking-cancellation',
        { to, booking, refundAmount },
        'Send booking cancellation failed',
        { requestId },
      );
    },
  };
}

export const notificationClient = createNotificationClient();
