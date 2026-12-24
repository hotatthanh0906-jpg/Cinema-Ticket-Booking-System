import crypto from 'node:crypto';
import { z } from 'zod';

export const WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS = 300;
export const WEBHOOK_EVENT_TYPES = ['payment.succeeded', 'payment.failed', 'payment.refunded'];

export const paymentWebhookPayloadSchema = z.object({
  eventId: z.string().uuid('eventId phải là UUID hợp lệ'),
  type: z.enum(WEBHOOK_EVENT_TYPES, {
    message: 'Loại sự kiện webhook không hợp lệ',
  }),
  paymentId: z.string().uuid('paymentId phải là UUID hợp lệ'),
  bookingId: z.string().uuid('bookingId phải là UUID hợp lệ'),
  amount: z.number().int().positive(),
  currency: z.literal('VND'),
  occurredAt: z.string().datetime({ offset: true }),
});

/**
 * Ký webhook theo chuẩn `sha256=<hex>` trên chuỗi `<timestamp>.<rawBody>`.
 */
export function signWebhookPayload({ rawBody, timestamp, secret }) {
  if (!secret || typeof secret !== 'string') {
    throw new Error('WEBHOOK_HMAC_SECRET là bắt buộc để ký webhook');
  }
  const ts = String(timestamp);
  const bodyStr = Buffer.isBuffer(rawBody) ? rawBody.toString('utf8') : String(rawBody ?? '');
  const mac = crypto.createHmac('sha256', secret).update(`${ts}.${bodyStr}`).digest('hex');
  return `sha256=${mac}`;
}

/**
 * Xác minh chữ ký HMAC-SHA256 và timestamp (±300 giây) trên raw body.
 * So sánh an toàn thời gian bằng `crypto.timingSafeEqual`.
 */
export function verifyWebhookSignature({
  rawBody,
  timestampHeader,
  signatureHeader,
  secret,
  nowSeconds = Math.floor(Date.now() / 1000),
  toleranceSeconds = WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS,
}) {
  if (!secret || typeof secret !== 'string') {
    return { valid: false, reason: 'missing_secret' };
  }
  if (!timestampHeader || !signatureHeader) {
    return { valid: false, reason: 'missing_headers' };
  }

  const tsString = String(timestampHeader).trim();
  if (!/^\d+$/.test(tsString)) {
    return { valid: false, reason: 'invalid_timestamp' };
  }

  const timestamp = Number.parseInt(tsString, 10);
  if (Math.abs(nowSeconds - timestamp) > toleranceSeconds) {
    return { valid: false, reason: 'timestamp_expired' };
  }

  const sigString = String(signatureHeader).trim();
  if (!sigString.startsWith('sha256=')) {
    return { valid: false, reason: 'invalid_signature_format' };
  }

  const providedHex = sigString.slice('sha256='.length);
  if (!/^[0-9a-f]{64}$/i.test(providedHex)) {
    return { valid: false, reason: 'invalid_signature_format' };
  }

  const expectedSig = signWebhookPayload({ rawBody, timestamp: tsString, secret });
  const expectedHex = expectedSig.slice('sha256='.length);

  const providedBuf = Buffer.from(providedHex.toLowerCase(), 'utf8');
  const expectedBuf = Buffer.from(expectedHex.toLowerCase(), 'utf8');

  if (providedBuf.length !== expectedBuf.length) {
    return { valid: false, reason: 'signature_mismatch' };
  }

  const matches = crypto.timingSafeEqual(providedBuf, expectedBuf);
  return matches ? { valid: true, timestamp } : { valid: false, reason: 'signature_mismatch' };
}
