# E2E Playwright (Docker Compose)

Bộ test Playwright nằm trong `e2e/` và chạy trực tiếp trên stack `docker compose`. Tài liệu được đối chiếu ngày 29/12/2026; xem [project-status](../docs/ai/project-status.md) để phân biệt source và kết quả đã chạy.

## 1. Cài đặt và dựng stack Docker Compose

```powershell
npm ci
npx playwright install chromium
docker compose up -d --build --wait
```

Mặc định các service dùng:

- Web + Nginx reverse proxy: `http://localhost:8080`
- Mailpit web/API: `http://localhost:8025`
- PostgreSQL: container `cinema_postgres` (cổng host `${POSTGRES_PORT:-5432}` theo Compose, DB `cinema_core`)

> Lưu ý: file `.env` local phải có giá trị thật (không phải `<placeholder>`) cho các biến S2S (`PAYMENT_API_KEY`, `NOTIFICATION_API_KEY`, `WEBHOOK_HMAC_SECRET`, `SERVICE_TOKEN_PRIVATE_KEY`, `SERVICE_TOKEN_PUBLIC_KEY`) và **không** đặt `SERVICE_TOKEN_AUDIENCE`.

## 2. Biến môi trường hỗ trợ

| Biến | Mặc định | Mục đích |
| --- | --- | --- |
| `E2E_BASE_URL` | `http://localhost:8080` | URL ứng dụng SPA/proxy cần test. |
| `E2E_MAILPIT_URL` | `http://localhost:8025` | URL Mailpit để đọc email xác thực tài khoản. |
| `E2E_DEMO_PASSWORD` | Ngẫu nhiên theo lần chạy | Mật khẩu dùng khi tạo tài khoản `admin`/`staff` tạm trong DB local (không commit giá trị). |
| `E2E_POSTGRES_CONTAINER` | `cinema_postgres` | Tên container PostgreSQL local khi nâng quyền user tạm. |
| `POSTGRES_USER` | `cinema_admin` | User PostgreSQL local. |
| `POSTGRES_DB` | `cinema_core` | Database core local. |

> `e2e/helpers/e2e-support.js` **từ chối** nâng quyền DB trực tiếp nếu `E2E_BASE_URL` không phải `localhost`/`127.0.0.1`/`::1`. Helper tạo tài khoản tạm riêng cho lần chạy E2E cục bộ. Seed demo `02_users.js` đang chờ PR #89; khi seed merge, helper vẫn giữ trách nhiệm cô lập dữ liệu test, không dùng trực tiếp tài khoản demo.

## 3. Chạy E2E

```powershell
npm run test:e2e
```

## 4. Cách chuẩn bị suất/ghế và tránh đụng dữ liệu / rate limit

- Mỗi lần chạy đều tạo tên rạp, phòng, phim, email và suffix `Date.now()-random` riêng nên không đụng nhau.
- Test `guest` và `customer` tự quét `GET /api/v1/showtimes?pageSize=100` để chọn suất `on_sale` còn cách hiện tại `> 4.5 giờ` (đủ điều kiện hủy vé `>= 4 giờ`) và còn `2` ghế thường liền kề trống.
- Test `operations` tự tạo rạp/phòng/suất mới bắt đầu sau `30 phút` (nằm trong cửa sổ soát vé `60 phút` trước giờ chiếu nhưng vẫn chưa qua giờ bắt đầu).
- Rate limit:
  - Tra cứu/hủy vé giới hạn `5 lần/phút/IP`. Chạy 2 lần liên tiếp (mỗi lần 1 tra cứu + 1 hủy = 4 request) sẽ nằm trong ngưỡng; nếu chạy 3+ lần trong 60 giây cần chờ hết cửa sổ.
  - Đăng nhập giới hạn `10 lần/15 phút/IP`. Mỗi lần chạy `npm run test:e2e` hiện dùng 5 lần đăng nhập (`customer`, `admin`, `manager`, `otherManager`, `staff`), nên 2 lần chạy liên tiếp vừa đủ 10/15 phút; chạy lần thứ 3 trong 15 phút sẽ gặp `429`.

## 5. Bao phủ 5 luồng nghiệp vụ và giới hạn hiện tại trên `main`

| Luồng | File | Cách chạy | Ghi chú giới hạn trên `main` |
| --- | --- | --- | --- |
| 1. Đặt vé khách vãng lai (guest) | `e2e/booking-flows.spec.js` | Toàn bộ qua UI | — |
| 2. Đăng ký & đặt vé khách hàng (customer) | `e2e/booking-flows.spec.js` | Toàn bộ qua UI + đọc Mailpit API | — |
| 3. Thiết lập hệ thống (admin) | `e2e/admin-operations-flows.spec.js` | Đăng nhập, tạo rạp, tạo phòng qua UI; sơ đồ ghế, phim, giá, suất, mở bán qua API rồi kiểm chứng hiển thị UI | Dùng API cho bước sơ đồ ghế và form phức tạp để giữ test ổn định |
| 4. Vận hành suất chiếu (operations — luồng 5 trong `testing-guide.md`) | `e2e/admin-operations-flows.spec.js` | Manager đúng rạp tạo/mở bán qua API (manager rạp khác bị `404`); khách đặt & thanh toán qua UI; staff soát vé qua API `POST /api/v1/check-ins` (quét lại `409 TICKET_ALREADY_USED`); kiểm chứng vòng đời `on_sale` → `started` → `completed` ở 3 mốc thời gian | UI `/admin/check-in` đã có từ PR #72; suite này vẫn check-in qua API, chưa kiểm tra nhập/quét mã trên UI. `PATCH /api/v1/showtimes/:id/status` chỉ nhận `on_sale`/`cancelled` (`showtime.service.js:248`) — test kiểm chứng `completed` trả `422`. Để test trạng thái hiệu lực (`effectiveStatus` trong `showtime.repository.js`), helper chỉ dịch chuyển `starts_at`/`ends_at`/`blocked_until` của đúng suất do test tạo trên DB local, **không** sửa cột `status`. |

> Ghi chú: luồng 5 trong `docs/ai/testing-guide.md` tương ứng test `operations` trong `e2e/admin-operations-flows.spec.js`.
