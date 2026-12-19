# Notification Service (`services/notification`)

Dịch vụ gửi email xác thực, đặt lại mật khẩu và vé điện tử QR qua SMTP (Mailpit khi chạy cục bộ). Không sử dụng CSDL riêng.

## Lệnh chính

- `npm run dev` – Chạy ở chế độ dev (`PORT` mặc định `3003`)
- `npm test` – Chạy kiểm thử Vitest

## Endpoint hiện có

- `GET /health` – Kiểm tra trạng thái service
