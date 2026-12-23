import { describe, expect, it } from 'vitest';
import {
  WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS,
  paymentWebhookPayloadSchema,
  signWebhookPayload,
  verifyWebhookSignature,
} from '../src/webhooks.js';

describe('Webhook HMAC signing & verification', () => {
  const secret = 'test-webhook-hmac-secret-32-bytes-minimum';
  const rawBody = JSON.stringify({
    eventId: '11111111-1111-4111-8111-111111111111',
    type: 'payment.succeeded',
    paymentId: '22222222-2222-4222-8222-222222222222',
    bookingId: '33333333-3333-4333-8333-333333333333',
    amount: 253000,
    currency: 'VND',
    occurredAt: '2026-12-20T12:33:00Z',
  });
  const nowSeconds = 1766233980;

  it('xác minh thành công khi chữ ký và timestamp hợp lệ', () => {
    const signature = signWebhookPayload({ rawBody, timestamp: nowSeconds, secret });
    const result = verifyWebhookSignature({
      rawBody,
      timestampHeader: String(nowSeconds),
      signatureHeader: signature,
      secret,
      nowSeconds,
    });

    expect(result).toEqual({ valid: true, timestamp: nowSeconds });
  });

  it('hỗ trợ rawBody dạng Buffer', () => {
    const buf = Buffer.from(rawBody, 'utf8');
    const signature = signWebhookPayload({ rawBody: buf, timestamp: nowSeconds, secret });
    const result = verifyWebhookSignature({
      rawBody: buf,
      timestampHeader: String(nowSeconds),
      signatureHeader: signature,
      secret,
      nowSeconds,
    });

    expect(result.valid).toBe(true);
  });

  it('từ chối khi chữ ký sai', () => {
    const signature = signWebhookPayload({ rawBody, timestamp: nowSeconds, secret });
    const tamperedSig = signature.slice(0, -1) + (signature.endsWith('0') ? '1' : '0');

    const result = verifyWebhookSignature({
      rawBody,
      timestampHeader: String(nowSeconds),
      signatureHeader: tamperedSig,
      secret,
      nowSeconds,
    });

    expect(result).toEqual({ valid: false, reason: 'signature_mismatch' });
  });

  it('từ chối khi rawBody bị sửa đổi dù chỉ 1 ký tự', () => {
    const signature = signWebhookPayload({ rawBody, timestamp: nowSeconds, secret });
    const tamperedBody = rawBody.replace('253000', '253001');

    const result = verifyWebhookSignature({
      rawBody: tamperedBody,
      timestampHeader: String(nowSeconds),
      signatureHeader: signature,
      secret,
      nowSeconds,
    });

    expect(result).toEqual({ valid: false, reason: 'signature_mismatch' });
  });

  it('từ chối khi thiếu prefix sha256= hoặc sai độ dài hex', () => {
    const signature = signWebhookPayload({ rawBody, timestamp: nowSeconds, secret });

    expect(
      verifyWebhookSignature({
        rawBody,
        timestampHeader: String(nowSeconds),
        signatureHeader: signature.replace('sha256=', ''),
        secret,
        nowSeconds,
      }),
    ).toEqual({ valid: false, reason: 'invalid_signature_format' });

    expect(
      verifyWebhookSignature({
        rawBody,
        timestampHeader: String(nowSeconds),
        signatureHeader: 'sha256=abcd',
        secret,
        nowSeconds,
      }),
    ).toEqual({ valid: false, reason: 'invalid_signature_format' });
  });

  it('từ chối khi timestamp cũ hơn 300 giây hoặc lệch tương lai quá 300 giây', () => {
    const oldTs = nowSeconds - WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS - 1;
    const oldSig = signWebhookPayload({ rawBody, timestamp: oldTs, secret });

    expect(
      verifyWebhookSignature({
        rawBody,
        timestampHeader: String(oldTs),
        signatureHeader: oldSig,
        secret,
        nowSeconds,
      }),
    ).toEqual({ valid: false, reason: 'timestamp_expired' });

    const futureTs = nowSeconds + WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS + 1;
    const futureSig = signWebhookPayload({ rawBody, timestamp: futureTs, secret });

    expect(
      verifyWebhookSignature({
        rawBody,
        timestampHeader: String(futureTs),
        signatureHeader: futureSig,
        secret,
        nowSeconds,
      }),
    ).toEqual({ valid: false, reason: 'timestamp_expired' });
  });

  it('từ chối khi thiếu header hoặc thiếu secret', () => {
    const signature = signWebhookPayload({ rawBody, timestamp: nowSeconds, secret });

    expect(
      verifyWebhookSignature({
        rawBody,
        timestampHeader: undefined,
        signatureHeader: signature,
        secret,
        nowSeconds,
      }),
    ).toEqual({ valid: false, reason: 'missing_headers' });

    expect(
      verifyWebhookSignature({
        rawBody,
        timestampHeader: String(nowSeconds),
        signatureHeader: signature,
        secret: '',
        nowSeconds,
      }),
    ).toEqual({ valid: false, reason: 'missing_secret' });
  });

  it('kiểm chứng schema payload webhook hợp lệ và từ chối type không hợp lệ', () => {
    const parsed = paymentWebhookPayloadSchema.safeParse(JSON.parse(rawBody));
    expect(parsed.success).toBe(true);

    const invalid = paymentWebhookPayloadSchema.safeParse({
      ...JSON.parse(rawBody),
      type: 'payment.unknown',
    });
    expect(invalid.success).toBe(false);
  });
});
