# Môi trường và dữ liệu mẫu

Tab này mô tả cách chạy hệ thống, biến môi trường và dữ liệu mẫu để cả nhóm dùng chung một môi trường và cùng một bộ dữ liệu khi code, test và demo.

## 1. Docker Compose

`docker compose up` phải dựng được toàn bộ hệ thống, tự tạo CSDL, chạy migration và nạp dữ liệu mẫu.

| Service | Image hoặc build | Cổng | Ghi chú |
| :-- | :-- | :-- | :-- |
| `postgres` | `postgres:17` | 5432 | Volume lưu dữ liệu; script khởi tạo tạo 2 CSDL `cinema_core`, `cinema_payment` và role riêng cho từng service; health check `pg_isready` |
| `api` | build `services/api` | 3001 | Chờ `postgres` khỏe; entrypoint chạy migrate, seed (nếu `SEED_ON_START=true`) rồi khởi động |
| `payment` | build `services/payment` | 3002 | CSDL riêng; chạy migrate khi khởi động |
| `notification` | build `services/notification` | 3003 | Không CSDL; gửi email qua `mailpit` |
| `mailpit` | `axllent/mailpit` | 8025 (giao diện), 1025 (SMTP) | Hộp thư giả lập, xem email xác thực và vé QR ở `http://localhost:8025` |
| `web` | build `apps/web` (nginx) | 8080 | Phục vụ SPA đã build, có `try_files` về `index.html` cho React Router và proxy `/api`, `/share` tới `api:3001` |

Khi phát triển, FE chạy `npm run dev` ở cổng 5173, Vite proxy `/api` và `/share` sang API ở cổng 3001; cả hai origin `http://localhost:5173` và `http://localhost:8080` phải nằm trong `ALLOWED_ORIGINS`.

## 2. Biến môi trường

Mỗi service đọc biến môi trường qua một module `config` kiểm chứng bằng zod khi khởi động; thiếu hoặc sai thì tắt ngay và báo rõ biến nào. Chỉ commit `.env.example`, không commit `.env`.

> **Lưu ý khi chạy cục bộ từ một file `.env` gốc:** không đặt biến chung `PORT` và `DATABASE_URL` trong `.env` (tránh `payment`/`notification` đọc nhầm cổng `3001` hoặc trỏ nhầm vào `cinema_core`). Dùng các biến riêng `API_PORT`, `API_DATABASE_URL`, `TEST_DATABASE_URL`, `PAYMENT_PORT`, `PAYMENT_DATABASE_URL`, `NOTIFICATION_PORT`. Docker Compose và Render truyền `PORT` và `DATABASE_URL` riêng cho từng container và hai biến này được ưu tiên cao nhất.

| Biến | Service | Ý nghĩa | Ví dụ khi chạy cục bộ |
| :-- | :-- | :-- | :-- |
| `NODE_ENV`, `PORT`, `LOG_LEVEL`, `TZ` | Cả 3 | Môi trường, cổng, mức log, múi giờ | `development`, `3001`, `info`, `Asia/Ho_Chi_Minh` |
| `DATABASE_URL` | api, payment | Chuỗi kết nối tới CSDL của chính service | `postgres://core_user:...@postgres:5432/cinema_core` |
| `DB_POOL_MAX`, `STATEMENT_TIMEOUT_MS` | api, payment | Cỡ pool, giới hạn mỗi câu lệnh | `5`, `5000` |
| `JWT_SECRET` | api | Khóa ký access token, từ 32 byte | sinh bằng `openssl rand -base64 48` |
| `JWT_ISSUER`, `JWT_AUDIENCE` | api | Giá trị `iss`, `aud` | `cinema-core`, `cinema-web` |
| `ACCESS_TOKEN_TTL_SECONDS`, `REFRESH_TOKEN_TTL_DAYS` | api | Hạn token | `900`, `7` |
| `ALLOWED_ORIGINS` | api | Danh sách origin cho CORS và kiểm tra `Origin`, phân tách bằng dấu phẩy | `http://localhost:5173,http://localhost:8080` |
| `COOKIE_SECURE` | api | Bật cờ `Secure` cho cookie; chỉ tắt khi chạy HTTP cục bộ | `false` (cục bộ), `true` (cloud) |
| `HOLD_TTL_SECONDS`, `MAX_SEATS_PER_BOOKING` | api | Thời hạn giữ ghế, số ghế tối đa | `600`, `8` |
| `PAYMENT_BASE_URL`, `NOTIFICATION_BASE_URL` | api | Địa chỉ gọi service khác | `http://payment:3002`, `http://notification:3003` |
| `PAYMENT_API_KEY`, `NOTIFICATION_API_KEY` | api và service tương ứng | API key giữa các service | sinh bằng `openssl rand -hex 32` |
| `SERVICE_TOKEN_PRIVATE_KEY` | api | Khóa riêng Ed25519 (PEM mã hóa base64) để ký token dịch vụ | xem mục 3 |
| `SERVICE_TOKEN_PUBLIC_KEY`, `SERVICE_TOKEN_AUDIENCE` | payment, notification | Khóa công khai xác minh token; `aud` của service | `payment` hoặc `notification` |
| `WEBHOOK_HMAC_SECRET` | api, payment | Khóa HMAC ký webhook, dùng chung 2 bên | sinh bằng `openssl rand -hex 32` |
| `CORE_WEBHOOK_URL` | payment | Nơi gửi webhook | `http://api:3001/internal/webhooks/payment` |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM` | notification | Máy chủ gửi email | `mailpit`, `1025`, `Cinema <no-reply@cinema.test>` |
| `WEB_BASE_URL` | api, notification | Link trong email (xác thực, đặt lại mật khẩu) | `http://localhost:8080` |
| `SEED_ON_START`, `SEED_DEMO_PASSWORD` | api | Có nạp dữ liệu mẫu khi khởi động không; mật khẩu các tài khoản demo | `true`, xem mục 4 |
| `VITE_API_BASE_URL` | web | Địa chỉ Core API. **Là biến công khai nhúng vào bundle, không được chứa bí mật** | `/api/v1` (đường dẫn tương đối, xem mục 7.1) |

Bên trên Vercel và dịch vụ cloud, đặt biến trong phần cấu hình của nền tảng; mỗi môi trường dùng bí mật riêng, không tái sử dụng bí mật cục bộ.

## 3. Tạo khóa và bí mật

```bash
# JWT_SECRET (>= 32 byte)
openssl rand -base64 48

# API key, khóa HMAC webhook
openssl rand -hex 32

# Cặp khóa Ed25519 cho token dịch vụ
openssl genpkey -algorithm ed25519 -out service-private.pem
openssl pkey -in service-private.pem -pubout -out service-public.pem

# Đưa PEM vào biến môi trường dưới dạng base64 một dòng
base64 -w0 service-private.pem   # SERVICE_TOKEN_PRIVATE_KEY (chỉ api)
base64 -w0 service-public.pem    # SERVICE_TOKEN_PUBLIC_KEY (payment, notification)
```

Chỉ file `.env.example` có trong repo, với giá trị giữ chỗ như `<sinh bằng openssl rand -base64 48>`. Không commit file `.pem`.

## 4. Lệnh thường dùng

| Lệnh (trong thư mục service hoặc qua `npm -w`) | Tác dụng |
| :-- | :-- |
| `npm run dev` | Chạy với tự nạp lại khi sửa file |
| `npm run lint`, `npm test` | Kiểm tra phong cách và chạy test (Vitest) |
| `npm run test:coverage` | Test kèm báo cáo coverage (`services/api` ≥ 60%) |
| `npm run migrate`, `npm run migrate:rollback` | Chạy hoặc lùi migration Knex |
| `npm run seed` | Nạp dữ liệu mẫu (chạy lặp lại không lỗi) |
| `npm run openapi:generate`, `npm run openapi:lint` | Sinh đặc tả OpenAPI và kiểm tra bằng Redocly |
| `npx playwright test` | Chạy E2E trên bản `docker compose up` |

CI (GitHub Actions) chạy trên mỗi Pull Request: cài đặt, lint, test có coverage, `openapi:generate` rồi kiểm tra không có thay đổi chưa commit, `openapi:lint`, `npm audit --audit-level=high`.

## 5. Dữ liệu mẫu (seed)

Seed phải chạy lặp lại không lỗi (dùng khóa tự nhiên để upsert); thứ tự file seed và migration xem tab Cơ sở dữ liệu, mục 8 và đặt ngày theo thời điểm chạy: suất chiếu từ **ngày mai** trở đi 7 ngày, thêm dữ liệu 14 ngày trước để báo cáo có số. Seed để số ngẫu nhiên cố định (ví dụ `42`) để mọi người thấy cùng dữ liệu.

### Tài khoản demo

Mật khẩu lấy từ `SEED_DEMO_PASSWORD` (mặc định `Demo@12345`, chỉ để chạy cục bộ). Bản cloud dùng mật khẩu demo khác, ghi trong README nộp cho giảng viên; không dùng lại mật khẩu thật của bất kỳ ai. Tất cả đều đã xác thực email.

| Email | Vai trò | Cụm rạp |
| :-- | :-- | :-- |
| `admin@cinema.test` | admin | Tất cả |
| `manager.hcm@cinema.test` | manager | Cinema Quận 1 |
| `staff.hcm@cinema.test` | staff | Cinema Quận 1 |
| `manager.hn@cinema.test` | manager | Cinema Cầu Giấy |
| `staff.hn@cinema.test` | staff | Cinema Cầu Giấy |
| `an@example.test` | customer |  |
| `binh@example.test` | customer |  |

Hai cặp manager và staff ở hai rạp khác nhau để kiểm thử IDOR (manager rạp này không được sửa rạp kia).

### Cụm rạp và phòng chiếu

Hai cụm rạp: **Cinema Quận 1** (TP.HCM) và **Cinema Cầu Giấy** (Hà Nội). Mỗi cụm có 3 phòng:

| Phòng | Hàng ghế | Số ghế | Định dạng chiếu |
| :-- | :-- | :-- | :-- |
| Phòng 1 | A–E thường (10 ghế/hàng), F–G VIP (10 ghế/hàng), H ghế đôi (5 ghế) | 75 | 2D |
| Phòng 2 | Giống phòng 1 | 75 | 2D và 3D xen kẽ |
| Phòng 3 (IMAX) | A–F thường (12 ghế/hàng), G–I VIP (12 ghế/hàng), J ghế đôi (6 ghế) | 114 | IMAX |

`seat_number` (`number` trong API) là cột bắt đầu, tính từ 1. Các hàng mẫu không có lối đi. Ghế thường và VIP chiếm 1 cột, đánh số liên tiếp từ 1 đến 10 hoặc 12. Ghế đôi chiếm 2 cột liên tiếp (`col_span = 2`), nên hàng H của Phòng 1 và 2 có số 1, 3, 5, 7, 9 và hàng J của Phòng 3 có số 1, 3, 5, 7, 9, 11.

### Phim

8 thể loại: Hành động, Hài, Tình cảm, Kinh dị, Hoạt hình, Khoa học viễn tưởng, Gia đình, Tâm lý. 12 phim với tên hư cấu (tránh dùng tên phim thật, ảnh poster dùng ảnh minh họa tự do hoặc ảnh giữ chỗ):

| Phim | Thời lượng (phút) | Độ tuổi | Trạng thái |
| :-- | :-- | :-- | :-- |
| Mùa Hè Trên Phố Cổ | 112 | T13 | `now_showing` |
| Biên Giới Sao Hỏa | 138 | T13 | `now_showing` |
| Nhà Có Chín Cái Bóng | 98 | T16 | `now_showing` |
| Tiệm Bánh Của Mây | 91 | P | `now_showing` |
| Đại Náo Phố Ăn Vặt | 105 | T13 | `now_showing` |
| Con Đường Cuối Tháng Chạp | 124 | T16 | `now_showing` |
| Hải Đăng Không Ngủ | 117 | T13 | `coming_soon` |
| Bản Nhạc Dưới Mưa | 108 | T13 | `coming_soon` |
| Robot Nhỏ Và Vườn Sao | 94 | P | `coming_soon` |
| Đêm Trước Bình Minh | 129 | T18 | `coming_soon` |
| Chuyến Tàu Cuối Hạ | 110 | T13 | `ended` |
| Cú Nhảy Mùa Đông | 101 | K | `ended` |

Mỗi phim gán 1 đến 2 thể loại phù hợp.

### Suất chiếu

- Mỗi phòng 4 suất mỗi ngày, giờ Việt Nam: 10:00, 13:30, 16:45, 20:00. Chỉ dùng phim `now_showing`, xoay vòng; phòng IMAX chỉ chiếu phim dài, hợp với định dạng.
- Suất của 7 ngày tới ở trạng thái `on_sale`, riêng ngày thứ 7 để `draft` một vài suất để demo thao tác mở bán.
- Suất của 14 ngày trước ở trạng thái `completed`, kèm khoảng 40 đặt chỗ `confirmed` ngẫu nhiên (có vé, một phần đã `checked_in`) và vài đặt chỗ `cancelled`, để dashboard báo cáo có dữ liệu.
- Thêm vài đặt chỗ `confirmed` cho suất sắp chiếu để demo xem ghế đã bán trên sơ đồ.

### Bảng giá mặc định (VND)

| Định dạng | Ghế thường (thường / cuối tuần) | VIP (thường / cuối tuần) | Ghế đôi (thường / cuối tuần) |
| :-- | :-- | :-- | :-- |
| 2D | 80.000 / 95.000 | 100.000 / 115.000 | 190.000 / 220.000 |
| 3D | 100.000 / 115.000 | 120.000 / 135.000 | 230.000 / 260.000 |
| IMAX | 120.000 / 135.000 | 140.000 / 155.000 | 270.000 / 300.000 |

“Thường” là thứ Hai đến thứ Năm, “cuối tuần” là thứ Sáu đến Chủ nhật. Để demo quy tắc ghi đè theo cụm rạp, Cinema Cầu Giấy có thêm một quy tắc riêng: 2D, ghế thường, ngày thường là 75.000.

### Combo bắp nước

| Combo | Giá (VND) |
| :-- | :-- |
| Combo 1 người (1 bắp, 1 nước) | 79.000 |
| Combo 2 người (1 bắp lớn, 2 nước) | 129.000 |
| Bắp lớn | 55.000 |
| Nước ngọt | 35.000 |

## 6. Danh sách nội dung cần có trong README

- Cách cài đặt và chạy: `docker compose up` và chạy từng service bằng `npm run dev`.
- Danh sách biến môi trường (trỏ về tab này), cách sinh khóa.
- Bảng tài khoản demo cho từng vai trò trên bản cloud.
- URL bản triển khai: SPA, Swagger UI của từng service, Mailpit (nếu có).
- Mỗi service và mỗi module có README ngắn: chức năng, endpoint, bảng dữ liệu, cách kiểm thử.

## 7. Triển khai cloud (Vercel và Render, gói free)

Nhóm chỉ dùng gói miễn phí. Bố cục:

| Thành phần | Chạy ở | Ghi chú |
| :-- | :-- | :-- |
| SPA | Vercel (static) | `vercel.json` chuyển tiếp `/api` và `/share` sang Core API |
| `api`, `payment`, `notification` | 3 Web Service trên Render, runtime Docker (dùng Dockerfile của từng service), gói Free | Health check path `/health`, bật tự deploy từ nhánh `main` |
| PostgreSQL | 1 Render Postgres gói Free | Một database, hai schema `core` và `payment` (tab Cơ sở dữ liệu, mục 7) |
| Email | Nhà cung cấp SMTP bên ngoài | Mailpit không chạy được trên Render free vì Web Service chỉ mở cổng HTTP |

### 7.1 SPA và cookie (quan trọng)

Refresh token nằm trong cookie `SameSite=Strict`. SPA trên `*.vercel.app` và API trên `*.onrender.com` là hai site khác nhau, nên nếu FE gọi thẳng URL của API thì trình duyệt không gửi và không nhận cookie, phiên đăng nhập sẽ hỏng. Cách xử lý: **FE luôn gọi API bằng đường dẫn tương đối `/api/v1/...`** và ở mọi môi trường có một proxy cùng origin:

- Máy dev: Vite `server.proxy` cho `/api` và `/share` sang `http://localhost:3001`.
- Docker Compose: nginx của service `web` proxy sang `api:3001`.
- Cloud: Vercel rewrites, thay `<tên-api>` bằng tên Web Service của Core API:

```json
{
  "rewrites": [
    { "source": "/api/:path*", "destination": "https://<tên-api>.onrender.com/api/:path*" },
    { "source": "/share/:path*", "destination": "https://<tên-api>.onrender.com/share/:path*" },
    { "source": "/(.*)", "destination": "/index.html" }
  ]
}
```

Vì vậy `VITE_API_BASE_URL=/api/v1`, và `ALLOWED_ORIGINS` phải chứa URL của SPA (`https://<tên-spa>.vercel.app`) vì header `Origin` là của SPA. Trên cloud đặt `COOKIE_SECURE=true`. Request đi qua hai lớp proxy (Vercel rồi Render), nên cấu hình `trust proxy` của Express đúng số lớp và kiểm tra bằng cách in `req.ip`, nếu không rate limit sẽ nhìn thấy cùng một IP cho mọi người.

### 7.2 Biến môi trường trên cloud

| Biến | Giá trị trên cloud |
| :-- | :-- |
| `PORT` | Render đặt sẵn (mặc định 10000). Service đọc từ biến này, không gán cứng 3001, 3002, 3003 |
| `DATABASE_URL` | Chuỗi kết nối dùng role `core_app` hoặc `payment_app` (không dùng tài khoản quản trị), host lấy từ Internal Database URL của Render |
| `DB_SCHEMA` | `core` cho `api`, `payment` cho `payment`; trên máy là `public` |
| `DB_SSL` | `true` khi nối từ ngoài Render (chạy script SQL từ máy), `false` khi nối nội bộ trong Render |
| `COOKIE_SECURE` | `true` |
| `ALLOWED_ORIGINS`, `WEB_BASE_URL` | URL của SPA trên Vercel |
| `PAYMENT_BASE_URL`, `NOTIFICATION_BASE_URL`, `CORE_WEBHOOK_URL` | URL công khai `https://<tên>.onrender.com` của từng service. Lời gọi giữa các service vẫn được bảo vệ bằng API key, token dịch vụ và HMAC |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Thông tin của nhà cung cấp SMTP (mục 7.5) |
| `SEED_ON_START`, `SEED_DEMO_PASSWORD` | `true` ở lần deploy đầu; mật khẩu demo riêng cho cloud, ghi trong README nộp cho giảng viên |

Các khóa (`JWT_SECRET`, API key, khóa HMAC, khóa Ed25519) sinh mới cho cloud (xem mục 3), đặt trong phần Environment của từng Web Service, không dùng lại khóa trên máy.

### 7.3 Triển khai và migration

- Entrypoint của mỗi service chạy `npm run migrate`, rồi `npm run seed` nếu `SEED_ON_START=true`, rồi khởi động, giống Docker Compose. Không dựa vào lệnh pre-deploy của Render.
- Thứ tự lần đầu: tạo Render Postgres, chạy script SQL (tab Cơ sở dữ liệu, mục 7), deploy `api`, `payment`, `notification`, cuối cùng deploy SPA lên Vercel với `vercel.json` ở trên.
- Đặt `SEED_ON_START=false` sau lần deploy đầu để các lần deploy sau không chạy seed không cần thiết (seed chạy lặp lại vẫn an toàn).

### 7.4 Giới hạn của gói free và cách xử lý

- **Service ngủ:** web service free tự tắt sau 15 phút không có request, bật lại mất khoảng 1 phút. Trước khi demo hoặc nộp bài, gọi `/health` của cả ba service và đợi tất cả phản hồi. Nếu `api` đã chạy mà `payment` còn ngủ, lần tạo thanh toán đầu sẽ hết thời gian chờ. Request đầu qua Vercel khi `api` đang ngủ cũng có thể bị timeout, nên làm nóng trước.
- **Hạn mức giờ chạy:** mỗi workspace có 750 giờ chạy free mỗi tháng, tính chung cho mọi web service free. Ba service chạy liên tục cả tháng sẽ vượt hạn mức, nên **không** dùng ping giữ thức định kỳ. Cả nhóm dùng chung một workspace Render, một người đứng tên.
- **Database hết hạn:** Postgres free hết hạn 30 ngày sau khi tạo và không có sao lưu. Tạo database vào cuối tuần 3, ghi ngày hết hạn vào README. Khi hết hạn: tạo Postgres mới, chạy lại script SQL, đổi `DATABASE_URL` của hai service, deploy lại (migration và seed tự chạy).
- **Hệ thống file tạm:** không lưu file người dùng tải lên trên service. Ảnh poster dùng URL ngoài hoặc ảnh trong repo.
- Hỏi giảng viên chấm trên bản cloud hay chạy `docker compose up`; nếu chấm bằng Docker Compose thì phần cloud chỉ cần có bản chạy được để minh họa.
- Gói và giới hạn của Render có thể đổi; kiểm tra lại trên trang giá của Render trước khi nộp.

### 7.5 Email trên cloud

Dùng một nhà cung cấp SMTP có gói free, ví dụ Mailtrap (hộp thư ảo, không gửi thật) hoặc Brevo (gửi thật). Hộp thư ảo an toàn khi thử nghiệm nhưng giảng viên không xem được; khi đó chụp ảnh email vé và email xác thực đưa vào báo cáo và video demo, hoặc chia sẻ quyền xem hộp thư. Nhà cung cấp gửi thật thường yêu cầu xác minh địa chỉ gửi. Kiểm tra giới hạn gói free hiện tại của nhà cung cấp bạn chọn.
