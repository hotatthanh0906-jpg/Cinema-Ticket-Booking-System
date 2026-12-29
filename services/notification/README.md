# Notification Service (`services/notification`)

Dịch vụ gửi email xác thực, đặt lại mật khẩu, xác nhận đặt vé (đính kèm mã QR cho từng vé) và hủy đặt chỗ qua SMTP (Mailpit khi chạy cục bộ). Không sử dụng CSDL riêng.

## Lệnh chính

- `npm run dev` – Chạy ở chế độ dev (`PORT` mặc định `3003`)
- `npm test` – Chạy kiểm thử Vitest

## Endpoint

- `GET /health` – Kiểm tra trạng thái service (công khai)
- `POST /v1/notifications/email-verification` – Gửi email xác thực (`202`, yêu cầu `X-API-Key` + JWT Ed25519 `aud=notification`, `scope=notifications:send`)
- `POST /v1/notifications/password-reset` – Gửi email đặt lại mật khẩu (`202`)
- `POST /v1/notifications/booking-confirmation` – Gửi email vé điện tử kèm QR PNG cho từng vé (`202`)
- `POST /v1/notifications/booking-cancellation` – Gửi email xác nhận hủy đặt chỗ (`202`)
