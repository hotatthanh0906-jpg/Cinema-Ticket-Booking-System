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

Nhóm `/api/v1/auth/*` được khởi tạo ở `server.js`: await `createAuthDependencies`
rồi truyền `auth` vào factory `createServerApp`. Các endpoint đăng ký/xác minh/
gửi lại email, đăng nhập, refresh, quên/reset/đổi mật khẩu và logout dùng service,
repository, cookie và middleware thật. Đầu vào không hợp lệ trả lỗi validation/
xác thực tương ứng, thay vì 404 vì chưa mount.

Trước khi chạy cần cấu hình các biến đã có trong `.env.example`:
`JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, `ACCESS_TOKEN_TTL_SECONDS`,
`REFRESH_TOKEN_TTL_DAYS`, `COOKIE_SECURE`, `ALLOWED_ORIGINS`, `WEB_BASE_URL`.
Compose chuyển tiếp cả TTL refresh và cờ cookie; HTTP cục bộ dùng
`COOKIE_SECURE=false`, cloud HTTPS dùng `true`. Email đi qua Notification client
thật và cần các API key/khóa dịch vụ hiện có được cấu hình cho luồng gửi mail.

Kiểm tra composition auth (PostgreSQL test riêng đã migrate):

```powershell
npm.cmd test --workspace=services/api -- auth-entrypoint auth-dependencies --fileParallelism=false
```

## Bảo mật HTTP — task 1.6

Ứng dụng gắn Helmet; CSP của trang SSR được giữ nguyên. Swagger UI dùng script
cùng origin và vẫn chạy trên HTTP cục bộ; chỉ CSP của `/docs` tắt HTTPS upgrade
ở development/test. Production giữ HTTPS upgrade.

`createApiSecurity({ allowedOrigins })` trả router có CORS credentials, limiter
300 request/phút/IP và JSON parser 100kb. Chỉ mount tại `/api/v1`, sau webhook
raw body. `ALLOWED_ORIGINS` dùng chung với refresh/logout, bắt buộc trên production;
khi chưa cấu hình ở development/test dùng `http://localhost:5173,http://localhost:8080`.
Origin ngoài danh sách không nhận header CORS; refresh/logout vẫn trả 403 qua
middleware kiểm tra Origin riêng. Request không có Origin vẫn được xử lý ở các
route không yêu cầu Origin. Preflight hợp lệ trả 204 và không tiêu thụ hạn mức.

Auth router tự giới hạn đăng nhập 10 request/15 phút/IP trước validate và service,
độc lập với khóa tài khoản 5 lần sai mật khẩu. Response 429 có `Retry-After`
(số giây nguyên), `RateLimit`, `RateLimit-Policy`, lỗi JSON chuẩn và requestId.
Mỗi app/router có MemoryStore riêng; bộ đếm reset khi restart, chưa dùng chung
giữa nhiều replica. `TRUST_PROXY` phải là số lớp proxy tin cậy theo môi trường
(cục bộ 0, cloud theo cấu hình triển khai); không dùng `true` hoặc tin IP từ header
không kiểm chứng.

`createApp` dùng `mountRoutes` để gắn webhook và các router API. Khung route dùng
`createApiSecurity` làm apiRouter chung, áp dụng bảo mật trước auth, seat-status
và seat-hold; không gắn trùng limiter hoặc JSON parser. Có thể truyền dependency
auth qua `createApp({ auth })` hoặc các tham số `authService`, `setRefreshCookie`,
`refreshService`, `passwordService`, `clearRefreshCookie`, `authenticate` hiện có;
cả hai dùng chung `allowedOrigins`. Không tự tạo service giả.
Chi tiết chữ ký nằm trong `docs/ai/interfaces.md`.

Kiểm thử bảo mật HTTP bằng Supertest, không cần DB cho riêng bộ này:

```powershell
npm.cmd test --workspace=services/api -- api-security security-config refresh-config auth-openapi
```

## Ghi log an toàn — task 7.5

`createApp` dùng `createHttpLogger` chung cho mọi route. HTTP log chỉ ghi
`requestId`, request `{ id, method, url }` và response `{ statusCode }`;
`url` giữ đường dẫn và bỏ toàn bộ query string. Không serialize headers/body
của request hoặc response, nên cookie `Set-Cookie`, Authorization, token khách
và API key không đi vào HTTP log, kể cả khi truyền logger tùy chỉnh.

Logger mặc định của app và `server.js` đều dùng `createLogger` để che các trường
mật khẩu/token, headers/body và đối tượng lỗi khi ghi log ứng dụng. Response
vẫn trả cookie/token đúng hợp đồng; `X-Request-Id` tiếp tục được trả lại và ghi
trong log để truy vết. Khi thêm log mới, dùng metadata cho phép và thông điệp
cố định, không ghép dữ liệu nhạy cảm vào chuỗi log.

Kiểm tra qua HTTP app thật và các helper, chỉ dùng marker giả:

```powershell
npm.cmd test --workspace=services/api -- security-verification http-logger logger.test --fileParallelism=false
```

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

## Seed tài khoản demo — task 1.1

`seeds/02_users.js` chạy sau `01_catalog.js` và trước `03_bookings.js` khi gọi
`npm run seed`. Seed tạo 7 tài khoản theo `docs/spec/05-env-and-seed.md`:

| Email | Vai trò | Cụm rạp |
| --- | --- | --- |
| `admin@cinema.test` | admin | Không gắn rạp (`cinemaId: null`) |
| `manager.hcm@cinema.test`, `staff.hcm@cinema.test` | manager, staff | Cinema Quận 1 |
| `manager.hn@cinema.test`, `staff.hn@cinema.test` | manager, staff | Cinema Cầu Giấy |
| `an@example.test`, `binh@example.test` | customer | Không gắn rạp (`cinemaId: null`) |

Tài khoản mới có `status: active`, `email_verified_at` và có thể đăng nhập ngay.
Mật khẩu lấy từ `SEED_DEMO_PASSWORD`, kiểm tra bằng schema mật khẩu dùng chung,
băm bcrypt cost 12; seed không có mật khẩu dự phòng và không ghi mật khẩu ra log.
Cần cung cấp biến này trước khi chạy seed (Compose truyền biến đã cấu hình).

Email là khóa nhận diện không phân biệt hoa/thường. Seed chỉ thêm tài khoản còn
thiếu bằng `ON CONFLICT DO NOTHING`, không cập nhật tài khoản có sẵn: mật khẩu,
hồ sơ, vai trò/rạp, trạng thái khóa/xác thực và timestamps đều giữ nguyên. Đổi
`SEED_DEMO_PASSWORD` chỉ ảnh hưởng tài khoản được thêm mới. Khi thiếu rạp mà một
tài khoản mới cần tham chiếu, seed báo chạy `01_catalog.js` trước và không thêm
một phần danh sách. Khi đủ tài khoản, đổi tên rạp không làm seed chạy lại bị lỗi.

Integration test dùng PostgreSQL `cinema_core_test`, schema riêng trong transaction
rollback, chạy catalog/users seed rồi kiểm tra seed hai lần và đăng nhập cả 7 tài
khoản qua service/repository/cookie/middleware thật của `createServerApp`:

```powershell
npm.cmd test --workspace=services/api -- seed-users
```
