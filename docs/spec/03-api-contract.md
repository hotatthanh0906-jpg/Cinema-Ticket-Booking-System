# Hợp đồng API

Đây là hợp đồng giữa front-end và back-end, và giữa các service. FE dùng nó để dựng dữ liệu giả; BE dùng nó làm đặc tả khi viết schema zod. Muốn đổi hợp đồng thì mở PR sửa tab này và OpenAPI, có ít nhất một người của mảng đối diện duyệt.

Ký hiệu quyền: **G** khách vãng lai (không cần token), **C** customer, **S** staff, **M** manager, **A** admin. “Rạp mình” nghĩa là giới hạn theo `cinemaId` trong token. Mọi đường dẫn Core API nằm dưới `/api/v1` trừ khi ghi khác. Cột “Mảng” cho biết ai sở hữu endpoint.

## 1. Xác thực

- **Access token**: JWT ký HS256 bằng `JWT_SECRET` (từ 32 byte), chỉ chấp nhận thuật toán `HS256`. Claims: `sub` (id người dùng), `role`, `cinemaId` (chỉ staff, manager), `iss` = `cinema-core`, `aud` = `cinema-web`, `iat`, `exp` (15 phút). FE gửi trong header `Authorization: Bearer <token>` và chỉ giữ trong bộ nhớ.
- **Refresh token**: cookie `refresh_token`, `HttpOnly; Secure; SameSite=Strict; Path=/api/v1/auth`, sống 7 ngày, xoay vòng mỗi lần dùng. Dùng lại token cũ thì trả 401 `REFRESH_REUSED` và thu hồi cả họ token. Khi tải lại trang, FE gọi `POST /auth/refresh` để lấy access token mới. FE gọi các endpoint `/auth/*` với `credentials: 'include'`.
- **Danh tính khách vãng lai**: lần giữ ghế đầu tiên Core trả `guestToken` (chuỗi ngẫu nhiên). FE lưu trong `sessionStorage` và gửi lại ở header `X-Guest-Token` cho các lời gọi tiếp theo (giữ ghế, đặt chỗ, thanh toán, xem đặt chỗ). Server chỉ lưu bản băm của token này.

### Middleware xác thực và phân quyền (task 1.5)

- `authenticate` nhận Authorization dạng Bearer; thiếu header trả 401
  `UNAUTHENTICATED`. Header có nhưng rỗng/sai scheme/thiếu token hoặc sai token
  trả 401 `INVALID_TOKEN`; token hết hạn trả 401 `TOKEN_EXPIRED`.
  `optionalAuthenticate` chỉ cho guest khi header hoàn toàn vắng mặt, xóa
  `req.user` và phạm vi rạp cũ; header lỗi không được fallback sang guest.
- JWT được verify bằng helper task 1.2. Sau đó đọc đúng các trường tài khoản
  cần thiết từ DB; user không tồn tại trả 401 `INVALID_TOKEN`. Khóa quản trị
  hoặc khóa tạm còn hạn trả 403 `ACCOUNT_LOCKED`; chưa active/xác thực trả 403
  `EMAIL_NOT_VERIFIED`. Role/cinemaId khác claims trả 401 `INVALID_TOKEN` để
  client refresh. UUID được đối chiếu theo giá trị, không phân biệt hoa thường.
  Lỗi đọc DB truyền đến middleware lỗi dưới dạng 500, không đổi thành 401.
- Factory xác thực có tùy chọn nội bộ `allowTemporaryLock: true` chỉ dành cho
  route khôi phục bằng `change-password` của task 1.4. Nó không bỏ qua khóa
  quản trị, xác thực email hay chữ ký JWT. Các route khác dùng mặc định false.
- `req.user` chỉ có `{ id, role, cinemaId }`, không lấy quyền từ body/query hoặc
  cookie refresh. `authorize(...roles)` yêu cầu user hợp lệ; thiếu trả 401,
  sai role trả 403 `FORBIDDEN`. Danh sách rỗng/role ngoài bốn role tài khoản là
  lỗi cấu hình lúc khởi tạo route. Route G,C dùng helper riêng chỉ cho guest
  đã qua optional auth hoặc customer, chặn staff/manager/admin bằng 403.
- `scopeToCinema` chỉ dùng cho staff/manager/admin: staff/manager bắt buộc có
  cinemaId UUID hợp lệ, gán `req.cinemaScope` theo danh tính; admin gán null.
  Customer trả 403; thiếu/sai danh tính trả 401. Không lấy scope từ request.
  Repository phải áp scope vào cả SELECT/UPDATE/DELETE. Thiếu scope là lỗi
  cấu hình, không được hiểu là admin. CinemaId tường minh ngoài phạm vi trả
  404 `NOT_FOUND` cho cả danh sách và chi tiết, không bỏ qua bộ lọc hoặc trả dữ
  liệu rạp khác. Validate query/params trước khi sử dụng giá trị này.
- Helper quyền sở hữu chỉ cho customer khớp userId có giá trị hoặc guest khớp
  guestTokenHash có giá trị. Guest token phải là chuỗi không chỉ gồm khoảng
  trắng, giữ nguyên nội dung khi băm. Hash so sánh bằng timingSafeEqual trên
  buffer hợp lệ cùng độ dài. Tài nguyên gắn userId không được mở bằng guest
  header; khi có user đã xác thực không fallback sang guest. Sai chủ, thiếu
  token hoặc tài nguyên không tồn tại đều cùng 404 `NOT_FOUND`.
- Helper đọc booking cho phép thêm admin hoặc manager đúng phạm vi rạp theo
  contract; staff trả 403. Nhánh quản trị này không áp dụng cho payment/hold;
  helper quyền sở hữu mặc định không có ngoại lệ admin. cinemaId của booking
  phải do repository suy ra qua showtime/room, không lấy từ client. Helper chỉ
  kiểm tra truy cập; response vẫn phải dùng DTO để không trả guestTokenHash.

## 2. Core API: tài khoản và người dùng (mảng 1)

### Bảo mật HTTP và giới hạn tần suất (task 1.6)

- `/api/v1` giới hạn 300 request/phút/IP; riêng `POST /auth/login` thêm giới hạn
  10 request/15 phút/IP, tính cả thành công và lỗi validation/nghiệp vụ; riêng
  `POST /auth/forgot-password` có limiter độc lập 5 request/15 phút/IP (không dùng
  chung bộ đếm với login), phản hồi 204 và 429 đều không lộ email có tồn tại hay
  không. Các limiter chạy trước validate và service (bcrypt/DB/email). JSON sai cú
  pháp hoặc quá lớn bị parser chung từ chối trước khi đến limiter route, vẫn tính
  vào giới hạn toàn cục. Đây là giới hạn theo IP, độc lập với khóa tài khoản sau
  5 lần sai mật khẩu của task 1.4.
- Vượt ngưỡng trả 429 `RATE_LIMITED`, `Retry-After` là số giây nguyên cần chờ,
  lỗi JSON chuẩn có `requestId`, `Cache-Control: no-store`. Các header `RateLimit`
  và `RateLimit-Policy` mô tả hạn mức. Bộ đếm trong bộ nhớ riêng cho mỗi instance;
  khởi động lại process sẽ reset và chưa chia sẻ giữa nhiều replica.
- CORS chỉ áp dụng `/api/v1`, dùng `ALLOWED_ORIGINS`, bật credentials, không dùng
  wildcard. Origin ngoài danh sách hoặc `null` không nhận header cho phép CORS;
  middleware không tự biến chúng thành lỗi 500. Request server-to-server không
  có Origin vẫn đi tiếp. Refresh/logout luôn có kiểm tra Origin riêng trả 403.
- Preflight hợp lệ được trả 204 trước parser và limiter. Cho phép các header
  `Authorization`, `Content-Type`, `X-Guest-Token`, `X-Request-Id`; expose
  `X-Request-Id`, `Retry-After`, `RateLimit`, `RateLimit-Policy` cho trình duyệt.
- Helmet gắn header bảo mật chung. `/docs` giữ CSP với script cùng origin,
  style inline và ảnh data; chỉ tắt `upgrade-insecure-requests` riêng docs khi
  chạy HTTP cục bộ. CSP chặt của `/share/movies/:id` được giữ nguyên.
- JSON parser giới hạn 100kb chỉ nằm trong router `/api/v1`, sau nhánh webhook
  dùng raw body. CORS và limiter API không áp dụng webhook, SSR, docs hay health.

### Endpoint

| Endpoint | Quyền | Mô tả |
| :-- | :-- | :-- |
| `POST /auth/register` | G | Body `email`, `password`, `fullName`; `phone` tùy chọn (quy tắc bên dưới). 201, trả hồ sơ chờ xác thực theo mẫu bên dưới và gửi email xác thực. 409 `EMAIL_TAKEN`. |
| `POST /auth/verify-email` | G | Body `token`. 204 không có body khi thành công. 401 `INVALID_TOKEN` hoặc `TOKEN_EXPIRED`; 422 `VALIDATION_ERROR`. Quy tắc chi tiết bên dưới. |
| `POST /auth/resend-verification` | G | Body `email`. Các nhánh nghiệp vụ với email hợp lệ đều trả 204 không có body (không lộ email có tồn tại hay không). Quy tắc gửi lại và hiệu lực link cũ bên dưới. |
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
| `PATCH /users/:id` | A | Đổi `role`, `cinemaId`, `status` theo quy tắc xác thực bên dưới. Khóa thì thu hồi token. |
| `DELETE /users/:id` | A | Xóa tài khoản chưa có dữ liệu nghiệp vụ tham chiếu. Không body; thành công 204. |

### Quản lý người dùng — task 6.5a

- Các endpoint quản trị chỉ dành cho admin; GET/PATCH `/users/me` vẫn cho C/S/M/A.
  Mọi phản hồi users có `Cache-Control: no-store`. DTO quản trị chỉ gồm
  `{ id, email, fullName, role, cinemaId, status, emailVerifiedAt, createdAt }`;
  không có mật khẩu, hash, bộ đếm đăng nhập hoặc token. `createdAt` là ISO 8601
  UTC; `emailVerifiedAt` là ISO 8601 UTC hoặc null, chỉ đọc trong DTO quản trị.
- GET `/users` lọc `role`, `status`, `q` (tối đa 200 ký tự, tìm chuỗi con không
  phân biệt hoa thường trong email/họ tên; `%`, `_`, `\` là ký tự thường).
  `page` mặc định 1, `pageSize` mặc định 20/tối đa 100. Sort cho phép `createdAt`,
  `fullName`, `email` với asc/desc, mặc định `createdAt:desc`, thêm id để ổn định.
  Response `{ data: [DTO], meta: { page, pageSize, total, totalPages } }`.
- POST chỉ tạo staff/manager gắn một rạp tồn tại. Admin xác nhận email khi tạo,
  nên tài khoản có `status: active`, `emailVerifiedAt` bằng thời điểm tạo và có
  thể đăng nhập ngay. Mật khẩu theo rule đăng ký. Thành công 201 `{ data: DTO }`,
  `Location: /api/v1/users/<id>`. Trùng email (kể cả đồng thời) trả 409 EMAIL_TAKEN;
  rạp không tồn tại trả 422 VALIDATION_ERROR với field cinemaId.
- PATCH body không rỗng, chỉ nhận role/cinemaId/status; trả 200 `{ data: DTO }`.
  Kiểm tra cặp role–cinema sau khi kết hợp body với bản ghi hiện tại: staff/manager
  bắt buộc có rạp hợp lệ; customer/admin không có rạp. Chuyển khỏi vai trò nhân sự
  tự xóa cinemaId; cố gửi cinemaId khác null cho customer/admin trả 422.
- Không được tự khóa/tự hạ quyền hoặc làm mất admin active cuối cùng: 409
  INVALID_STATE. Cập nhật quản trị khóa các admin active theo thứ tự id, kiểm tra
  lại người thao tác, sau đó khóa user mục tiêu; thu hồi token sau khóa user.
- Có thể khóa tài khoản pending_verification; vẫn giữ emailVerifiedAt null.
  Không cho chuyển sang active khi chưa xác thực email: 409 INVALID_STATE,
  kể cả sau khi đã khóa. Mở khóa tài khoản đã xác thực xóa khóa tạm/bộ đếm sai;
  không khôi phục các phiên đã thu hồi. Khóa user và revokeAllForUser commit
  trong cùng transaction. Tài khoản không tồn tại trả 404 NOT_FOUND.
- PATCH nhận thêm `status: pending_verification` chỉ để mở khóa tài khoản
  `locked` chưa xác thực email. Giữ nguyên trạng thái khi sửa role/rạp vẫn hợp
  lệ. Tài khoản đã xác thực không được chuyển về pending; vi phạm trả 409
  INVALID_STATE. Mở khóa về pending xóa khóa tạm/bộ đếm nhưng vẫn yêu cầu xác
  thực email trước khi đăng nhập. Không nhận emailVerifiedAt từ client.
- DELETE validate UUID và query rỗng, không nhận body. Không tự xóa hoặc làm
  mất admin active cuối cùng: 409 INVALID_STATE. Trong transaction dùng cùng
  advisory lock/thứ tự khóa như PATCH và kiểm tra lại quyền actor. Thành công
  204 không body, email có thể dùng lại; user_tokens/refresh_tokens được xóa
  cascade, JWT cũ bị authenticate từ chối vì user không còn tồn tại.
- Nếu còn FK nghiệp vụ tham chiếu (booking, hold, suất đã tạo, vé đã soát),
  DELETE trả 409 INVALID_STATE, giữ nguyên user/token và hướng dẫn khóa tài
  khoản. Không tự xóa hoặc sửa dữ liệu nghiệp vụ. User đã bị xóa trả 404
  NOT_FOUND; lỗi DB khác vẫn là lỗi hệ thống. Tài khoản seed có thể được tạo
  lại ở lần chạy seed sau.

### Hồ sơ cá nhân — phụ thuộc task 5.7

`GET /users/me` và `PATCH /users/me` yêu cầu authenticate thật, cho mọi vai trò
tài khoản đã active/xác thực theo bảng endpoint; trang FE `/me` vẫn chỉ cho
customer theo quy ước route. Thành công trả 200:

```json
{ "data": { "id": "11111111-1111-4111-8111-111111111111", "email": "an@example.com", "fullName": "Nguyễn Văn An", "phone": null, "role": "customer", "cinemaId": null } }
```

DTO chỉ có sáu trường này; phone là chuỗi +84 hoặc null nếu chưa cung cấp.
PATCH nhận ít nhất một trong fullName, phone và từ chối trường khác bằng 422.
fullName theo quy tắc đăng ký. Bỏ phone giữ nguyên; gửi chuỗi rỗng/khoảng trắng
xóa số (lưu NULL); null bị từ chối. Thành công trả hồ sơ mới. Không đổi email,
role, cinemaId, status qua endpoint này. Không nhận userId từ body/query.
Response luôn no-store; thiếu/sai/hết hạn JWT, khóa tài khoản và lỗi DB tuân theo
middleware task 1.5. Nếu user biến mất sau authenticate, trả 401 INVALID_TOKEN.

### Mật khẩu, khóa đăng nhập và đăng xuất (task 1.4)

- Mật khẩu mới dùng quy tắc đăng ký (ít nhất 8 ký tự, có chữ và số, tối đa
  72 byte UTF-8). `currentPassword` dùng quy tắc mật khẩu đăng nhập: chuỗi không
  rỗng, tối đa 72 byte; không trim hay áp lại quy tắc tạo mật khẩu.
- `forgot-password`: email hợp lệ luôn nhận 204 trong các nhánh nghiệp vụ.
  Email không tồn tại hoặc tài khoản khóa quản trị (`status = locked`) không tạo
  token và không gửi email. Tài khoản khác, kể cả đang khóa tạm hoặc chưa xác
  thực, nhận token `password_reset` hạn 1 giờ, lưu băm. Link cũ chưa dùng còn
  hiệu lực tới khi reset/đổi mật khẩu thành công. Gửi email sau commit; gửi lỗi
  vẫn 204, log không chứa token/URL/nội dung lỗi SMTP. JSON/validation/lỗi DB
  vẫn theo chuẩn REST. Link dùng `/reset-password?token=...` từ `WEB_BASE_URL`.
- `reset-password`: token không tồn tại, sai purpose hoặc đã dùng trả 401
  `INVALID_TOKEN`; kiểm tra các điều kiện đó trước hết hạn. Token chưa dùng có
  `expires_at <= now` trả 401 `TOKEN_EXPIRED`. User khóa quản trị trả 403
  `ACCOUNT_LOCKED`. Thành công cập nhật mật khẩu, đặt `used_at` cho tất cả token
  `password_reset` chưa dùng và thu hồi mọi refresh token trong cùng transaction.
  Xóa bộ đếm sai và khóa tạm, giữ nguyên `status` và `email_verified_at`.
- `change-password`: yêu cầu Bearer token qua middleware `authenticate` thật,
  không dùng Origin. Thiếu dependency middleware bị lỗi cấu hình 500, không được
  bỏ qua bảo vệ; middleware không gán user hợp lệ bị 401 `UNAUTHENTICATED`.
  Khóa quản trị trả 403 `ACCOUNT_LOCKED`; chưa active/xác thực trả 403
  `EMAIL_NOT_VERIFIED`; sai mật khẩu hiện tại trả 401 `INVALID_CREDENTIALS`.
  Cho phép người có access token hợp lệ khôi phục từ khóa tạm. Thành công cũng
  xóa bộ đếm/khóa tạm, vô hiệu hóa reset token và thu hồi mọi refresh token.
- `logout`: không cần JSON body. Origin thiếu/null/ngoài danh sách trả 403
  `ORIGIN_NOT_ALLOWED` và không thay đổi cookie/phiên. Origin hợp lệ: thu hồi
  họ của refresh token hiện tại, kể cả token đã hết hạn/thu hồi. Thiếu cookie,
  cookie sai kiểu hoặc token không tồn tại đều 204; luôn xóa cookie khi thành công.
  Không thu hồi họ khác của cùng user. Lỗi DB trả 500 và giữ cookie để thử lại.
- Reset/đổi mật khẩu/logout thành công trả 204 không body, xóa refresh cookie
  với Path/cờ như task 1.3. Mọi response của các route này có `Cache-Control: no-store`.
- Sai 5 lần liên tiếp: transaction khóa dòng user, đặt khóa tạm 15 phút, thu hồi
  mọi refresh token; commit trước khi hook `recordFailure` ném `ACCOUNT_LOCKED`.
  HTTP login vẫn trả 401 `INVALID_CREDENTIALS` khi sai mật khẩu, kể cả lần 5.
  Đang khóa thì không tăng bộ đếm/gia hạn khóa. Hết hạn khóa: lần sai kế tiếp là
  lần 1 và xóa `locked_until`. Mật khẩu đúng khi còn khóa trả 403 `ACCOUNT_LOCKED`.
  `recordSuccess` khóa và kiểm tra lại user trước khi xóa bộ đếm, không mở khóa
  quản trị hoặc khóa tạm chưa hết hạn; trả user mới nhất cho bước cấp token.
- Thứ tự khóa: user trước, sau đó token. Reset đọc sơ bộ token không khóa để lấy
  userId, khóa user rồi khóa và kiểm tra lại token; hai reset token khác nhau
  của cùng user không được gây deadlock. Phát hành phiên đăng nhập phải kiểm tra
  lại bản băm mật khẩu đã xác nhận dưới khóa user để không tạo phiên từ mật khẩu
  cũ khi reset/đổi mật khẩu xảy ra đồng thời.
- Thu hồi refresh token không tự hủy access JWT đã cấp; JWT vẫn có giới hạn
  15 phút theo hợp đồng. Kiểm tra tài khoản tại route bảo vệ thuộc task 1.5.

### Làm mới phiên (task 1.3)

`POST /auth/refresh` không yêu cầu JSON body. Cookie được đọc tại router auth,
nên router có thể chạy độc lập với middleware cookie toàn cục.

- Kiểm tra `Origin` trước khi xử lý phiên: phải khớp một origin trong
  `ALLOWED_ORIGINS`. Thiếu header, `Origin: null` hoặc origin không được phép
  đều trả 403 `ORIGIN_NOT_ALLOWED`, không thay đổi phiên hay cookie.
- Thiếu cookie `refresh_token`: 401 `UNAUTHENTICATED`. Token không hợp lệ hoặc
  không tìm thấy: 401 `INVALID_TOKEN`.
- Token đã thu hồi được kiểm tra trước hạn dùng: thu hồi cả `family_id`, commit
  transaction rồi trả 401 `REFRESH_REUSED`, kể cả khi token cũ đã hết hạn.
- Token chưa thu hồi nhưng `expires_at <= now`: 401 `TOKEN_EXPIRED`.
- Đọc tài khoản hiện tại từ `users`. Khóa quản trị hoặc khóa tạm chưa hết hạn:
  403 `ACCOUNT_LOCKED`; chưa active hoặc chưa xác thực email:
  403 `EMAIL_NOT_VERIFIED`. Không phát hành token mới cho các trường hợp này.
- Thành công trả cùng cấu trúc với đăng nhập:
  `{ "data": { "accessToken": "...", "expiresIn": 900, "user": { "id": "...", "email": "...", "fullName": "...", "role": "customer", "cinemaId": null } } }`.
  Hồ sơ và claims lấy từ bản ghi người dùng mới nhất, chỉ trả các trường DTO này.
- Token mới giữ nguyên `family_id`, lưu IP và User-Agent của request refresh,
  có hạn 7 ngày từ khi cấp. Token cũ có `revoked_at` và `replaced_by` trỏ tới
  token mới; mọi cập nhật nằm trong một transaction. Hai request dùng cùng token
  chỉ có một lần xoay vòng; request còn lại phát hiện dùng lại và thu hồi cả họ.
- Response luôn có `Cache-Control: no-store`. Thành công đặt cookie mới; lỗi
  xác thực phiên hoặc trạng thái tài khoản xóa cookie với cùng Path và các cờ
  cookie. Lỗi hạ tầng không tự xóa cookie. Refresh token gốc không trả trong JSON.

### Phản hồi đăng ký

`POST /auth/register` thành công trả HTTP 201, kèm header `Location: /api/v1/users/<id>` trỏ tới URI tài nguyên người dùng vừa tạo (theo quy ước response 201 trong `01-conventions.md`). Body:

```json
{
  "data": {
    "id": "11111111-1111-4111-8111-111111111111",
    "email": "an@example.com",
    "fullName": "Nguyễn Văn An",
    "role": "customer",
    "cinemaId": null,
    "status": "pending_verification"
  }
}
```

`data` chỉ gồm `id`, `email`, `fullName`, `role`, `cinemaId`, `status`. Tài khoản đăng ký công khai luôn có `role = customer`, `cinemaId = null`, `status = pending_verification`. Không trả mật khẩu, bản băm mật khẩu, token hay bản băm token. Người dùng xác thực email trước khi đăng nhập.

### Xác thực email

`POST /auth/verify-email` nhận body `{ "token": "..." }`. Token được giữ nguyên nội dung khi băm và đối chiếu với `user_tokens.token_hash`.

| Trường hợp | Kết quả |
| :-- | :-- |
| Token đúng mục đích `email_verification`, chưa dùng và còn hạn | 204, không có body |
| Token không tồn tại, sai mục đích hoặc đã dùng (`used_at` khác NULL) | 401 `INVALID_TOKEN` |
| Token đúng mục đích, chưa dùng nhưng `expires_at` nhỏ hơn hoặc bằng thời điểm kiểm tra | 401 `TOKEN_EXPIRED` |
| Thiếu trường `token`, chuỗi rỗng hoặc giá trị không phải chuỗi | 422 `VALIDATION_ERROR`, lỗi ở trường `token` |

Kiểm tra sự tồn tại, mục đích và trạng thái đã dùng trước khi kiểm tra hết hạn. Vì vậy token đã dùng dù đã hết hạn vẫn trả `INVALID_TOKEN`.

Khi thành công, cập nhật `user_tokens.used_at` và `users.email_verified_at` trong cùng một transaction. Chỉ chuyển `users.status` từ `pending_verification` sang `active`; tài khoản đang `locked` giữ nguyên trạng thái khóa. Việc đọc, kiểm tra và cập nhật token phải bảo đảm hai request dùng cùng token không thể cùng thành công (khóa dòng token hoặc cơ chế cập nhật có điều kiện tương đương).

### Gửi lại email xác thực

`POST /auth/resend-verification` nhận body `{ "email": "an@example.com" }`, kiểm tra và chuẩn hóa email bằng schema dùng chung của auth.

- Chỉ tạo token và gửi email khi tài khoản có `status = pending_verification` và `email_verified_at` là NULL.
- Email không tồn tại, tài khoản đã xác thực hoặc đang `locked`: trả 204 không có body, không tạo token và không gửi email. Không trả thông tin phân biệt các trường hợp này.
- Mỗi lần gửi lại tạo một token mới có mục đích `email_verification`, hạn 24 giờ tính từ lúc tạo; chỉ lưu bản băm trong `user_tokens`. Kiểm tra điều kiện tài khoản và lưu token mới trong cùng transaction.
- Token cũ giữ nguyên hiệu lực nếu chưa dùng và chưa hết hạn; gửi lại không tự vô hiệu hóa token cũ. Mỗi token chỉ được dùng một lần theo quy tắc Xác thực email ở trên.
- Gửi email sau khi transaction lưu token thành công. Nếu gửi email thất bại, ghi log an toàn và vẫn trả 204, không ghi token, liên kết xác thực hay nội dung lỗi có thể chứa bí mật vào log.
- Response không trả token, liên kết xác thực hay hồ sơ tài khoản. Quy tắc 204 áp dụng cho các nhánh nghiệp vụ với email hợp lệ; lỗi JSON, validation và hạ tầng vẫn theo chuẩn REST chung.

### Mật khẩu khi đăng ký và đăng nhập

- Đăng ký: `password` có ít nhất 8 ký tự, chứa chữ và số, tối đa 72 byte khi mã hóa UTF-8. Server băm bằng bcrypt cost 12.
- Đăng nhập: `password` là chuỗi không rỗng, tối đa 72 byte UTF-8. Schema không áp lại điều kiện tối thiểu 8 ký tự hay yêu cầu chữ và số của bước tạo mật khẩu.
- Cả FE và BE dùng cùng giới hạn byte trong `packages/shared`. Giữ nguyên nội dung mật khẩu, không cắt ngắn, trim hoặc đổi hoa/thường. Vượt giới hạn trả 422 `VALIDATION_ERROR`, với `details[].field` là `password`.

### Thứ tự kiểm tra đăng nhập

- Sau validation, đối chiếu mật khẩu trước khi trả thông tin khóa tài khoản hoặc
  xác thực email. Email không tồn tại vẫn thực hiện đối chiếu với bản băm giả.
- Email không tồn tại hoặc mật khẩu sai trả cùng 401 `INVALID_CREDENTIALS` và
  thông báo `Email hoặc mật khẩu không đúng`, không phát hành token/cookie. Điều
  này áp dụng cả khi tài khoản đã khóa hoặc lần sai vừa kích hoạt khóa; trạng
  thái khóa vẫn được ghi nhận theo quy tắc task 1.4. Lỗi lưu trữ vẫn theo chuẩn
  lỗi máy chủ, không bị chuyển thành lỗi mật khẩu sai.
- Mật khẩu đúng nhưng đang khóa quản trị hoặc còn hạn khóa tạm trả 403
  `ACCOUNT_LOCKED`. Sau đó mới kiểm tra điều kiện email và trả 403
  `EMAIL_NOT_VERIFIED` nếu cần; chỉ phát hành token khi tất cả điều kiện hợp lệ.

### Số điện thoại khi đăng ký

- `phone` là chuỗi tùy chọn. Bỏ trường này hoặc gửi chuỗi rỗng (kể cả chỉ có khoảng trắng) đều được coi là chưa cung cấp số điện thoại; service lưu `NULL` vào `users.phone`. Giá trị `null` và các kiểu dữ liệu khác chuỗi không được chấp nhận trong body.
- Khi có giá trị, bỏ khoảng trắng ở hai đầu rồi kiểm tra định dạng cơ bản bằng `^(?:0|\+84)[1-9][0-9]{8,9}$`: dạng nội địa có 10 hoặc 11 chữ số, bắt đầu bằng `0`; dạng quốc tế thay `0` đầu bằng `+84`. Không nhận khoảng trắng hoặc dấu gạch nối ở giữa số.
- Schema chuẩn hóa số hợp lệ sang dạng `+84` để FE và BE dùng cùng một biểu diễn. Ví dụ `0901234567` thành `+84901234567`; số đã ở dạng `+84` được giữ nguyên. Đây là kiểm tra định dạng, không xác minh số đang được cấp hoặc thuộc sở hữu người đăng ký.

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
| `POST /showtimes` | M (rạp mình), A | Body `movieId`, `roomId`, `startsAt`, `format`, `languageMode`. Tạo ở trạng thái `draft`. 404 `NOT_FOUND` nếu phòng không tồn tại hoặc ngoài phạm vi rạp; 409 `INVALID_STATE` nếu phòng đích `inactive`; 409 `SHOWTIME_OVERLAP` nếu trùng giờ. |
| `PATCH /showtimes/:id` | M (rạp mình), A | Chỉ khi `draft`. 404 `NOT_FOUND` nếu suất hoặc phòng đích không tồn tại/ngoài phạm vi rạp; 409 `INVALID_STATE` nếu suất không còn `draft` hoặc phòng đích `inactive` (kể cả giữ nguyên phòng); cho phép chuyển suất `draft` sang phòng `active`. 409 `SHOWTIME_OVERLAP` nếu trùng giờ. |
| `PATCH /showtimes/:id/status` | M (rạp mình), A | Body `status` là `on_sale` hoặc `cancelled`. 404 `NOT_FOUND` nếu ngoài phạm vi rạp; mở bán (`on_sale`) trả 409 `INVALID_STATE` nếu sai thứ tự, phòng `inactive`, thiếu giá hoặc đã qua giờ chiếu. Vẫn cho phép hủy (`cancelled`) khi phòng `inactive`. |
| `DELETE /showtimes/:id` | M (rạp mình), A | Chỉ khi `draft` (vẫn cho phép xóa khi phòng `inactive`). |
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

### DTO lịch sử cá nhân dùng cho task 5.7

`GET /me/bookings` trả `{ data: [...], meta: { page, pageSize, total, totalPages } }`.
Mỗi phần tử có tối thiểu `id`, `code`, `status`, `totalAmount` (số nguyên VND),
`createdAt` (ISO UTC). FE dùng pageSize 20, sort `createdAt:desc`; backend lọc theo
userId đã xác thực, không nhận userId của người khác từ client. API do mảng 3
triển khai; FE không tự suy ra lịch sử từ sessionStorage hay dữ liệu guest.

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
