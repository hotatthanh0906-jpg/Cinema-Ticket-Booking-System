# Kiến trúc hệ thống hướng dịch vụ (SOA)

Tài liệu này mô tả kiến trúc tổng thể của hệ thống **Cinema Ticket Booking System** dựa trên mã nguồn thực tế tại commit `434c1b2` trên nhánh `main`, đối chiếu với đặc tả tại [đề bài](../../spec/00-assignment.md) và [môi trường triển khai](../../spec/05-env-and-seed.md).

## Kiến trúc tổng thể SOA và ranh giới hạ tầng

```mermaid
flowchart TB
  subgraph client_tier["Tầng truy cập"]
    browser["Trình duyệt - SPA React CSR"]
    crawler["Crawler mạng xã hội"]
  end

  subgraph edge_tier["Proxy cùng origin"]
    proxy["Vite 5173 / Nginx 8080 / Vercel"]
  end

  subgraph service_tier["Tầng dịch vụ Express 5"]
    api["Core API - services/api :3001"]
    payment["Payment Service - services/payment :3002"]
    notif["Notification Service - services/notification :3003"]
  end

  subgraph data_tier["Tầng dữ liệu và SMTP"]
    db_core[("PostgreSQL Core - cinema_core hoặc schema core")]
    db_pay[("PostgreSQL Payment - cinema_payment hoặc schema payment")]
    smtp["Mailpit :1025/:8025 hoặc SMTP cloud"]
  end

  browser -->|"SPA tĩnh và /api/v1/*"| proxy
  crawler -->|"GET /share/movies/:id"| proxy
  proxy -->|"/api/* và /share/*"| api
  api -->|"Knex role core_app"| db_core
  payment -->|"Knex role payment_app"| db_pay
  payment -->|"Webhook HMAC"| api
  api -->|"API key và Ed25519"| payment
  api -.->|"Booking đã nối - đích chờ #54"| notif
  notif -.->|"SMTP Nodemailer - chờ #54"| smtp
```

Hệ thống tách thành một ứng dụng SPA và ba dịch vụ Express 5 độc lập chạy trên Node.js 22, dùng chung hợp đồng schema và hàm thuần khiết từ [`@cinema/shared`](../../../packages/shared/package.json):

- **Proxy cùng origin cho mọi môi trường:** Giao diện gọi API hoàn toàn bằng đường dẫn tương đối `/api/v1/*` trong [`apps/web/src/lib/api.js`](../../../apps/web/src/lib/api.js) (từ chối đường dẫn tuyệt đối hoặc khác origin) để cookie refresh token gắn cờ `HttpOnly; SameSite=Strict` hoạt động như cookie cùng site. Cấu hình chuyển tiếp `/api` và `/share` sang Core API được đồng bộ ở cả ba môi trường:
  - Phát triển cục bộ: [`apps/web/vite.config.js`](../../../apps/web/vite.config.js) proxy từ cổng `5173` sang `http://localhost:3001`.
  - Docker Compose: [`apps/web/nginx.conf`](../../../apps/web/nginx.conf) chạy trên container `web` (cổng `8080:80`) proxy sang `http://api:3001` và trả `index.html` cho mọi route SPA qua `try_files`.
  - Triển khai cloud: [`apps/web/vercel.json`](../../../apps/web/vercel.json) dùng rewrites chuyển `/api/:path*` và `/share/:path*` về Web Service Core API trên Render.
- **Tổ hợp Docker Compose ([`docker-compose.yml`](../../../docker-compose.yml)):** Dựng 6 container gồm `postgres` (`postgres:17-alpine`, cổng `5432`), `mailpit` (SMTP `1025`, giao diện web `8025`), `api` (`3001`), `payment` (`3002`), `notification` (`3003`) và `web` (`8080`). Cả [`services/api/docker-entrypoint.sh`](../../../services/api/docker-entrypoint.sh) và [`services/payment/docker-entrypoint.sh`](../../../services/payment/docker-entrypoint.sh) đều tự chạy `npm run migrate` trước khi khởi động; riêng `api` chạy thêm `npm run seed` khi `SEED_ON_START=true`. File Compose đã khai báo cấu hình JWT (`JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, `ACCESS_TOKEN_TTL_SECONDS`) và các biến xác thực liên dịch vụ (`PAYMENT_API_KEY`, `NOTIFICATION_API_KEY`, `SERVICE_TOKEN_PRIVATE_KEY`/`PUBLIC_KEY`, `SERVICE_TOKEN_AUDIENCE`, `WEBHOOK_HMAC_SECRET`) cho `api`, `payment` và `notification`; đồng thời [`jwt-config.js`](../../../services/api/src/config/jwt-config.js) chặn dùng `JWT_SECRET` mặc định khi `NODE_ENV=production`.
- **Cô lập cơ sở dữ liệu theo dịch vụ:** Không dịch vụ nào truy cập trực tiếp bảng của dịch vụ khác, cấu hình kết nối dùng chung [`createKnexConfig`](../../../packages/shared/src/knex-config.js) (đặt `searchPath`, `pool.max`, `statement_timeout` mặc định `5000ms` và đổi tên `snake_case` sang `camelCase`):
  - **Cục bộ / Docker Compose:** [`infra/postgres/init/01-init.sh`](../../../infra/postgres/init/01-init.sh) tạo hai database riêng (`cinema_core` và `cinema_payment`, kèm `cinema_core_test` cho kiểm thử) và hai role tách biệt `core_app`, `payment_app` đều thu hồi quyền từ `PUBLIC`.
  - **Cloud (Render PostgreSQL gói Free):** Do gói miễn phí chỉ cấp một database, [`infra/postgres/render-init.sql`](../../../infra/postgres/render-init.sql) tách bằng hai schema `core` và `payment` với `search_path` cô lập cho hai role `core_app` và `payment_app`, kết hợp biến `DB_SCHEMA` trong [`services/api/knexfile.js`](../../../services/api/knexfile.js) và [`services/payment/knexfile.js`](../../../services/payment/knexfile.js).
  - **Notification Service:** Thiết kế không trạng thái (stateless), không kết nối CSDL ([`services/notification/src/app.js`](../../../services/notification/src/app.js)).
- **Bảo mật giao tiếp giữa các dịch vụ:**
  - Chiều từ Core sang Payment/Notification dùng `X-API-Key` (so sánh hằng thời gian bằng `timingSafeCompare`) kèm Bearer JWT ký Ed25519 có `aud`, `scope` và hạn 60 giây ([`service-token.js`](../../../services/api/src/integrations/service-token.js), [`payment/middlewares/service-auth.js`](../../../services/payment/src/middlewares/service-auth.js), [`notification/middlewares/service-auth.js`](../../../services/notification/src/middlewares/service-auth.js)).
  - Chiều từ Payment về Core dùng Transactional Outbox (`webhook_outbox`) và [`webhook-dispatcher.js`](../../../services/payment/src/modules/webhooks/webhook-dispatcher.js) ký HMAC-SHA256 kèm `X-Webhook-Timestamp`, `X-Webhook-Id`, có bộ quét thử lại mỗi 10 giây trong [`services/payment/src/server.js`](../../../services/payment/src/server.js).

## Đấu nối thực tế trong Core API tại 434c1b2 và phân tách CSR - SSR

```mermaid
flowchart TB
  req["Request qua proxy hoặc nội bộ"] --> entry["Core API create-server-app.js & app.js"]

  entry --> sys["/health, /openapi.json, /docs"]
  entry --> ssr["SSR: GET /share/movies/:id"]
  entry --> wh["POST /internal/webhooks/payment"]
  entry --> sec["/api/v1: CORS, RateLimit, JSON 100kb"]

  ssr --> share_view["HTML Open Graph dẫn về SPA"]
  wh --> wh_ctrl["Xác minh HMAC & chống lặp"]
  wh_ctrl --> bk_svc["bookingService thật (confirm, fail, refund)"]

  sec --> wired["Đã nối runtime: Catalog, Seat, Hold, Booking"]
  sec -.-> unwired["Chưa nối runtime: Auth, Users, Operations"]

  job["server.js: startBookingExpiryJob (60s)"] --> bk_svc
```

Luồng xử lý bên trong Core API tại [`services/api/src/app.js`](../../../services/api/src/app.js), [`services/api/src/routes/index.js`](../../../services/api/src/routes/index.js), [`services/api/src/create-server-app.js`](../../../services/api/src/create-server-app.js) và [`services/api/src/server.js`](../../../services/api/src/server.js) thể hiện rõ ba ranh giới kiến trúc:

1. **Chuỗi middleware nền, lắp ghép runtime và tài liệu API:** Mọi request đều được gắn `X-Request-Id`, ghi nhật ký JSON qua `pinoHttp` (che các header nhạy cảm `authorization`, `cookie`, `x-api-key`) và áp dụng `helmet`. [`create-server-app.js`](../../../services/api/src/create-server-app.js) tách riêng hàm lắp ghép Express dùng chung giữa `server.js` và test tích hợp: khởi tạo `authenticate`, `optionalAuthenticate`, `seatStatusService`, `seatHoldService` và `bookingService` (tiêm sẵn `paymentClient` và `notificationClient` thật). [`server.js`](../../../services/api/src/server.js) đồng thời khởi động [`startBookingExpiryJob`](../../../services/api/src/modules/booking/booking-expiry-job.js) mỗi 60 giây (hết hạn đặt chỗ quá hạn, xóa `seat_holds` hết hạn và gọi `retryPendingRefunds()`) rồi dừng gọn khi `SIGINT`/`SIGTERM`. Các đường dẫn `/health`, `/openapi.json` và `/docs` (Swagger UI sinh từ [`services/api/src/docs/openapi.js`](../../../services/api/src/docs/openapi.js), đã đăng ký cả [`booking.openapi.js`](../../../services/api/src/modules/booking/booking.openapi.js)) đứng ngoài `/api/v1`.
2. **Phân tách CSR và SSR:**
   - **CSR (SPA chính):** Toàn bộ giao diện khách hàng và quản trị chạy trong trình duyệt với React 19, React Router 8 (`lazy` theo route tại [`apps/web/src/app/router.jsx`](../../../apps/web/src/app/router.jsx)) và TanStack Query 5, giao tiếp JSON qua `/api/v1/*` đi qua [`createApiSecurity`](../../../services/api/src/middlewares/security.js) (CORS credentials theo `ALLOWED_ORIGINS`, rate limit toàn cục, `express.json` giới hạn `100kb`).
   - **SSR tối giản cho chia sẻ phim:** Ngoại lệ duy nhất theo yêu cầu đề bài là `GET /share/movies/:id` gắn tại [`movie-share.routes.js`](../../../services/api/src/modules/catalog/movie-share.routes.js) và render HTML tĩnh không JavaScript bởi [`movie-share.view.js`](../../../services/api/src/modules/catalog/movie-share.view.js). Trang sinh thẻ Open Graph (`og:title`, `og:description`, `og:type=video.movie`, `og:url`, `og:image`), escape toàn bộ dữ liệu động, đặt `Content-Security-Policy` chặn script và nhúng khung (`default-src 'none'`), dựng URL tuyệt đối từ biến tin cậy `WEB_BASE_URL` (không tin header `Host`), và cung cấp nút CTA dẫn về trang chi tiết SPA `<WEB_BASE_URL>/movies/:id`.
3. **Tách riêng đường dẫn webhook nội bộ:** `POST /internal/webhooks/payment` ([`payment.routes.js`](../../../services/api/src/modules/webhooks/payment.routes.js)) được gắn **trước** nhóm `/api/v1` để dùng `express.raw({ type: 'application/json', limit: '100kb' })`, giữ nguyên payload thô phục vụ xác minh chữ ký HMAC, kiểm tra cửa sổ thời gian và chống xử lý lặp qua bảng `webhook_events` ([`payment.controller.js`](../../../services/api/src/modules/webhooks/payment.controller.js)). Khi chạy qua `createServerApp`, controller nhận `bookingService` thật để xử lý `payment.succeeded`, `payment.failed` và `payment.refunded` (chỉ rơi về `defaultBookingServiceStub` nếu gọi `createApp` độc lập không truyền `bookingService`).

## Thực tế tại commit 434c1b2 so với mục tiêu thiết kế

Bảng dưới đây đối chiếu đúng trạng thái thực tế trong mã nguồn `434c1b2` để tránh nhầm lẫn giữa những phần đã chạy end-to-end với phần đang ở trạng thái module rời, trang tạm hoặc đang chờ ghép PR:

| Thành phần / Luồng | Đã triển khai và nối runtime tại `434c1b2` | Đã có mã nguồn / khung nhưng chưa nối hoặc đang chờ PR |
| --- | --- | --- |
| **Core API – Catalog & SSR** | Gắn mặc định trong [`routes/index.js`](../../../services/api/src/routes/index.js) và [`app.js`](../../../services/api/src/app.js): cụm rạp, phòng, sơ đồ ghế, thể loại, phim, gợi ý tìm kiếm, bảng giá, combo, suất chiếu và SSR `/share/movies/:id`. | [`showtime-job.js`](../../../services/api/src/modules/catalog/showtime-job.js) (cập nhật định kỳ `started`/`completed`) đã viết sẵn nhưng chưa khởi động trong [`server.js`](../../../services/api/src/server.js). |
| **Core API – Seat Map & Hold** | [`create-server-app.js`](../../../services/api/src/create-server-app.js) đã nối `optionalAuthenticate` cho [`seat-status.routes.js`](../../../services/api/src/modules/booking/seat-status.routes.js) (`GET /api/v1/showtimes/:id/seats`) và [`seat-hold.routes.js`](../../../services/api/src/modules/booking/seat-hold.routes.js) (`POST /api/v1/showtimes/:showtimeId/holds`, `DELETE /api/v1/holds/:holdId`), nhận diện đồng thời khách đăng nhập (`Bearer` JWT) và khách vãng lai (`X-Guest-Token`). | Đã hoàn chỉnh và nối runtime (chỉ phụ thuộc route đăng nhập `/api/v1/auth/*` để cấp JWT đầu vào ở runtime). |
| **Core API – Auth & Users** | Đã có migration `002_users`; [`create-server-app.js`](../../../services/api/src/create-server-app.js) đã khởi tạo và truyền `authenticate`, `optionalAuthenticate` (cùng [`jwt-config.js`](../../../services/api/src/config/jwt-config.js) chặn `JWT_SECRET` mặc định ở `production`) cho Booking, Seat/Hold và Catalog. | Module [`auth.routes.js`](../../../services/api/src/modules/auth/auth.routes.js) và [`users.routes.js`](../../../services/api/src/modules/users/users.routes.js) đã triển khai kèm test nhưng `create-server-app.js` chưa khởi tạo `authService`/`refreshService`/`passwordService` và `routes/index.js` chưa mount `/api/v1/auth/*` hay `/api/v1/users/me`. Thư mục `services/api/seeds/` hiện mới có `01_catalog.js`, chưa có `02_users.js` và `03_bookings.js`. |
| **Core API – Booking, Payment & Webhook (#60, #71)** | Đã nối đầy đủ trong [`create-server-app.js`](../../../services/api/src/create-server-app.js), [`routes/index.js`](../../../services/api/src/routes/index.js) và [`server.js`](../../../services/api/src/server.js): 11 endpoint tại [`booking.routes.js`](../../../services/api/src/modules/booking/booking.routes.js) (`POST/GET /bookings`, `GET /bookings/:id`, `POST /bookings/:id/cancel`, `POST /bookings/:id/payments`, `POST /bookings/:id/payments/:paymentId/simulate`, `POST /guest/bookings/lookup`, `POST /guest/bookings/cancel`, `GET /me/bookings`, `GET /me/bookings/:id`, `POST /me/bookings/:id/cancel`), khởi tạo thanh toán 3 pha (`007`), hoàn tiền đơn hủy (`008`), che email/SĐT ([`masking.js`](../../../services/api/src/modules/booking/masking.js)), webhook gọi `bookingService` thật, nối [`payment-client.js`](../../../services/api/src/integrations/payment-client.js) và [`notification-client.js`](../../../services/api/src/integrations/notification-client.js), và chạy job [`startBookingExpiryJob`](../../../services/api/src/modules/booking/booking-expiry-job.js) mỗi 60 giây kèm `retryPendingRefunds()`. | Lời gọi `notificationClient` sau khi xác nhận hoặc hoàn tiền hủy đơn hiện ghi log lỗi không chặn luồng chính cho đến khi Notification Service gắn `v1Router` (#54). |
| **Core API – Operations (soát vé, user, báo cáo)** | Riêng tra cứu, lịch sử và hủy đặt chỗ (cả khách lẫn `manager`/`admin`) đã nằm trong module Booking (#71). | Các endpoint soát vé (`POST /check-in`, `GET /showtimes/:id/attendees`), quản lý user và báo cáo doanh thu chưa có route tại `434c1b2`. |
| **Payment Service** | Hoàn chỉnh và đã nối vòng hai chiều với Core API tại `434c1b2`: CSDL `cinema_payment`, auth `X-API-Key` + Ed25519, 4 endpoint `/v1/payments/*`, outbox và timer retry webhook 10 giây trong [`services/payment/src/server.js`](../../../services/payment/src/server.js). | Hoạt động end-to-end khi cấp đủ biến bí mật chung (`PAYMENT_API_KEY`, cặp khóa Ed25519, `WEBHOOK_HMAC_SECRET`). |
| **Notification Service (#54)** | [`services/notification/src/app.js`](../../../services/notification/src/app.js) đã có `GET /health` và chuỗi middleware `/v1`: `authGuard('notifications:send')` rồi `express.json({ limit: '100kb' })`; phía Core API, `bookingService` đã nối [`notification-client.js`](../../../services/api/src/integrations/notification-client.js) cho email xác nhận vé và hủy vé. | [`services/notification/src/server.js`](../../../services/notification/src/server.js) chưa truyền `v1Router`, chưa có handler gửi email xác thực, đặt lại mật khẩu, xác nhận vé QR và hủy vé qua Nodemailer/Mailpit — thuộc phạm vi **#54 (Notification)**. Do `/v1` đi qua `authGuard` trước: thiếu/sai `X-API-Key` trả `401 UNAUTHENTICATED`; sau khi qua khóa mà thiếu/sai token Ed25519 hoặc thiếu scope trả `401 INVALID_TOKEN`; request hợp lệ sau bước xác thực và parse JSON (`100kb`) mới rơi xuống handler cuối trả `404 NOT_FOUND` vì chưa có `v1Router`. |
| **Web SPA – Khách hàng & Checkout (#65)** | Đã có trang thật trên [`router.jsx`](../../../apps/web/src/app/router.jsx): trang chủ, danh sách phim, chi tiết phim/lịch chiếu, các trang auth (`/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password`), hồ sơ/lịch sử (`/me`, `/me/bookings`) và chọn ghế (`/showtimes/:showtimeId/seats`). | [`checkout-page.jsx`](../../../apps/web/src/features/booking/checkout-page.jsx) hiện mới là trang tạm đếm ngược giữ ghế `mm:ss` (chưa chọn combo, chưa có form liên hệ và tạo đơn — thuộc phạm vi **#65 (Checkout)**); `/payment/:bookingId` (task 5.5a) và `/lookup` (task 5.6) vẫn trỏ tới [`placeholder-page.jsx`](../../../apps/web/src/app/pages/placeholder-page.jsx) dù API backend tương ứng đã sẵn sàng qua `#60` và `#71`. |
| **Web SPA – Quản trị (#67 đã ghép)** | Đã có `AdminLayout`, `RequireRole`, cấu hình điều hướng [`admin-navigation.js`](../../../apps/web/src/features/admin/admin-navigation.js), `DataTable`, và 5 trang thật trên [`router.jsx`](../../../apps/web/src/app/router.jsx): cụm rạp (`/admin/cinemas`), phòng & sơ đồ ghế (`/admin/cinemas/:cinemaId/rooms`), phim & thể loại (`/admin/movies`), giá vé & combo (`/admin/pricing`) và suất chiếu (`/admin/showtimes`, từ **#67**). | Chỉ còn 4 nhánh vận hành/báo cáo dùng [`placeholder-page.jsx`](../../../apps/web/src/app/pages/placeholder-page.jsx): `/admin`, `/admin/bookings`, `/admin/users`, `/admin/check-in` (thuộc các task 6.5a, 6.5b, 6.5c và 6.6). |

## Các đánh đổi kiến trúc và ranh giới kỹ thuật

- **Tách 3 dịch vụ SOA thay vì một backend đơn khối:** Việc tách `payment` (có CSDL và outbox riêng) và `notification` (không trạng thái) giúp cô lập trách nhiệm, khóa bảo mật và cho phép nhóm 4 thành viên làm việc song song theo mảng. Đánh đổi là chi phí vận hành cao hơn: phải duy trì xác thực server-to-server hai lớp (`X-API-Key` + JWT Ed25519), cơ chế ký/chống phát lại webhook, truyền `X-Request-Id` xuyên dịch vụ, và xử lý rủi ro dịch vụ bị ngủ sau 15 phút không tải trên Render gói Free (cần gọi `/health` làm nóng trước khi demo theo [tài liệu triển khai](../../spec/05-env-and-seed.md)).
- **Cô lập dữ liệu bằng 2 database cục bộ và 2 schema trên cloud:** Thiết kế giữ nguyên quy tắc mỗi dịch vụ sở hữu dữ liệu riêng trong điều kiện gói miễn phí Render chỉ cung cấp một PostgreSQL database. Đánh đổi là trên cloud hai dịch vụ vẫn chia sẻ cùng tài nguyên máy chủ CSDL (và giới hạn thời hạn 30 ngày của gói free); đồng thời không dùng giao dịch phân tán giữa `api` và `payment`, nên hệ thống chấp nhận tính nhất quán cuối cùng thông qua bảng `webhook_outbox` ở Payment và bảng `webhook_events` chống trùng ở Core API.
- **Proxy cùng origin để bảo vệ cookie `SameSite=Strict`:** Thay vì mở rộng CORS hoặc hạ cookie xuống `SameSite=None`, FE luôn gọi `/api/v1/*` qua proxy (Vite/Nginx/Vercel). Đánh đổi là request đi qua nhiều lớp proxy hơn nên Core API phải cấu hình đúng `TRUST_PROXY` ([`services/api/src/config/env.js`](../../../services/api/src/config/env.js), mặc định `0` cục bộ và `2` trên production) để `req.ip` và các bộ giới hạn tần suất không gom chung nhiều người dùng vào một địa chỉ IP của proxy.
- **CSR cho SPA chính kết hợp SSR tối giản cho `/share/movies/:id`:** Cách làm này đáp ứng cả trải nghiệm tương tác giàu trạng thái trên SPA lẫn yêu cầu đọc thẻ Open Graph của mạng xã hội mà không cần đưa toàn bộ dự án sang full-stack framework. Đánh đổi là phải duy trì thêm một template HTML render phía server ([`movie-share.view.js`](../../../services/api/src/modules/catalog/movie-share.view.js)) với quy tắc escape và CSP riêng, đồng thời cấu hình chuyển tiếp đường dẫn `/share/*` đồng bộ ở cả ba môi trường triển khai.
- **Polling sơ đồ ghế thay cho WebSocket trong phạm vi bắt buộc:** Cập nhật trạng thái ghế định kỳ qua `GET /api/v1/showtimes/:id/seats` đơn giản hóa hạ tầng proxy (Nginx và Vercel rewrites) và giảm phụ thuộc kết nối giữ trạng thái trên gói cloud free; tính đúng đắn vẫn được đảm bảo ở phía server khi giữ ghế và tạo đặt chỗ nhờ khóa giao dịch PostgreSQL (`409 SEAT_UNAVAILABLE`). Đánh đổi là trạng thái ghế trên trình duyệt có độ trễ theo chu kỳ polling thay vì đẩy tức thời.
