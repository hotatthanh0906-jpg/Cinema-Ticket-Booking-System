# Mảng 1 – Tài khoản, phân quyền, khung ứng dụng (39 giờ)

Người phụ trách: **PHTA** (nhóm xác nhận ngày 29/12/2026). Trạng thái task: xem [task-board](../task-board.md); trạng thái source/PR: xem [project-status](../project-status.md).

## Mục tiêu

Mọi người đăng ký, đăng nhập, giữ phiên an toàn và bị chặn đúng quyền. Dựng khung front-end (router, lớp gọi API, định dạng, route guard) và bộ middleware mà cả nhóm dùng. Đây là mảng cả nhóm phụ thuộc sớm nhất.

## Task

BE: 1.1, 1.2, 1.3, 1.4, 1.5, 1.6. FE: 5.1, 5.2, 5.7, 6.1, 6.5a. Test và báo cáo: 7.1, 7.5, 8.1. Chi tiết và tuần dự kiến: `docs/ai/task-board.md`.

## Đọc trước

- `docs/spec/02-business-rules.md`: mục 1 (vai trò, phạm vi quyền), mục 2 (tài khoản và phiên).
- `docs/spec/03-api-contract.md`: mục 1 (xác thực), mục 2 (auth và người dùng), mục 6 (mẫu đăng nhập).
- `docs/spec/04-database.md`: nhóm bảng Tài khoản.
- `docs/ai/security-checklist.md`: mục 1, 2, 3, 5.
- `docs/ai/interfaces.md`: các dòng chủ sở hữu "Mảng 1".

## Bạn sở hữu

- Endpoint: `/auth/*` và `/users/*`.
- Bảng: `users`, `user_tokens`, `refresh_tokens` (bảng `cinemas` thuộc mảng 2, tạo ở migration `001_cinemas`).
- Middleware: `authenticate`, `authorize`, `scopeToCinema`, `validate`, `rateLimit`, `error-handler`, `AppError`, request-id.
- Front-end: `lib/api.js`, `lib/format.js`, `useAuth`, `RequireRole`, trang tài khoản, layout admin, trang quản lý người dùng.
- Migration `002_users` và seed `seeds/02_users.js` (7 tài khoản demo, mật khẩu từ `SEED_DEMO_PASSWORD`). Seed người dùng chạy **sau** seed danh mục vì staff và manager gắn với cụm rạp (tìm theo `cinemas.name`).

## Phụ thuộc

- Cần từ mảng 4 ngay ngày đầu: khung monorepo và `services/api` chạy được (task 0.1, 0.2), và `notification-client` để gửi email xác thực, đặt lại mật khẩu. Chưa có thì dùng stub chỉ ghi log.
- Cần từ mảng 2: migration `001_cinemas` và seed `01_catalog.js` (để seed người dùng tìm được cụm rạp). Knex, `knexfile.js` và script migrate, seed do mảng 4 cài đặt (task 0.2); bạn chỉ viết migration và seed của bảng mình.
- Cấp cho mọi mảng: middleware (cuối tuần 1 hoặc đầu tuần 2) và `lib/api.js`, `lib/format.js`, `RequireRole` (cuối tuần 1). Trong lúc chờ, các mảng khác dùng bản giả: `req.user` cố định, `apiFetch` đơn giản.

## Thứ tự gợi ý

1. Ngày 1–2: `AppError`, error handler, `validate`, request-id, pino-http (gộp trong 1.2); khung web 5.1; chốt các stub để mảng khác dùng.
2. Tuần 1: 1.1, 1.2, 5.2 (kể cả tự refresh một lần khi gặp 401).
3. Tuần 2: 1.3, 1.5, 1.4, 1.6, 5.7.
4. Tuần 3: 6.1, 6.5a, test, báo cáo, chạy danh sách bảo mật (7.5).

## Tiêu chí hoàn thành

- Đăng ký, xác thực email (đọc link từ Mailpit), đăng nhập, refresh khi tải lại trang, đăng xuất đều chạy trên bản `docker compose up`.
- Dùng lại refresh token cũ thì 401 `REFRESH_REUSED` và mọi phiên cùng họ bị đăng xuất.
- 5 vai trò bị chặn đúng; staff và manager không đụng được dữ liệu rạp khác; sai quyền sở hữu trả 404.
- Response lỗi đúng định dạng chuẩn, có `requestId`, không lộ chi tiết nội bộ.
- Route guard FE chặn đúng vai trò (nhưng không thay thế kiểm tra ở server).
- OpenAPI có đủ endpoint của mảng; README của module auth.

## Test cần viết

- Unit: băm và so sánh mật khẩu, tạo và verify JWT (sửa payload, hết hạn, `alg: none`), tạo và băm token, quy tắc mật khẩu; mỗi module ≥ 8 case.
- Tích hợp: mỗi endpoint auth có một case thành công và một case lỗi (401, 403, 409, 422, 429); xoay vòng và phát hiện dùng lại refresh token; khóa tài khoản sau 5 lần sai; `authorize` và `scopeToCinema`.
- Component: biểu mẫu đăng nhập hoặc đăng ký hiển thị lỗi 422 đúng trường.
- Bảo mật (7.5): chạy toàn bộ `docs/ai/security-checklist.md` và ghi kết quả.

## Lỗi dễ mắc

- Lưu access token trong `localStorage`; quên `credentials: 'include'` cho `/auth/*`.
- Cho FE gọi thẳng URL tuyệt đối của API: trên cloud SPA (Vercel) và API (Render) khác site nên cookie `SameSite=Strict` không được gửi. Dùng đường dẫn tương đối `/api/v1` qua proxy (xem `docs/spec/05-env-and-seed.md`, mục 7.1).
- Quên xoay vòng token, hoặc lưu refresh token gốc thay vì băm.
- Trả khác nhau giữa "sai email" và "sai mật khẩu", làm lộ email có tồn tại.
- Khi refresh đồng thời từ nhiều tab hoặc nhiều request 401: phải gộp thành một lần refresh.
- Để lộ `password_hash` trong DTO.

## Prompt khởi động mẫu

```text
Đọc AGENTS.md, docs/ai/slices/slice-1-accounts.md và docs/ai/interfaces.md.
Tôi làm mảng 1, task 1.3: refresh token xoay vòng và phát hiện dùng lại.
Tóm tắt phạm vi và nêu kế hoạch (file, schema zod, các case lỗi, test). Chưa viết code.
```
