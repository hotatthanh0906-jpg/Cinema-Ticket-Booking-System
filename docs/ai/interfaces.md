# Giao diện giữa các mảng

Các mảng làm song song, nên chốt trước tên, chữ ký và chủ sở hữu của những hàm, module dùng chéo. Bảng này là điều kiện để tích hợp không đổ vỡ. Muốn đổi một dòng, báo mảng chủ sở hữu và sửa file này trong cùng PR.

Trong lúc mảng chủ sở hữu chưa xong, mảng khác dùng bản giả (stub) trả dữ liệu cố định đúng chữ ký, rồi thay bằng bản thật khi có.

## Back-end (services/api)

| Chủ sở hữu | Module, hàm | Chữ ký, hành vi |
| --- | --- | --- |
| Mảng 1 | `middlewares/authenticate` | Đọc `Authorization: Bearer`, verify JWT, gán `req.user = { id, role, cinemaId }`; lỗi 401 |
| Mảng 1 | `middlewares/authorize(...roles)` | Trả 403 nếu `req.user.role` không nằm trong danh sách |
| Mảng 1 | `middlewares/scopeToCinema` | Với staff và manager: gán `req.cinemaScope = cinemaId`; với admin: `null`. Repository dùng giá trị này để lọc |
| Mảng 1 | `middlewares/validate(schema)` | Kiểm chứng `body`, `query`, `params` bằng zod, lỗi trả 422 `VALIDATION_ERROR` |
| Mảng 1 | `utils/app-error`, `middlewares/error-handler` | `AppError(code, status, message, details)` và middleware lỗi duy nhất |
| Mảng 2 | `modules/catalog/pricing.service` | `getPriceMap({ cinemaId, format, startsAt })` trả `{ standard, vip, couple }` (số nguyên VND), ưu tiên quy tắc theo cụm rạp rồi mặc định |
| Mảng 2 | `modules/catalog/showtime.service` | `getShowtimeForSale(showtimeId)` trả suất kèm phòng, `cinemaId`, `startsAt`, `endsAt`, `format`, `status`; ném `NOT_FOUND` hoặc `INVALID_STATE` nếu không `on_sale` |
| Mảng 3 | `modules/booking/booking.service` | `confirmPayment({ bookingId, paymentId, amount })` chuyển `confirmed`, tạo vé, gọi Notification; `markPaymentFailed({ bookingId, paymentId })`; `markRefunded({ bookingId, paymentId })`. Phải idempotent |
| Mảng 4 | `integrations/service-token` | `signServiceToken({ aud, scope })` trả JWT Ed25519 hạn 60 giây |
| Mảng 4 | `integrations/payment-client` | `createPayment({ bookingId, amount, requestId })`, `simulatePayment(paymentId, { outcome, failureReason, requestId })`, `refundPayment(paymentId, { amount, requestId })`; có timeout, gửi `X-API-Key`, token dịch vụ, `X-Request-Id` |
| Mảng 4 | `integrations/notification-client` | `sendEmailVerification`, `sendPasswordReset`, `sendBookingConfirmation`, `sendBookingCancellation`; có retry tối đa 3 lần; lỗi gửi email không làm hỏng giao dịch chính |
| Mảng 4 | `modules/webhooks/payment.controller` | Xác thực HMAC, timestamp, event id rồi gọi `booking.service` của mảng 3 |

Seed chạy theo tên file tăng dần, danh mục **trước** người dùng (staff và manager gắn với cụm rạp): `seeds/01_catalog.js` (mảng 2), `seeds/02_users.js` (mảng 1), `seeds/03_bookings.js` (mảng 3). `showtimes.created_by` để NULL trong seed danh mục.

Thứ tự migration (theo khóa ngoại): `001_cinemas` (mảng 2, làm ngay ngày đầu), `002_users` (mảng 1), `003_catalog` (mảng 2), `004_booking` (mảng 3), `005_webhooks` (mảng 4). Payment có `services/payment/migrations/001_payments` (mảng 4).

PostgreSQL và Knex do mảng 4 cài đặt (task 0.2): script khởi tạo database trong Docker Compose, `knexfile.js`, `src/db.js`, script `migrate`, `migrate:rollback`, `seed`, CSDL test. Mảng khác chỉ viết migration và seed cho bảng của mình, không tự sửa các file nền này; cần đổi thì gửi PR nhỏ cho mảng 4 duyệt.

### Điểm nối bảo mật HTTP — task 1.6

- `loadSecurityConfig(environment?)` ở `config/security-config.js` trả
  `{ allowedOrigins }`, dùng cùng schema parse origin với `loadRefreshConfig`.
  Production bắt buộc `ALLOWED_ORIGINS`; development/test mặc định hai origin
  cục bộ 5173 và 8080. Cấu hình sai làm khởi tạo ứng dụng thất bại.
- `createSecurityHeaders()` và `createDocsCsp()` ở `middlewares/security.js`
  dùng cho header toàn app và CSP riêng Swagger UI. SSR đặt CSP riêng như trước.
- `createApiSecurity({ allowedOrigins })` trả Express Router đã gắn CORS,
  limiter toàn cục 300 request/phút/IP và JSON parser 100kb. Gắn các router
  nghiệp vụ lên router trả về, rồi mount đúng một lần tại `/api/v1`, sau webhook.
  `mountRoutes` tái sử dụng factory này cho mọi router API;
  không gắn lại một limiter/parser thứ hai.
- `createApp({ allowedOrigins?, auth?, ... })` nhận `auth` là object dependency
  đầy đủ của `createAuthRouter` (service, cookie và authenticate). App ghi đè
  `auth.allowedOrigins` bằng `allowedOrigins` chung để CORS và Origin thống nhất.
  Khung route vẫn nhận các dependency auth dạng tham số riêng như trước;
  cả hai cách dùng chung CORS, limiter và JSON parser ở apiRouter.
  Các module nghiệp vụ khác và composition service thật vẫn thuộc khung mount
  route của nhóm; không có service giả mặc định để thay thế khâu tích hợp.
- `createRateLimit({ windowMs, limit })`, `createGlobalRateLimit()` và
  `createLoginRateLimit()` ở `middlewares/rate-limit.js` tạo instance/store mới
  mỗi lần gọi. Auth router tự gắn login limiter 10 request/15 phút/IP, trước
  validate/service, kể cả khi được mount độc lập. Không gắn thêm limiter đăng
  nhập lần hai tại khung route. Hạn mức khác dùng factory theo task sở hữu.

### Điểm nối đăng nhập giữa task 1.2, 1.3 và 1.4

Task 1.2 nhận các phụ thuộc sau qua `createAuthService`. Task 1.3 đã cung cấp
`createRefreshTokenService` và `createRefreshCookie`; task 1.4 cung cấp hook
`createLoginAttemptsService`. `server.js` ghép chúng qua helper bất đồng bộ
`createAuthDependencies({ db, logger, jwtConfig, refreshConfig?, webBaseUrl?,
notificationClient?, now? })` ở `src/create-auth-dependencies.js`, rồi truyền
object `auth` vào `createServerApp`. Helper dùng client/repository thật làm mặc
định và tạo dummy bcrypt hash một lần trước `listen`. Các option bổ sung phục vụ
kiểm thử hoặc truyền cấu hình đã được kiểm tra; không cần đổi các service hiện có.
Bản giả chỉ dùng trong test, không dùng làm giá trị mặc định trong mã chạy thật.

| Phụ thuộc | Chủ sở hữu implementation | Chữ ký, hành vi |
| --- | --- | --- |
| `jwtConfig` | Task 1.2 | Kết quả của `loadJwtConfig`, dùng để ký access token và trả `expiresIn`. |
| `dummyPasswordHash` | Khởi tạo ứng dụng, dùng helper của task 1.2 | Bản băm bcrypt cost 12 của một giá trị giả, tạo một lần lúc khởi động. Dùng để vẫn đối chiếu bcrypt khi email không tồn tại; không phải mật khẩu tài khoản và không cần lưu CSDL. |
| `loginAttempts.recordFailure(userId, { requestId })` | Task 1.4 | Ghi nhận lần sai mật khẩu theo quy tắc 5 lần liên tiếp, khóa 15 phút; ném `AppError('ACCOUNT_LOCKED', 403, ...)` khi tài khoản bị khóa. Lỗi lưu trữ phải được chuyển tiếp. |
| `loginAttempts.recordSuccess(userId, { requestId })` | Task 1.4 | Xóa bộ đếm sai liên tiếp sau khi đối chiếu đúng mật khẩu; giữ nguyên khóa quản trị. Lỗi lưu trữ phải được chuyển tiếp. |
| `createRefreshSession({ userId, createdIp, userAgent, requestId })` | Task 1.3 | Lưu phiên refresh theo spec, trả `{ token, expiresAt }` (`expiresAt` là `Date`). Token gốc chỉ dùng nội bộ để đặt cookie; controller phải chọn rõ các trường response và không đưa phiên refresh vào JSON. |
| `setRefreshCookie(res, { token, expiresAt })` | Task 1.3 | Truyền qua `createAuthRouter` tới controller, đặt cookie `refresh_token` với `HttpOnly`, `SameSite=Strict`, `Path=/api/v1/auth`, `Secure` theo cấu hình môi trường và hạn `expiresAt`. Có thể trả `void` hoặc Promise; lỗi phải được chuyển tiếp. Controller đăng nhập yêu cầu hàm này trước khi gọi service. |

Service của task 1.2 đối chiếu mật khẩu trước khi trả thông tin trạng thái khóa
hoặc xác thực email. Email không tồn tại vẫn dùng bản băm giả để đối chiếu; email
không tồn tại và mật khẩu sai đều trả 401 `INVALID_CREDENTIALS`. Nếu
`recordFailure` vừa kích hoạt khóa và ném `ACCOUNT_LOCKED`, service giữ response
mật khẩu sai là 401; việc ghi nhận khóa vẫn thuộc task 1.4. Các lỗi lưu trữ và mã
lỗi khác được chuyển tiếp. Tài khoản đã khóa không bị tăng thêm bộ đếm khi nhập
sai; mật khẩu đúng mới được trả 403 `ACCOUNT_LOCKED`. Sau khi qua kiểm tra khóa,
mật khẩu đúng mới kiểm tra email và phát hành token. Khóa tạm hết hạn và khóa
quản trị phải được phân biệt nhất quán khi tích hợp task 1.4; kiểm thử với bản
giả không thay thế kiểm thử cơ chế khóa thật và cookie refresh thật.

### Điểm nối refresh — task 1.3

- `config/refresh-config.js`: `loadRefreshConfig(environment)` trả
  `{ refreshTokenTtlDays, cookieSecure, allowedOrigins }`; kiểm tra ba biến
  `REFRESH_TOKEN_TTL_DAYS`, `COOKIE_SECURE`, `ALLOWED_ORIGINS`. Khi ghép entrypoint,
  gọi loader lúc khởi động cùng `loadJwtConfig`, không đọc lại config mỗi request.
- `modules/auth/refresh-token.service.js`:
  `createRefreshTokenService({ repository, jwtConfig, refreshTokenTtlDays, now? })`
  trả `{ createRefreshSession, refresh }`. `createRefreshSession` giữ nguyên chữ ký
  ở bảng trên; `refresh(token, { createdIp, userAgent, requestId }?)` trả nội bộ
  `{ accessToken, expiresIn, user, refreshSession }`. Controller chỉ trả DTO công khai.
- `utils/refresh-cookie.js`: `createRefreshCookie({ cookieSecure })` trả
  `{ setRefreshCookie, clearRefreshCookie }`. Dùng cùng cấu hình và Path khi xóa.
- `createAuthRouter` nhận thêm `refreshService`, `clearRefreshCookie`,
  `allowedOrigins`; router tự cài `cookieParser()`. Tham số task 1.2 giữ nguyên.
- `middlewares/verify-origin.js`: `createVerifyOrigin(allowedOrigins)` trả
  middleware Express dùng lại cho logout ở task 1.4. Thiếu, null hoặc ngoài
  danh sách đều trả 403 `ORIGIN_NOT_ALLOWED`.
- `refresh-token.repository.js` xuất `createRefreshTokenRepository(db)`. Mọi
  thao tác phải nằm trong `repository.transaction(callback)` để commit/rollback
  đồng nhất. `revokeFamily(familyId, revokedAt)` và
  `revokeAllForUser(userId, revokedAt)` giữ nguyên thời điểm thu hồi cũ.
  Khi phối hợp với cập nhật mật khẩu/khóa tài khoản, tạo repository từ cùng Knex
  transaction. Thứ tự khóa bắt buộc: dòng `users` trước, dòng token sau; cả xoay
  vòng, tạo phiên và thu hồi dùng cùng khóa người dùng để không bỏ sót token con.
- Schema `refreshResponseSchema` ở `@cinema/shared/auth` có cấu trúc giống login.
  Các quyết định về Origin, response và mã lỗi đã ghi trong API contract.

### Điểm nối mật khẩu và đăng nhập — task 1.4

- `createPasswordRepository(db)` dùng cùng kết nối/schema của Core. Các thao tác
  đặt mật khẩu, dùng token và thu hồi phiên nhận cùng Knex transaction; không
  cập nhật chúng qua các transaction riêng.
- `createLoginAttemptsService({ repository, now? })` trả `recordFailure` và
  `recordSuccess` với chữ ký context `requestId` giữ nguyên. `recordFailure`
  commit khóa/thu hồi trước khi ném `ACCOUNT_LOCKED`. `recordSuccess` khóa và đọc
  lại user, từ chối khóa còn hiệu lực, trả bản ghi user hiện tại sau khi xóa bộ
  đếm. Bản ghi gồm hash nội bộ, không dùng làm response hay ghi log.
- `createRefreshSession(input, { expectedPasswordHash }?)`: tham số `input` và
  kết quả của task 1.3 giữ nguyên. Task 1.4 truyền guard nội bộ ở tham số thứ hai
  khi hook thật đã trả user; hàm tạo phiên so lại hash dưới khóa user. Nhờ đó
  login dùng mật khẩu cũ không tạo được phiên sau reset/đổi mật khẩu đồng thời.
  Các mock cũ trả `undefined` vẫn được hỗ trợ cho test task 1.2; runtime dùng
  hook task 1.4 thật để bảo đảm guard này có hiệu lực.
- `createPasswordService({ repository, sendPasswordReset, webBaseUrl, logger, now? })`
  trả `forgotPassword(input, { requestId }?)`, `resetPassword(input)`,
  `changePassword(userId, input)`, `logout(refreshToken)`. `sendPasswordReset`
  theo interface Notification hiện có, không có mặc định giả trong runtime.
- `createAuthRouter` nhận thêm `passwordService` và `authenticate`.
  `/change-password` mới sử dụng `authenticate`; thiếu dependency gây 500 khi
  gọi route, không làm hỏng khởi tạo các route 1.2/1.3. Sau middleware, router
  kiểm tra `req.user` hợp lệ trước khi validate body và chạy controller.
- Cả login/reset/change/logout dùng khóa user trước token. Reset loại token
  sai purpose ngay ở lần đọc sơ bộ, tránh chờ khóa token xác thực email; token
  hợp lệ vẫn được đọc/kiểm tra lại dưới khóa sau khi khóa user.
- `PASSWORD_RESET_TTL_SECONDS`, `MAX_FAILED_LOGIN_ATTEMPTS`, `ACCOUNT_LOCK_SECONDS`
  và schema forgot/reset/change ở `@cinema/shared/auth`. Hành vi khóa tạm,
  khóa quản trị, thu hồi phiên và mã lỗi xem API contract mục task 1.4.

### Trạng thái bàn giao middleware — task 1.5

- `middlewares/authenticate.js` xuất hai factory:
  `createAuthenticate({ jwtConfig, repository, allowTemporaryLock = false, now? })`
  và `createOptionalAuthenticate(options)`. Cả hai trả middleware Express
  `(req, res, next)`; `repository.findUserForAuth(userId)` do
  `createAuthorizationRepository(db)` cung cấp, chỉ đọc sáu trường xác thực.
- Middleware verify JWT, đọc user hiện tại, gán đúng `{ id, role, cinemaId }`;
  không có user/claims cũ trả 401, khóa/chưa xác thực trả 403, lỗi DB giữ 500.
  `optionalAuthenticate` chỉ guest khi Authorization hoàn toàn vắng; luôn xóa
  user/scope cũ và không fallback từ header có nhưng rỗng/sai/hết hạn.
- `allowTemporaryLock: true` chỉ dùng cho `change-password` của 1.4, không bỏ qua
  khóa quản trị hay email chưa xác thực. Tham số này là cấu hình server, không
  đọc từ body/query. Test 1.4 đã thay adapter bằng middleware này; test riêng
  middleware gán req.user sai vẫn được giữ để kiểm tra guard của router.
- `authorize(...roles)` xuất trực tiếp từ `middlewares/authorize.js`. Danh sách
  rỗng/role lạ throw khi tạo route; thiếu user trả 401, sai vai trò trả 403.
  Cùng file có `allowGuestOrCustomer(req, res, next)`: dùng sau optional auth
  trên route G,C; staff/manager/admin không được dùng guest header để đi qua.
- `scopeToCinema(req, res, next)` xuất từ `middlewares/scope-to-cinema.js`:
  staff/manager bắt buộc cinemaId UUID, admin scope null tường minh, customer
  bị 403. Scope chỉ từ danh tính đã xác thực, không từ request.
- `utils/resource-access.js` xuất `assertCinemaScope(scope, targetCinemaId)`
  (target ngoài scope trả 404) và `applyCinemaScope(query, scope, column)`.
  Cột là hằng do repository sở hữu, không lấy từ client; scope undefined/sai
  là lỗi cấu hình, không đồng nghĩa admin. Dùng cho SELECT/UPDATE/DELETE và kiểm
  tra cinemaId tường minh trước khi chạy cả truy vấn danh sách lẫn chi tiết.
- `assertResourceOwner(req, resource)` dành cho hold/payment và chủ đơn:
  resource có `userId`, `guestTokenHash` như DB. Chỉ customer đúng userId hoặc
  guest có token khớp hash được đi qua; không có ngoại lệ admin. Mọi lỗi quyền
  sở hữu cùng trả 404; helper không phải DTO, không serialize hash ra response.
- `assertBookingReadAccess(req, booking)` chỉ dành cho đọc chi tiết booking:
  thêm admin và manager đúng scope; staff trả 403. Nhánh manager/admin phải chạy
  scopeToCinema trước (gắn có điều kiện trên route hỗn hợp guest/customer/quản trị).
  `booking.cinemaId` do repository join showtime/room, không lấy từ client.
- Mảng 3 tiếp tục sở hữu cấu trúc `actor` trong service booking. Middleware
  không gán actor mới hay thay cấu trúc này. Chủ các mảng 2/3/4 cần gắn bộ
  middleware/helper trên vào router/repository của mình; test bàn giao không
  thay thế kiểm chứng endpoint thực tế sau tích hợp.

## Dùng chung (packages/shared)

| Chủ sở hữu | Nội dung |
| --- | --- |
| Mảng 1 | Mã lỗi (`ERROR_CODES`), enum vai trò, schema zod của auth, `pagination` schema dùng chung |
| Mảng 2 | Enum định dạng, trạng thái suất chiếu, loại ghế, loại ngày |
| Mảng 3 | `seatRules.validateSelection(seatsInRoom, selectedSeatIds)` (quy tắc ghế lẻ, tối đa 8 ghế) và `calculateTotals`, hằng `HOLD_TTL_SECONDS`, `MAX_SEATS_PER_BOOKING` |
| Mảng 4 | Schema zod của check-in, báo cáo, payload webhook |

Chi tiết `validateSelection(seatsInRoom, selectedSeatIds)`:

- Trả về `{ valid, code, message, details }` (`valid: true` thì `code: null`, `message: null`, `details: []`).
- Mỗi phần tử trong `details` có dạng `{ field, seatId?, message }` (`SeatMap` dùng `details[].seatId` để tô cảnh báo ghế lẻ).
- Mã lỗi: `VALIDATION_ERROR` (đầu vào sai kiểu, trùng mã ghế, ghế không tồn tại), `INVALID_SEAT_SELECTION` (chọn 0 ghế, quá 8 ghế, hoặc tạo ghế lẻ), `SEAT_UNAVAILABLE` (chọn ghế `sold` hoặc `held`).
- Quy ước: ghế `heldByMe` không được chọn lại sẽ coi là trống khi tính ghế lẻ (vì lần giữ mới thay thế lần giữ cũ); ghế đôi (`colSpan = 2`) không bị coi là ghế lẻ.

Chi tiết `calculateTotals({ seats, combos = [], priceMap })`:

- Đầu vào: `seats` (mảng ghế gồm `{ id, row, number, type, price? }`), `combos` (mảng `{ comboId | id, name, unitPrice | price, quantity }`), `priceMap` (tùy chọn `{ standard, vip, couple }` từ `getPriceMap`). Nếu có `priceMap` thì chỉ dùng `priceMap`, bỏ qua `seat.price` (thiếu loại ghế hoặc giá không hợp lệ sẽ ném `TypeError`).
- Quy tắc FE/BE: phía BE phải dựng `seats` từ DB và `combos` từ bảng `combos`, truyền `priceMap` từ `getPriceMap`, không dùng giá do client gửi (từ request chỉ lấy id và số lượng). Phía FE gọi không có `priceMap` và dùng `price` từ API chỉ để hiển thị ước tính; server luôn tính lại.
- Trả về `{ seats: [{ seatId, label, type, price }], combos: [{ comboId, name, quantity, unitPrice, totalPrice }], seatAmount, comboAmount, totalAmount }` (số nguyên VND, giữ nguyên thứ tự đầu vào).
- Giả định: mỗi ghế (kể cả ghế đôi `colSpan = 2`) tính 1 dòng giá; dữ liệu đầu vào đã qua zod, nếu sai kiểu hoặc không phải số nguyên ném `TypeError`, nếu `seats` rỗng / giá âm / `quantity < 1` ném `RangeError`.

### Hồ sơ cá nhân — backend phụ thuộc task 5.7

`createUsersRepository(db)` → `createUsersService({ repository })` →
`createUsersRouter({ service, authenticate })`, mount ở `/api/v1/users` sau JSON
parser 100kb và middleware bảo mật chung. Dùng `createAuthenticate` mặc định,
không bỏ qua khóa tạm. Router fail-closed nếu thiếu authenticate và kiểm tra lại
req.user trước khi gọi service. `registerUsersPaths(registry)` đăng ký GET/PATCH
`/api/v1/users/me` vào bộ sinh OpenAPI chung. DTO/quy tắc phone nằm trong API
contract; không cần migration mới. Module không tự gắn endpoint của mảng khác.

## Front-end (apps/web)

| Chủ sở hữu | Thành phần | Ghi chú |
| --- | --- | --- |
| Mảng 1 | `lib/api.js` (`apiFetch`) | Gắn `Authorization`, tự refresh khi 401 một lần, chuyển lỗi server thành object có `code`, `details`; gửi `X-Guest-Token` nếu có |
| Mảng 1 | `lib/format.js` | `formatVnd`, `formatDate`, `formatTime`, `formatDateTime` (múi giờ VN) |
| Mảng 1 | `useAuth()`, `<RequireRole roles>` | Trạng thái đăng nhập và route guard |
| Mảng 2 | `components/data-table` | DataTable dùng chung: phân trang, lọc, sắp xếp, đồng bộ với URL |
| Mảng 3 | `features/booking/BookingProvider` | Context + `useReducer`: suất chiếu, ghế, hold, combo, thông tin liên hệ |
| Mảng 3 | `features/booking/SeatMap` | Hiển thị ghế theo trạng thái; dùng `seatRules` của `packages/shared` để cảnh báo ghế lẻ |
| Mảng 4 | `features/operations/QrTicket` | Hiển thị vé và mã QR từ `ticketCode` |

Mọi component dùng `lib/api.js` và `lib/format.js`, không tự gọi `fetch` hay tự định dạng tiền, ngày.

### Route guard quản trị — task 6.1

`features/auth/require-role.jsx` xuất mặc định `RequireRole({ roles, children? })`.
Chờ khôi phục phiên và hồ sơ từ `useAuth`; guest chuyển đến `/login` với
`state.from` chứa pathname, search và hash; lỗi hồ sơ có nút refetch; sai vai trò
hiển thị từ chối truy cập. Khi hợp lệ render children hoặc Outlet. RequireCustomer
dùng lại guard này. Không suy ra quyền từ URL hay dữ liệu lưu trong trình duyệt.

AdminLayout bọc toàn bộ shell bằng guard staff/manager/admin, kể cả route `*`.
`features/admin/admin-navigation.js` cung cấp ADMIN_NAV_ITEMS và ADMIN_ROUTE_ITEMS
cho cả menu lẫn guard từng trang theo bảng route trong 01-conventions.md. Trang
phòng có guard admin dù không có mục sidebar. Header tái sử dụng AccountNavigation
và luồng đăng xuất 5.7. Các mảng thêm trang quản trị giữ lại guard server của API.

### Quản lý người dùng — task 6.5a

`createUsersService` bổ sung `listUsers(filters)`, `createUser(actorId, input)` và
`updateUser(actorId, targetId, input)` và `deleteUser(actorId, targetId)`;
DTO/schema ở `@cinema/shared/users`. DTO quản trị có `emailVerifiedAt` nullable
để FE phân biệt tài khoản khóa đã/chưa xác thực. PATCH cho phép mở khóa user
chưa xác thực về pending; DELETE chỉ admin, trả 204 và chặn FK nghiệp vụ bằng
409 INVALID_STATE. Không sửa DTO hồ sơ cá nhân hoặc schema DB.
`mountRoutes` nhận `usersService` + `authenticate` (hoặc `auth.authenticate`), hoặc
`usersRouter` đã cấu hình. Server khởi tạo repository/service và authenticate thật
từ JWT config; thiếu cấu hình JWT làm khởi động thất bại, không có auth giả.
OpenAPI registry chung đăng ký cả users/me và ba endpoint quản trị.

Repository serialize thay đổi quản trị bằng advisory lock trong transaction, rồi
khóa admin active theo id và user mục tiêu. Kiểm tra lại quyền người thao tác sau
khi khóa; mọi thu hồi refresh dùng transaction hiện tại, users trước token.
Không đổi DB schema. Quy tắc role–rạp, tài khoản pending và DTO ở API contract.

FE `/admin/users` dùng guard 6.1, query key `['admin-users', 'list', authVersion,
filters]`, bộ lọc/phân trang trên URL và invalidate sau mutation. Bảng riêng trong
feature users, không thay DataTable task 6.2. Danh sách rạp đọc đủ các trang từ
API; chỉ dùng fixture rạp khi DEV và VITE_ADMIN_CINEMAS_MOCK=1, không fallback tự
động khi API lỗi. Fixture này không cấp danh tính hay bỏ qua route guard.

### Hủy hộ đặt chỗ có kiểm tra trạng thái — task 6.5b

- `POST /api/v1/bookings/:id/cancel` nhận body tùy chọn `{ expectedStatus?: 'pending_payment' | 'confirmed' }`
  (giữ tùy chọn để tương thích ngược với client cũ không gửi body).
- `bookingService.cancelBooking` kiểm tra `expectedStatus` **trong cùng transaction**,
  ngay sau khi khóa `bookings FOR UPDATE` và xác thực quyền sở hữu/`cinemaScope`,
  **trước** mọi thao tác sửa trạng thái, hủy vé, xóa hold hoặc gọi hoàn tiền.
- Nếu trạng thái hiện tại khác `expectedStatus`, trả `409 INVALID_STATE` với thông báo
  tiếng Việt yêu cầu tải lại chi tiết và xác nhận lại.
- UI quản trị `/admin/bookings` luôn gửi `expectedStatus` là trạng thái nhân viên
  đã xác nhận; khi nhận `409 INVALID_STATE`, UI tự tải lại chi tiết, đóng xác nhận cũ
  và yêu cầu xác nhận lại.
