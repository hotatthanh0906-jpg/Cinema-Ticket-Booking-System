# Hợp đồng API

Đây là hợp đồng giữa front-end và back-end, và giữa các service. FE dùng nó để dựng dữ liệu giả; BE dùng nó làm đặc tả khi viết schema zod. Muốn đổi hợp đồng thì mở PR sửa tab này và OpenAPI, có ít nhất một người của mảng đối diện duyệt.

Ký hiệu quyền: **G** khách vãng lai (không cần token), **C** customer, **S** staff, **M** manager, **A** admin. “Rạp mình” nghĩa là giới hạn theo `cinemaId` trong token. Mọi đường dẫn Core API nằm dưới `/api/v1` trừ khi ghi khác. Cột “Mảng” cho biết ai sở hữu endpoint.

## 1. Xác thực

- **Access token**: JWT ký HS256 bằng `JWT_SECRET` (từ 32 byte), chỉ chấp nhận thuật toán `HS256`. Claims: `sub` (id người dùng), `role`, `cinemaId` (chỉ staff, manager), `iss` = `cinema-core`, `aud` = `cinema-web`, `iat`, `exp` (15 phút). FE gửi trong header `Authorization: Bearer <token>` và chỉ giữ trong bộ nhớ.
- **Refresh token**: cookie `refresh_token`, `HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth`, sống 7 ngày, xoay vòng mỗi lần dùng. Dùng lại token cũ thì trả 401 `REFRESH_REUSED` và thu hồi cả họ token. Khi tải lại trang, FE gọi `POST /auth/refresh` để lấy access token mới. FE gọi các endpoint `/auth/*` với `credentials: 'include'`.
- **Danh tính khách vãng lai**: lần giữ ghế đầu tiên Core trả `guestToken` (chuỗi ngẫu nhiên). FE lưu trong `sessionStorage` và gửi lại ở header `X-Guest-Token` cho các lời gọi tiếp theo (giữ ghế, đặt chỗ, thanh toán, xem đặt chỗ). Server chỉ lưu bản băm của token này.

## 2. Core API: tài khoản và người dùng (mảng 1)

| Endpoint | Quyền | Mô tả |
| :-- | :-- | :-- |
| `POST /auth/register` | G | Body `email`, `password`, `fullName`, `phone`. 201, gửi email xác thực. 409 `EMAIL_TAKEN`. |
| `POST /auth/verify-email` | G | Body `token`. 204. |
| `POST /auth/resend-verification` | G | Body `email`. Luôn 204 (không lộ email có tồn tại hay không). |
| `POST /auth/login` | G | Body `email`, `password`. 200 trả `accessToken` và đặt cookie refresh. 401 `INVALID_CREDENTIALS`; 403 `EMAIL_NOT_VERIFIED` hoặc `ACCOUNT_LOCKED`. |
| `POST /auth/refresh` | cookie | Kiểm tra header `Origin`. 200 trả access token mới và đặt cookie mới. 401 `REFRESH_REUSED`; 403 `ORIGIN_NOT_ALLOWED`. |
| `POST /auth/logout` | cookie | Kiểm tra `Origin`. 204, thu hồi cả họ token. |
| `POST /auth/forgot-password` | G | Body `email`. Luôn 204. |
| `POST /auth/reset-password` | G | Body `token`, `newPassword`. 204, thu hồi mọi refresh token của người đó. |
| `POST /auth/change-password` | C, S, M, A | Body `currentPassword`, `newPassword`. 204. |
| `GET /users/me` | C, S, M, A | Hồ sơ của mình. |
| `PATCH /users/me` | C, S, M, A | Body `fullName`, `phone`. |
| `GET /users` | A | Lọc `role`, `status`, `q`; phân trang. |
| `POST /users` | A | Tạo staff hoặc manager: `email`, `fullName`, `password`, `role`, `cinemaId`. |
| `PATCH /users/:id` | A | Đổi `role`, `cinemaId`, `status` (`active` hoặc `locked`). Khóa thì thu hồi token. |

## 3. Core API: danh mục và lịch chiếu (mảng 2)

| Endpoint | Quyền | Mô tả |
| :-- | :-- | :-- |
| `GET /genres` | G | Danh sách thể loại. |
| `POST /genres`, `PATCH /genres/:id`, `DELETE /genres/:id` | A | Quản lý thể loại. |
| `GET /movies` | G | Lọc `q`, `genreId`, `status` (`now_showing`, `coming_soon`, `ended`); sort `releaseDate`, `title`. |
| `GET /movies/:id` | G | Chi tiết phim kèm thể loại. |
| `POST /movies`, `PATCH /movies/:id`, `DELETE /movies/:id` | A | Xóa phim đã có suất chiếu trả 409 `INVALID_STATE`. |
| `GET /search/suggestions` | G | Query `q` (từ 2 ký tự), trả tối đa 8 phim `{ id, title, posterUrl }`. Tìm không phân biệt dấu. |
| `GET /cinemas`, `GET /cinemas/:id` | G | Cụm rạp. |
| `POST /cinemas`, `PATCH /cinemas/:id`, `DELETE /cinemas/:id` | A | Quản lý cụm rạp. |
| `GET /cinemas/:cinemaId/rooms` | M (rạp mình), A | Danh sách phòng của rạp. |
| `POST /cinemas/:cinemaId/rooms` | A | Tạo phòng. |
| `GET /rooms/:id` | M (rạp mình), A | Chi tiết phòng kèm toàn bộ ghế. |
| `PATCH /rooms/:id`, `DELETE /rooms/:id` | A | Sửa tên, trạng thái; xóa phòng chưa có suất chiếu. |
| `PUT /rooms/:id/seats` | A | Thay toàn bộ sơ đồ ghế. 409 nếu phòng có suất đang mở bán hoặc đã bán vé. |
| `GET /showtimes` | G | Lọc `movieId`, `cinemaId`, `date` (YYYY-MM-DD), `format` (`2D`, `3D`, `IMAX`), `timeFrom`, `timeTo` (HH:mm). Guest và customer chỉ thấy `on_sale`; M và A thêm được `status`. |
| `GET /showtimes/:id` | G | Chi tiết suất: phim, rạp, phòng, giờ, định dạng, giá thấp nhất. |
| `POST /showtimes` | M (rạp mình), A | Body `movieId`, `roomId`, `startsAt`, `format`, `languageMode`. Tạo ở trạng thái `draft`. 409 `SHOWTIME_OVERLAP`. |
| `PATCH /showtimes/:id` | M (rạp mình), A | Chỉ khi `draft`. |
| `PATCH /showtimes/:id/status` | M (rạp mình), A | Body `status` là `on_sale` hoặc `cancelled`. 409 `INVALID_STATE` nếu sai thứ tự. |
| `DELETE /showtimes/:id` | M (rạp mình), A | Chỉ khi `draft`. |
| `GET /price-rules` | M, A | Danh sách quy tắc giá. |
| `POST /price-rules`, `PATCH /price-rules/:id`, `DELETE /price-rules/:id` | A | Quản lý giá. |
| `GET /combos` | G | Combo bắp nước đang bán. |
| `POST /combos`, `PATCH /combos/:id`, `DELETE /combos/:id` | A | Quản lý combo. |
| `GET /share/movies/:id` | G | **Ngoài `/api/v1`.** Trang chia sẻ phim render phía server (HTML), có thẻ Open Graph, escape dữ liệu. |

## 4. Core API: chọn ghế và đặt vé (mảng 3)

| Endpoint | Quyền | Mô tả |
| :-- | :-- | :-- |
| `GET /showtimes/:id/seats` | G | Sơ đồ ghế và trạng thái từng ghế. `Cache-Control: no-store`. FE polling 3 đến 5 giây khi đang ở trang chọn ghế. |
| `POST /showtimes/:id/holds` | G, C | Body `seatIds` (1 đến 8). 201 trả `holdId`, `expiresAt`, và `guestToken` (chỉ khi là guest và chưa có). 409 `SEAT_UNAVAILABLE`; 422 `INVALID_SEAT_SELECTION`. |
| `DELETE /holds/:holdId` | chủ lần giữ | 204, nhả ghế. Chủ là customer (token) hoặc guest (`X-Guest-Token`). |
| `POST /bookings` | G, C | Body `holdId`, `contact`, `combos`. Tạo đặt chỗ `pending_payment`. 409 `HOLD_EXPIRED`. |
| `GET /bookings/:id` | chủ, M (rạp mình), A | Chi tiết đặt chỗ. Có vé khi đã `confirmed`. FE polling endpoint này sau khi thanh toán. |
| `POST /bookings/:id/payments` | chủ | Tạo giao dịch thanh toán (Core gọi Payment). 201 trả `paymentId`, `status`. |
| `POST /bookings/:id/payments/:paymentId/simulate` | chủ | Body `outcome`: `success` hoặc `failed`. 202. Mô phỏng người dùng bấm thanh toán ở cổng giả lập. |
| `POST /guest/bookings/lookup` | G | Body `code`, `email`. Trả đặt chỗ đã che thông tin, hoặc 404. |
| `POST /guest/bookings/cancel` | G | Body `code`, `email`. 200 hoặc 409 `CANCELLATION_NOT_ALLOWED`. |
| `GET /me/bookings` | C | Lịch sử đặt vé của mình, phân trang, sort `createdAt`. |
| `GET /me/bookings/:id` | C | Chi tiết đặt chỗ của mình (404 nếu không phải của mình). |
| `POST /me/bookings/:id/cancel` | C | Hủy theo chính sách. |
| `GET /bookings` | M (rạp mình), A | Lọc `cinemaId`, `showtimeId`, `status`, `code`, `from`, `to`; phân trang. |
| `POST /bookings/:id/cancel` | M (rạp mình), A | Hủy hộ khách. |

## 5. Core API: vận hành, báo cáo, nội bộ (mảng 4)

| Endpoint | Quyền | Mô tả |
| :-- | :-- | :-- |
| `POST /check-ins` | S, M (rạp mình), A | Body `ticketCode`. 200 trả thông tin vé. 404 `NOT_FOUND`; 409 `TICKET_ALREADY_USED` hoặc `INVALID_STATE`. |
| `GET /showtimes/:id/attendees` | S, M (rạp mình), A | Danh sách khán giả của suất: ghế, tên che bớt, trạng thái soát vé. |
| `GET /reports/revenue` | M (rạp mình), A | Query `from`, `to`, `groupBy` (`day`, `week`, `month`), `cinemaId`, `movieId`. Trả `[{ period, revenue, tickets }]`. |
| `GET /reports/tickets` | M (rạp mình), A | Query `from`, `to`, `groupBy` (`movie`, `cinema`), `cinemaId`. Trả số vé bán. |
| `GET /reports/occupancy` | M (rạp mình), A | Query `from`, `to`, `groupBy` (`showtime`, `movie`), `cinemaId`, `movieId`. Trả `soldSeats`, `totalSeats`, `rate`. |
| `POST /internal/webhooks/payment` | Payment (HMAC) | Nhận kết quả thanh toán. Xem mục 7. |
| `GET /health` | G | Có ở cả 3 service: trạng thái và kết nối CSDL. |
| `GET /docs`, `GET /openapi.json` | G | Swagger UI và đặc tả OpenAPI (ở mọi service). |

## 6. Mẫu JSON cho các endpoint chính

Đăng nhập (`POST /auth/login`), phản hồi 200 (kèm `Set-Cookie: refresh_token=...`):

```json
{ "data": { "accessToken": "eyJ...", "expiresIn": 900, "user": { "id": "...", "email": "an@example.com", "fullName": "Nguyễn Văn An", "role": "customer", "cinemaId": null } } }
```

Sơ đồ ghế (`GET /showtimes/:id/seats`). `status` là `available`, `held` (người khác đang giữ), `heldByMe`, hoặc `sold`:

```json
{ "data": { "showtimeId": "...", "roomName": "Phòng 1", "rows": ["A", "B", "C"],
  "seats": [ { "id": "...", "row": "A", "number": 1, "colSpan": 1, "type": "standard", "status": "available", "price": 95000 },
             { "id": "...", "row": "H", "number": 5, "colSpan": 2, "type": "couple", "status": "held", "price": 220000 } ] },
  "serverTime": "2026-12-20T12:30:00Z" }
```

Giữ ghế (`POST /showtimes/:id/holds`). Yêu cầu và phản hồi 201:

```json
{ "seatIds": ["...", "..."] }
```

```json
{ "data": { "holdId": "...", "seatIds": ["...", "..."], "seatAmount": 190000, "expiresAt": "2026-12-20T12:40:00Z", "guestToken": "Xk3..." } }
```

Xung đột (409):

```json
{ "error": { "code": "SEAT_UNAVAILABLE", "message": "Một số ghế vừa được người khác chọn", "details": [ { "field": "seatIds", "seatId": "...", "message": "Ghế F7 đã được giữ" } ], "requestId": "..." } }
```

Tạo đặt chỗ (`POST /bookings`) và đối tượng đặt chỗ trả về:

```json
{ "holdId": "...", "contact": { "fullName": "Nguyễn Văn An", "email": "an@example.com", "phone": "0901234567" }, "combos": [ { "comboId": "...", "quantity": 2 } ] }
```

```json
{ "data": { "id": "...", "code": "CB7K9Q2M", "status": "pending_payment", "expiresAt": "2026-12-20T12:40:00Z",
  "showtime": { "id": "...", "movieTitle": "...", "cinemaName": "...", "roomName": "Phòng 1", "startsAt": "2026-12-20T13:30:00Z", "format": "2D" },
  "seats": [ { "label": "F7", "type": "standard", "price": 95000 } ],
  "combos": [ { "name": "Combo 1 người", "quantity": 2, "unitPrice": 79000 } ],
  "seatAmount": 95000, "comboAmount": 158000, "totalAmount": 253000,
  "tickets": [] } }
```

Khi `status` là `confirmed`, mỗi phần tử trong `tickets` có dạng `{ "ticketCode": "...", "seatLabel": "F7", "status": "valid" }`.

Soát vé (`POST /check-ins`), phản hồi 200:

```json
{ "data": { "ticketCode": "...", "seatLabel": "F7", "movieTitle": "...", "roomName": "Phòng 1", "startsAt": "2026-12-20T13:30:00Z", "checkedInAt": "2026-12-20T13:02:11Z" } }
```

## 7. Payment service (`/v1`, chỉ gọi từ Core)

| Endpoint | Mô tả |
| :-- | :-- |
| `POST /v1/payments` | Body `bookingId`, `amount` (VND), `currency` = `VND`. 201 trả `paymentId`, `status` = `pending`. Quyền token dịch vụ: `payments:create`. |
| `GET /v1/payments/:id` | Trạng thái giao dịch. Quyền: `payments:read`. |
| `POST /v1/payments/:id/simulate` | Body `outcome` = `success` hoặc `failed`. 202; sau đó Payment gửi webhook về Core. Quyền: `payments:simulate`. |
| `POST /v1/payments/:id/refund` | Body `amount`. 202; sau đó gửi webhook `payment.refunded`. Quyền: `payments:refund`. |
| `GET /health` | Kiểm tra sức khỏe, không cần xác thực. |

**Webhook Payment gửi về Core** (`POST {CORE_WEBHOOK_URL}`, tức `/internal/webhooks/payment`):

- Header: `X-Webhook-Id` (id sự kiện, UUID), `X-Webhook-Timestamp` (giây Unix), `X-Webhook-Signature: sha256=<hex>`.
- Chữ ký = HMAC-SHA256 của chuỗi `<timestamp>.<raw body>` với khóa `WEBHOOK_HMAC_SECRET`, tính trên body thô (chưa parse).
- Core từ chối 401 `INVALID_SIGNATURE` nếu chữ ký sai (so sánh an toàn thời gian) hoặc timestamp lệch quá 300 giây. Nhận lại cùng `X-Webhook-Id` thì trả 200 và bỏ qua (idempotent).
- Payment gửi lại webhook (tối đa 5 lần, cách nhau tăng dần) cho đến khi Core trả 2xx.

```json
{ "eventId": "...", "type": "payment.succeeded", "paymentId": "...", "bookingId": "...", "amount": 253000, "currency": "VND", "occurredAt": "2026-12-20T12:33:00Z" }
```

Các giá trị `type`: `payment.succeeded`, `payment.failed`, `payment.refunded`.

## 8. Notification service (`/v1`, chỉ gọi từ Core)

Tất cả trả 202 khi đã nhận, gửi email bất đồng bộ qua SMTP (Mailpit khi chạy cục bộ). Dữ liệu người dùng đưa vào email phải được escape. Core gọi lại tối đa 3 lần với thời gian chờ tăng dần nếu nhận 5xx.

| Endpoint | Body chính |
| :-- | :-- |
| `POST /v1/notifications/email-verification` | `to`, `fullName`, `verifyUrl` |
| `POST /v1/notifications/password-reset` | `to`, `fullName`, `resetUrl` |
| `POST /v1/notifications/booking-confirmation` | `to`, `booking` (`code`, `movieTitle`, `cinemaName`, `roomName`, `startsAt`, `totalAmount`), `tickets` (`ticketCode`, `seatLabel`); service sinh mã QR cho từng vé và đính trong email |
| `POST /v1/notifications/booking-cancellation` | `to`, `booking` (`code`, `refundAmount`) |
| `GET /health` | Không cần xác thực. |

## 9. Bảo mật server-to-server

| Hướng gọi | API key (`X-API-Key`) | Token dịch vụ Ed25519 | HMAC webhook |
| :-- | :-- | :-- | :-- |
| Core → Payment | Có (`PAYMENT_API_KEY`) | Có, `aud` = `payment` | Không |
| Core → Notification | Có (`NOTIFICATION_API_KEY`) | Có, `aud` = `notification` | Không |
| Payment → Core (webhook) | Không | Không | Có |

- **API key**: so sánh bằng `crypto.timingSafeEqual`; mỗi môi trường một khóa riêng.
- **Token dịch vụ**: JWT ký EdDSA, Core giữ khóa riêng (`SERVICE_TOKEN_PRIVATE_KEY`), Payment và Notification chỉ giữ khóa công khai (`SERVICE_TOKEN_PUBLIC_KEY`). Claims: `iss` = `cinema-core`, `aud` = tên service nhận, `scope` (ví dụ `payments:create`), `jti`, `iat`, `exp` = `iat` + 60 giây. Service nhận kiểm tra chữ ký, `iss`, `aud`, `exp`, `scope`; sai thì 401.
- Mọi lời gọi giữa service đặt timeout (mặc định 5 giây) và gửi kèm `X-Request-Id`.
- Kiểm thử bắt buộc (ghi vào báo cáo): webhook sai chữ ký hoặc cũ hơn 5 phút trả 401; token dịch vụ sai `aud` trả 401; gửi lại cùng `X-Webhook-Id` không tạo thêm vé.
