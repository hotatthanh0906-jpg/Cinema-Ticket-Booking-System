# Module Webhooks — tiếp nhận webhook thanh toán từ Payment service (task 4.2)

## Chức năng

- Nhận webhook thanh toán dạng **raw body** (`express.raw({ type: 'application/json', limit: '100kb' })`) để bảo toàn bytes gốc khi xác minh chữ ký.
- Xác minh chữ ký HMAC-SHA256 kèm `X-Webhook-Timestamp` (±300 giây) qua `verifyWebhookSignature` (`@cinema/shared/webhooks`); sai chữ ký hoặc hết hạn trả `401 INVALID_SIGNATURE`.
- Kiểm chứng payload bằng `paymentWebhookPayloadSchema` và kiểm tra khớp header `X-Webhook-Id` với `payload.eventId` (`422 VALIDATION_ERROR`).
- Chống xử lý lặp (idempotent) bằng `recordEventIfNew` (`ON CONFLICT DO NOTHING` trên bảng `webhook_events`); sự kiện trùng trả `200` `{ received: true, duplicate: true }`.
- Điều phối nghiệp vụ theo `type`: `payment.succeeded` → `confirmPayment`, `payment.failed` → `markPaymentFailed`, `payment.refunded` → `markRefunded`.

## Endpoint

| Method | Path | Xác thực | Ghi chú |
| --- | --- | --- | --- |
| `POST` | `/internal/webhooks/payment` | HMAC-SHA256 (`X-Webhook-Signature`, `X-Webhook-Timestamp`, `WEBHOOK_HMAC_SECRET`) | Gắn trước JSON parser và rate limit chung của `/api/v1` |

## Bảng dữ liệu (`migrations/005_webhooks.js`)

- `webhook_events`: lưu `event_id` (khóa duy nhất chống phát lại/trùng lặp) và `type` sự kiện.

## Cách kiểm thử

```bash
npm test --workspace=services/api -- payment-webhook webhooks-migration
```
