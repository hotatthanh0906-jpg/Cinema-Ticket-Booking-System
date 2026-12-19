# Core API Service (`services/api`)

Dịch vụ lõi quản lý tài khoản, danh mục phim/rạp/suất chiếu, giữ ghế, đặt chỗ, soát vé, báo cáo và nhận webhook từ Payment.

## Lệnh chính

- `npm run dev` – Chạy ở chế độ dev (`PORT` mặc định `3001`)
- `npm run migrate` / `npm run migrate:rollback` – Chạy hoặc lùi migration Knex
- `npm run seed` – Nạp dữ liệu mẫu
- `npm run db:test:reset` – Đặt lại và migrate CSDL test `cinema_core_test`
- `npm test` / `npm run test:coverage` – Chạy kiểm thử Vitest

## Endpoint hiện có

- `GET /health` – Kiểm tra trạng thái service và kết nối CSDL `cinema_core`
