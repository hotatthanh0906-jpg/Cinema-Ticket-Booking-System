# Kiến trúc hệ thống hướng dịch vụ (SOA)

Tài liệu này mô tả kiến trúc tổng thể của hệ thống **Cinema Ticket Booking System** dựa trên mã nguồn thực tế tại commit `1748571` trên nhánh `main`, đối chiếu với đặc tả tại [đề bài](../../spec/00-assignment.md) và [môi trường triển khai](../../spec/05-env-and-seed.md).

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
  api -->|"API key và Ed25519"| notif
  notif -->|"SMTP Nodemailer, QR PNG"| smtp
```

Hệ thống tách thành một ứng dụng SPA và ba dịch vụ Express 5 độc lập chạy trên Node.js 22, dùng chung hợp đồng schema và hàm thuần khiết từ [`@cinema/shared`](../../../packages/shared/package.json):

- **Proxy cùng origin cho mọi môi trường:** Giao diện gọi API hoàn toàn bằng đường dẫn tương đối `/api/v1/*` trong [`apps/web/src/lib/api.js`](../../../apps/web/src/lib/api.js) (từ chối đường dẫn tuyệt đối hoặc khác origin) để cookie refresh token gắn cờ `HttpOnly; SameSite=Strict` hoạt động như cookie cùng site. Cấu hình chuyển tiếp `/api` và `/share` sang Core API được đồng bộ ở cả ba môi trường:
  - Phát triển cục bộ: [`apps/web/vite.config.js`](../../../apps/web/vite.config.js) proxy từ cổng `5173` sang `http://localhost:3001`.
  - Docker Compose: [`apps/web/nginx.conf`](../../../apps/web/nginx.conf) chạy trên container `web` (cổng `8080:80`) proxy sang `http://api:3001` và trả `index.html` cho mọi route SPA qua `try_files`.
  - Triển khai cloud: [`apps/web/vercel.json`](../../../apps/web/vercel.json) dùng rewrites chuyển `/api/:path*` và `/share/:path*` về Web Service Core API trên Render.
- **Tổ hợp Docker Compose ([`docker-compose.yml`](../../../docker-compose.yml)):** Dựng 6 container gồm `postgres` (`postgres:17-alpine`, cổng `5432`), `mailpit` (SMTP `1025`, giao diện web `8025`), `api` (`3001`), `payment` (`3002`), `notification` (`3003`) và `web` (`8080`). Cả [`services/api/docker-entrypoint.sh`](../../../services/api/docker-entrypoint.sh) và [`services/payment/docker-entrypoint.sh`](../../../services/payment/docker-entrypoint.sh) đều tự chạy `npm run migrate` trước khi khởi động; riêng `api` chạy thêm `npm run seed` khi `SEED_ON_START=true`. File Compose đã khai báo cấu hình JWT (`JWT_SECRET`, `JWT_ISSUER`, `JWT_AUDIENCE`, `ACCESS_TOKEN_TTL_SECONDS`) và các biến xác thực liên dịch vụ (`PAYMENT_API_KEY`, `NOTIFICATION_API_KEY`, `SERVICE_TOKEN_PRIVATE_KEY`/`PUBLIC_KEY`, audience riêng theo service, `WEBHOOK_HMAC_SECRET`) cho `api`, `payment` và `notification`; đồng thời [`jwt-config.js`](../../../services/api/src/config/jwt-config.js) chặn dùng `JWT_SECRET` mặc định khi `NODE_ENV=production`.
- **Cô lập cơ sở dữ liệu theo dịch vụ:** Không dịch vụ nào truy cập trực tiếp bảng của dịch vụ khác, cấu hình kết nối dùng chung [`createKnexConfig`](../../../packages/shared/src/knex-config.js) (đặt `searchPath`, `pool.max`, `statement_timeout` mặc định `5000ms` và đổi tên `snake_case` sang `camelCase`):
  - **Cục bộ / Docker Compose:** [`infra/postgres/init/01-init.sh`](../../../infra/postgres/init/01-init.sh) tạo hai database riêng (`cinema_core` và `cinema_payment`, kèm `cinema_core_test` cho kiểm thử) và hai role tách biệt `core_app`, `payment_app` đều thu hồi quyền từ `PUBLIC`.
  - **Cloud (Render PostgreSQL gói Free):** Do gói miễn phí chỉ cấp một database, [`infra/postgres/render-init.sql`](../../../infra/postgres/render-init.sql) tách bằng hai schema `core` và `payment` với `search_path` cô lập cho hai role `core_app` và `payment_app`, kết hợp biến `DB_SCHEMA` trong [`services/api/knexfile.js`](../../../services/api/knexfile.js) và [`services/payment/knexfile.js`](../../../services/payment/knexfile.js).
  - **Notification Service:** Thiết kế không trạng thái (stateless), không kết nối CSDL ([`services/notification/src/app.js`](../../../services/notification/src/app.js)).
- **Bảo mật giao tiếp giữa các dịch vụ:**
  - Chiều từ Core sang Payment/Notification dùng `X-API-Key` (so sánh hằng thời gian bằng `timingSafeCompare`) kèm Bearer JWT ký Ed25519 có `aud`, `scope` và hạn 60 giây ([`service-token.js`](../../../services/api/src/integrations/service-token.js), [`payment/middlewares/service-auth.js`](../../../services/payment/src/middlewares/service-auth.js), [`notification/middlewares/service-auth.js`](../../../services/notification/src/middlewares/service-auth.js)).
  - Chiều từ Payment về Core dùng Transactional Outbox (`webhook_outbox`) và [`webhook-dispatcher.js`](../../../services/payment/src/modules/webhooks/webhook-dispatcher.js) ký HMAC-SHA256 kèm `X-Webhook-Timestamp`, `X-Webhook-Id`, có bộ quét thử lại mỗi 10 giây trong [`services/payment/src/server.js`](../../../services/payment/src/server.js).

## Đấu nối thực tế trong Core API tại 1748571 và phân tách CSR - SSR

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

  sec --> wired["Catalog, Seat, Hold, Booking"]
  sec --> accounts["Auth, Users: dependency thật"]
  sec --> operations["Check-in, Attendees, Reports"]

  job["server.js: startBookingExpiryJob (60s)"] --> bk_svc
```

Luồng xử lý bên trong Core API tại [`services/api/src/app.js`](../../../services/api/src/app.js), [`services/api/src/routes/index.js`](../../../services/api/src/routes/index.js), [`services/api/src/create-server-app.js`](../../../services/api/src/create-server-app.js) và [`services/api/src/server.js`](../../../services/api/src/server.js) thể hiện rõ ba ranh giới kiến trúc:

1. **Chuỗi middleware nền, lắp ghép runtime và tài liệu API:** Mọi request đều được gắn `X-Request-Id`, ghi nhật ký JSON qua `pinoHttp` (che các header nhạy cảm `authorization`, `cookie`, `x-api-key`) và áp dụng `helmet`. [`create-server-app.js`](../../../services/api/src/create-server-app.js) tách riêng hàm lắp ghép Express dùng chung giữa `server.js` và test tích hợp: nhận `auth` từ `createAuthDependencies` ở server và khởi tạo `usersService`, `authenticate`, `optionalAuthenticate`, `seatStatusService`, `seatHoldService` và `bookingService` (tiêm sẵn `paymentClient` và `notificationClient` thật). [`server.js`](../../../services/api/src/server.js) đồng thời khởi động [`startBookingExpiryJob`](../../../services/api/src/modules/booking/booking-expiry-job.js) mỗi 60 giây (hết hạn đặt chỗ quá hạn, xóa `seat_holds` hết hạn và gọi `retryPendingRefunds()`) rồi dừng gọn khi `SIGINT`/`SIGTERM`. Các đường dẫn `/health`, `/openapi.json` và `/docs` (Swagger UI sinh từ [`services/api/src/docs/openapi.js`](../../../services/api/src/docs/openapi.js), đã đăng ký cả [`booking.openapi.js`](../../../services/api/src/modules/booking/booking.openapi.js)) đứng ngoài `/api/v1`.
2. **Phân tách CSR và SSR:**
   - **CSR (SPA chính):** Toàn bộ giao diện khách hàng và quản trị chạy trong trình duyệt với React 19, React Router 8 (`lazy` theo route tại [`apps/web/src/app/router.jsx`](../../../apps/web/src/app/router.jsx)) và TanStack Query 5, giao tiếp JSON qua `/api/v1/*` đi qua [`createApiSecurity`](../../../services/api/src/middlewares/security.js) (CORS credentials theo `ALLOWED_ORIGINS`, rate limit toàn cục, `express.json` giới hạn `100kb`).
   - **SSR tối giản cho chia sẻ phim:** Ngoại lệ duy nhất theo yêu cầu đề bài là `GET /share/movies/:id` gắn tại [`movie-share.routes.js`](../../../services/api/src/modules/catalog/movie-share.routes.js) và render HTML tĩnh không JavaScript bởi [`movie-share.view.js`](../../../services/api/src/modules/catalog/movie-share.view.js). Trang sinh thẻ Open Graph (`og:title`, `og:description`, `og:type=video.movie`, `og:url`, `og:image`), escape toàn bộ dữ liệu động, đặt `Content-Security-Policy` chặn script và nhúng khung (`default-src 'none'`), dựng URL tuyệt đối từ biến tin cậy `WEB_BASE_URL` (không tin header `Host`), và cung cấp nút CTA dẫn về trang chi tiết SPA `<WEB_BASE_URL>/movies/:id`.
3. **Tách riêng đường dẫn webhook nội bộ:** `POST /internal/webhooks/payment` ([`payment.routes.js`](../../../services/api/src/modules/webhooks/payment.routes.js)) được gắn **trước** nhóm `/api/v1` để dùng `express.raw({ type: 'application/json', limit: '100kb' })`, giữ nguyên payload thô phục vụ xác minh chữ ký HMAC, kiểm tra cửa sổ thời gian và chống xử lý lặp qua bảng `webhook_events` ([`payment.controller.js`](../../../services/api/src/modules/webhooks/payment.controller.js)). Khi chạy qua `createServerApp`, controller nhận `bookingService` thật để xử lý `payment.succeeded`, `payment.failed` và `payment.refunded` (chỉ rơi về `defaultBookingServiceStub` nếu gọi `createApp` độc lập không truyền `bookingService`).

## Trạng thái đấu nối tại main 1748571 (29/12/2026)

Bảng ghi trạng thái source, chưa thay thế kiểm chứng môi trường demo. Các PR còn mở nằm trong [project-status](../../ai/project-status.md).

| Thành phần | Đấu nối trong source | Giới hạn / việc cần kiểm chứng |
| --- | --- | --- |
| Catalog & SSR | Catalog router mặc định dưới `/api/v1`; trang chia sẻ tại `/share/movies/:id`. | `showtime-job.js` có implementation nhưng server chưa khởi động; truy vấn trả trạng thái hiệu lực theo thời gian. |
| Auth & Users | `server.js` gọi `createAuthDependencies`; `createServerApp` nối `/auth`, `/users`, `/users/me` với dependency thật. | Seed demo `02_users.js` chờ #89; gửi email thực tế cần cấu hình SMTP/S2S đúng. |
| Seat, Hold & Booking | JWT/guest actor, giữ ghế, tạo đơn, thanh toán, tra cứu/lịch sử và hủy đã nối. Webhook dùng bookingService thật. | Hủy hộ có `expectedStatus` từ #79; sai trạng thái trả 409, không hủy/hoàn tiền. |
| Operations | `POST /check-ins`, `GET /showtimes/:id/attendees` và ba API `/reports/*` gắn trong routes/index.js. | Phải kiểm tra role và phạm vi rạp; E2E hiện có bước check-in qua API. |
| Payment | DB riêng, API key + Ed25519, giao dịch giả lập, hoàn tiền và outbox retry webhook mỗi 10 giây. | Giao tiếp thực tế cần cấu hình khóa/audience/webhook đồng bộ. |
| Notification | Bốn route `/v1/notifications/*` gửi xác thực/reset/vé QR/hủy qua Nodemailer; không DB. | Kiểm tra Mailpit/SMTP trên môi trường demo, không suy ra gửi thư từ test dùng adapter giả. |
| Web khách hàng | Router đã nối catalog, auth, account, chọn ghế/checkout, payment/QR và lookup/hủy. | Điền sẵn hồ sơ customer ở checkout thuộc #90, chưa có trên main tại mốc này. |
| Web quản trị | Dashboard, rạp/phòng/ghế, phim/thể loại, giá/combo, suất, booking, users và check-in đều là trang thật. | Guard theo role ở layout và từng route; backend tiếp tục kiểm tra role/scope/owner. |

## Các đánh đổi kiến trúc và ranh giới kỹ thuật

- **Tách 3 dịch vụ SOA thay vì một backend đơn khối:** Việc tách `payment` (có CSDL và outbox riêng) và `notification` (không trạng thái) giúp cô lập trách nhiệm, khóa bảo mật và cho phép nhóm 4 thành viên làm việc song song theo mảng. Đánh đổi là chi phí vận hành cao hơn: phải duy trì xác thực server-to-server hai lớp (`X-API-Key` + JWT Ed25519), cơ chế ký/chống phát lại webhook, truyền `X-Request-Id` xuyên dịch vụ, và xử lý rủi ro dịch vụ bị ngủ sau 15 phút không tải trên Render gói Free (cần gọi `/health` làm nóng trước khi demo theo [tài liệu triển khai](../../spec/05-env-and-seed.md)).
- **Cô lập dữ liệu bằng 2 database cục bộ và 2 schema trên cloud:** Thiết kế giữ nguyên quy tắc mỗi dịch vụ sở hữu dữ liệu riêng trong điều kiện gói miễn phí Render chỉ cung cấp một PostgreSQL database. Đánh đổi là trên cloud hai dịch vụ vẫn chia sẻ cùng tài nguyên máy chủ CSDL (và giới hạn thời hạn 30 ngày của gói free); đồng thời không dùng giao dịch phân tán giữa `api` và `payment`, nên hệ thống chấp nhận tính nhất quán cuối cùng thông qua bảng `webhook_outbox` ở Payment và bảng `webhook_events` chống trùng ở Core API.
- **Proxy cùng origin để bảo vệ cookie `SameSite=Strict`:** Thay vì mở rộng CORS hoặc hạ cookie xuống `SameSite=None`, FE luôn gọi `/api/v1/*` qua proxy (Vite/Nginx/Vercel). Đánh đổi là request đi qua nhiều lớp proxy hơn nên Core API phải cấu hình đúng `TRUST_PROXY` ([`services/api/src/config/env.js`](../../../services/api/src/config/env.js), mặc định `0` cục bộ và `2` trên production) để `req.ip` và các bộ giới hạn tần suất không gom chung nhiều người dùng vào một địa chỉ IP của proxy.
- **CSR cho SPA chính kết hợp SSR tối giản cho `/share/movies/:id`:** Cách làm này đáp ứng cả trải nghiệm tương tác giàu trạng thái trên SPA lẫn yêu cầu đọc thẻ Open Graph của mạng xã hội mà không cần đưa toàn bộ dự án sang full-stack framework. Đánh đổi là phải duy trì thêm một template HTML render phía server ([`movie-share.view.js`](../../../services/api/src/modules/catalog/movie-share.view.js)) với quy tắc escape và CSP riêng, đồng thời cấu hình chuyển tiếp đường dẫn `/share/*` đồng bộ ở cả ba môi trường triển khai.
- **Polling sơ đồ ghế thay cho WebSocket trong phạm vi bắt buộc:** Cập nhật trạng thái ghế định kỳ qua `GET /api/v1/showtimes/:id/seats` đơn giản hóa hạ tầng proxy (Nginx và Vercel rewrites) và giảm phụ thuộc kết nối giữ trạng thái trên gói cloud free; tính đúng đắn vẫn được đảm bảo ở phía server khi giữ ghế và tạo đặt chỗ nhờ khóa giao dịch PostgreSQL (`409 SEAT_UNAVAILABLE`). Đánh đổi là trạng thái ghế trên trình duyệt có độ trễ theo chu kỳ polling thay vì đẩy tức thời.
