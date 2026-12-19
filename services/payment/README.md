# Payment Service (`services/payment`)

Dịch vụ thanh toán giả lập, quản lý CSDL riêng `cinema_payment` và gửi webhook ký HMAC về Core API.

## Lệnh chính

- `npm run dev` – Chạy ở chế độ dev (`PORT` mặc định `3002`)
- `npm run migrate` / `npm run migrate:rollback` – Chạy hoặc lùi migration Knex
- `npm test` – Chạy kiểm thử Vitest

## Endpoint hiện có

- `GET /health` – Kiểm tra trạng thái service và kết nối CSDL `cinema_payment`
