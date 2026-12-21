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

## Migration tài khoản — task 1.1

`002_users` tạo `users`, `user_tokens`, `refresh_tokens` sau `001_cinemas`.
Các cột vai trò/trạng thái, bộ đếm đăng nhập, chủ sở hữu token, purpose và thời điểm
tạo/cập nhật đều bắt buộc. `role` mặc định `customer`, bộ đếm mặc định 0;
`status` mặc định `pending_verification` khi insert bỏ trường này. Truyền
`status = NULL` vẫn bị từ chối. Service đăng ký vẫn gán rõ `pending_verification`,
không dựa riêng vào default ở DB. Chi tiết NULL nằm trong
`docs/spec/04-database.md`, phần tài khoản.

`tests/integration/users-migration.test.js` dùng PostgreSQL thật qua
`TEST_DATABASE_URL`, chỉ nhận database `cinema_core_test`. Mỗi test tạo schema
riêng trong transaction, chạy lần lượt `001_cinemas.up` và `002_users.up`, rồi
rollback transaction để giữ nguyên các bảng của schema khác. CSDL test cần có
extension `citext` trong `public`, giống cấu hình CI hiện có.

Test kiểm tra NULL bắt buộc, default, CHECK vai trò/trạng thái/purpose, ràng buộc
vai trò–rạp, khóa ngoại, email citext không phân biệt hoa thường, UNIQUE token,
CASCADE và `down`/`up` trong schema riêng. Chạy từ thư mục gốc sau khi đã cấu hình
CSDL test:

```powershell
npm.cmd test --workspace=services/api -- tests/integration/users-migration.test.js
```

Chỉnh sửa `002_users` trong PR đang mở chỉ áp dụng khi tạo bảng mới. Nếu đã áp
dụng bản migration cũ ở một môi trường dùng chung, cần migration nâng cấp riêng
được nhóm thống nhất để cập nhật ràng buộc của các bảng đã tồn tại.
