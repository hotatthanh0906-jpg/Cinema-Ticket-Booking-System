# Payment Service (`services/payment`)

Dịch vụ thanh toán giả lập, quản lý CSDL riêng `cinema_payment` và ghi sự kiện vào `webhook_outbox` để gửi webhook ký HMAC về Core API.

## Lệnh chính

- `npm run dev` – Chạy ở chế độ dev (`PORT` mặc định `3002`)
- `npm run migrate` / `npm run migrate:rollback` – Chạy hoặc lùi migration Knex (`001_payments`)
- `npm test` – Chạy kiểm thử Vitest (tự chạy thêm integration test PostgreSQL khi có `PAYMENT_DATABASE_URL`)

## Bảng dữ liệu (`cinema_payment`)

- `payments`: Giao dịch thanh toán (`pending` → `succeeded` / `failed`; `succeeded` → `refunded`)
- `refunds`: Lịch sử hoàn tiền gắn với `payments`
- `webhook_outbox`: Hàng đợi sự kiện webhook (`payment.succeeded`, `payment.failed`, `payment.refunded`)

## Endpoint

- `GET /health` – Kiểm tra trạng thái service và kết nối CSDL `cinema_payment`
- `POST /v1/payments` – Tạo giao dịch (`bookingId`, `amount`, `currency: 'VND'`) → `201`
- `GET /v1/payments/:id` – Lấy trạng thái giao dịch → `200`
- `POST /v1/payments/:id/simulate` – Mô phỏng thanh toán (`outcome: 'success' | 'failed'`) → `202`
- `POST /v1/payments/:id/refund` – Hoàn tiền (`amount`) cho giao dịch `succeeded` → `202`
