# Mảng 4 – Thanh toán, vé, soát vé, báo cáo, hạ tầng (39 giờ)

Người phụ trách: **HTT** (nhóm xác nhận ngày 29/12/2026). Trạng thái task: xem [task-board](../task-board.md); trạng thái source/PR: xem [project-status](../project-status.md).

## Mục tiêu

Hoàn thiện vòng đời sau khi đặt: thanh toán giả lập, email vé QR, soát vé, thống kê; đồng thời lo hạ tầng để cả nhóm chạy chung một môi trường (Docker, CI, deploy) và bảo mật giữa các service.

## Task

Hạ tầng: 0.1, 0.2, 0.3, 0.4. BE: 4.1, 4.2, 4.3, 4.4, 4.5, 3.7, 3.8. FE: 5.5a, 6.5c, 6.6. Test: 7.3. Chi tiết và tuần dự kiến: `docs/ai/task-board.md`.

## Đọc trước

- `docs/spec/01-conventions.md`: mục 1 (cấu trúc repo), 2 (Git), 5 (OpenAPI).
- `docs/spec/03-api-contract.md`: mục 5 (vận hành, báo cáo), 7 (Payment và webhook), 8 (Notification), 9 (server-to-server).
- `docs/spec/05-env-and-seed.md`: toàn bộ (Docker Compose, biến môi trường, tạo khóa, lệnh, CI).
- `docs/spec/02-business-rules.md`: mục 7 (đặt chỗ, thanh toán, vé), 9 (soát vé), 10 (thống kê).
- `docs/ai/security-checklist.md`: mục 7 (server-to-server), 9 (bí mật, thư viện).
- `docs/ai/interfaces.md`: các dòng chủ sở hữu "Mảng 4".

## Bạn sở hữu

- Repo: khung monorepo, `docker-compose.yml`, Dockerfile từng service, GitHub Actions, deploy cloud, `.env.example`.
- Service: `services/payment` (CSDL `cinema_payment`), `services/notification` (không CSDL).
- Module dùng chéo: `integrations/service-token`, `integrations/payment-client`, `integrations/notification-client`, `modules/webhooks/payment.controller`.
- Endpoint Core: `POST /check-ins`, `GET /showtimes/:id/attendees`, `/reports/*`, `POST /internal/webhooks/payment`, `GET /health`.
- Bảng: `webhook_events` (Core, migration `005_webhooks`) và các bảng của Payment (`payments`, `refunds`, `webhook_outbox`, migration `services/payment/migrations/001_payments`).
- **PostgreSQL và Knex cho cả nhóm (task 0.2):** script khởi tạo database trong Docker Compose (hai database, extension, role), `knexfile.js` và `src/db.js` cho `services/api` và `services/payment` (đọc `DATABASE_URL`, `DB_SCHEMA`, `DB_SSL`, pool, `statement_timeout`, `knexSnakeCaseMappers`), script `migrate`, `migrate:rollback`, `seed`, entrypoint chạy migrate rồi seed, CSDL test. Làm xong và merge trong ngày 1 đến 3 để mọi mảng viết được migration. Thứ tự migration và seed: `docs/spec/04-database.md` mục 8.
- Front-end: bước thanh toán giả lập và trang vé QR (`QrTicket`), màn hình soát vé, dashboard báo cáo.

## Phụ thuộc

- Mọi người cần bạn ngay ngày 1–3: monorepo chạy được, `docker compose up` dựng được Postgres, API, Mailpit; CI xanh. Đây là việc ưu tiên số 1.
- Cần từ mảng 3: `booking.service` (`confirmPayment`, `markPaymentFailed`, `markRefunded`) để webhook gọi vào; dữ liệu `tickets`, `bookings` cho check-in và báo cáo. Chưa có thì viết webhook với stub.
- Cần từ mảng 1: middleware `authorize`, `scopeToCinema`, `lib/api.js`.
- Cấp cho mảng 3: `payment-client` và `notification-client` (đầu tuần 2).
- Cấp cho mảng 1: `notification-client` gửi email xác thực, đặt lại mật khẩu (đầu tuần 1, có thể chỉ ghi log trước).

## Ghi chú triển khai (Render và Vercel, gói free)

Đọc kỹ `docs/spec/05-env-and-seed.md` mục 7 và `docs/spec/04-database.md` mục 7 trước khi làm task 0.4.

- Nhóm chỉ dùng gói free: 3 Web Service Docker, 1 Postgres (một database, hai schema `core` và `payment` kèm role riêng), SPA trên Vercel.
- Mọi service đọc cổng từ `PORT` (Render đặt sẵn), schema từ `DB_SCHEMA`, và entrypoint chạy migrate (và seed khi `SEED_ON_START=true`) trước khi khởi động.
- `vercel.json` chuyển tiếp `/api` và `/share` sang Core API; FE gọi API bằng đường dẫn tương đối. Thêm cấu hình proxy tương ứng cho Vite (dev) và nginx (Docker Compose).
- Mailpit không chạy trên Render free; dùng SMTP của nhà cung cấp bên ngoài trên cloud.
- Giới hạn của gói free: service ngủ sau 15 phút không có request; hạn mức giờ chạy chung cả workspace, nên không dùng ping giữ thức; Postgres free hết hạn 30 ngày sau khi tạo và không có sao lưu. Tạo database cuối tuần 3 và ghi ngày hết hạn vào README.

## Thứ tự gợi ý

1. Tuần 1: 0.1 đến 0.4, đủ để cả nhóm dùng chung môi trường, deploy bản khung.
2. Tuần 2: 4.1, 4.2, 4.3, 4.5, 5.5a. Cuối tuần 2 thanh toán giả lập chạy trọn vẹn từ Core, qua Payment, webhook về Core.
3. Tuần 3: 4.4 (email vé QR), 3.7, 3.8, 6.5c, 6.6, 7.3, deploy bản cuối.

## Tiêu chí hoàn thành

- `docker compose up` từ máy sạch dựng đủ hệ thống, tự migrate và seed; `/health` của mỗi service trả trạng thái.
- CI chạy lint, test, coverage, kiểm tra OpenAPI, `npm audit` trên mỗi PR.
- Có URL công khai cho SPA và Swagger UI; biến môi trường cấu hình ở nền tảng, không có bí mật trong repo.
- Trên cloud đăng nhập và refresh phiên chạy được qua proxy cùng origin; README ghi ngày hết hạn của database và cách làm nóng ba service trước khi demo.
- Payment: tạo giao dịch, mô phỏng thành công hoặc thất bại, hoàn tiền; gửi webhook có chữ ký, retry khi Core không trả 2xx.
- Core: webhook sai chữ ký hoặc cũ hơn 5 phút bị 401; trùng `event_id` thì bỏ qua; token dịch vụ sai `aud` bị 401; API key so sánh an toàn thời gian.
- Email vé tới Mailpit có đủ thông tin và một mã QR cho mỗi vé; dữ liệu người dùng trong email được escape.
- Check-in: đúng cụm rạp, đúng khung giờ, quét lần hai trả 409, thao tác cập nhật có điều kiện một câu lệnh.
- Báo cáo đúng định nghĩa trong `02-business-rules.md` mục 10, manager chỉ thấy rạp mình.
- Dashboard hiển thị doanh thu, số vé, tỉ lệ lấp đầy; màn hình soát vé dùng được trên tablet.
- OpenAPI của từng service và README từng service được cập nhật.

## Test cần viết

- Unit: ký và xác minh HMAC (đúng, sai chữ ký, timestamp cũ), ký và xác minh token dịch vụ (sai `aud`, hết hạn, sai `scope`), mã QR và nội dung email, hàm gom báo cáo; mỗi module ≥ 8 case.
- Tích hợp: Payment (tạo, mô phỏng, hoàn tiền, webhook retry), webhook vào Core (hợp lệ, sai chữ ký, quá hạn, trùng event), check-in (thành công, đã dùng, sai rạp, ngoài khung giờ), từng endpoint báo cáo và phân quyền manager.
- Component (7.3): rà soát form, SeatMap, DataTable do các mảng khác viết, bổ sung nếu thiếu.

## Lỗi dễ mắc

- Ký HMAC trên body đã parse thay vì body thô.
- So sánh chữ ký bằng `===` thay vì `timingSafeEqual`.
- Token dịch vụ không có `aud` hoặc hạn quá dài; Payment giữ cả khóa riêng.
- Webhook không idempotent, hoặc Core trả 5xx khi trùng event.
- Gửi email đồng bộ trong request đặt vé làm treo giao dịch khi SMTP chậm.
- Check-in đọc rồi ghi hai bước, hai máy quét cùng lúc soát đôi.
- Báo cáo lấy trung bình các tỉ lệ thay vì tổng vé chia tổng ghế; nhóm theo ngày UTC thay vì giờ Việt Nam.
- Commit file `.env`, khóa `.pem`, hoặc để bí mật trong log CI.
- Gán cứng cổng 3001, 3002, 3003 thay vì đọc `PORT` nên Render không nhận ra service.
- Dùng tài khoản quản trị của Postgres cho ứng dụng thay vì role `core_app` và `payment_app`.
- Ping giữ thức định kỳ cho cả 3 service làm cạn hạn mức giờ chạy free trong tháng.

## Prompt khởi động mẫu

```text
Đọc AGENTS.md, docs/ai/slices/slice-4-operations.md và docs/ai/interfaces.md.
Tôi làm mảng 4, task 4.2: webhook ký HMAC từ Payment về Core, chống phát lại.
Tóm tắt phạm vi và nêu kế hoạch (file, cách lấy body thô, bảng webhook_events, các case lỗi, test). Chưa viết code.
```
