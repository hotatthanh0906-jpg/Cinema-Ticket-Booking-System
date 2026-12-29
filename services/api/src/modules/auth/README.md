# Auth — task 1.2–1.6

Task 1.2 có schema dùng chung, middleware, controller, router, service và repository.
Repository đã có test PostgreSQL thật, bao gồm transaction và request đồng thời.
Task 1.3 cung cấp phiên refresh, cookie và endpoint refresh tại router auth.
Task 1.4 cung cấp mật khẩu, logout và hook khóa đăng nhập thật. Task 1.5 cung cấp
middleware xác thực, phân quyền, scope và helper quyền sở hữu; test mật khẩu đã
dùng middleware thật. Entrypoint và Notification client thật đã được ghép qua PR #82:
`server.js` gọi `createAuthDependencies` rồi truyền `auth` vào `createServerApp`.

Trạng thái đối chiếu ngày 29/12/2026: [project-status.md](../../../../../docs/ai/project-status.md).
Các bảng số test/coverage có ngày và SHA bên dưới là kết quả tại thời điểm ghi,
không phải lượt đo lại trên mọi thay đổi sau đó.

## Endpoint đã có luồng xử lý

Router được gắn tại `/api/v1/auth`. `createApp({ auth })` nhận các dependency
do entrypoint khởi tạo: repository PostgreSQL, bcrypt/JWT, phiên refresh,
cookie, bộ đếm đăng nhập và adapter Notification. Không dùng stub mặc định trong server thật.

| Endpoint | Thành công | Lỗi chính |
| --- | --- | --- |
| `POST /register` | 201, hồ sơ chờ xác thực và header `Location` | 409 `EMAIL_TAKEN`, 422 |
| `POST /verify-email` | 204, không có body | 401 `INVALID_TOKEN` hoặc `TOKEN_EXPIRED`, 422 |
| `POST /resend-verification` | 204 cho các nhánh nghiệp vụ với email hợp lệ | 422, lỗi hạ tầng 500 |
| `POST /login` | 200, access token và hồ sơ; phiên refresh chuyển cho hàm đặt cookie | 401 `INVALID_CREDENTIALS`, 403 `EMAIL_NOT_VERIFIED` hoặc `ACCOUNT_LOCKED`, 422 |
| `POST /refresh` | 200, `{ data: { accessToken, expiresIn, user } }`, cookie mới | 401 `UNAUTHENTICATED`, `INVALID_TOKEN`, `TOKEN_EXPIRED`, `REFRESH_REUSED`; 403 `ORIGIN_NOT_ALLOWED`, `ACCOUNT_LOCKED`, `EMAIL_NOT_VERIFIED` |
| `POST /forgot-password` | 204 cho các nhánh nghiệp vụ với email hợp lệ; gửi email sau commit | 422, lỗi DB 500 |
| `POST /reset-password` | 204, đổi mật khẩu và thu hồi mọi phiên refresh | 401 `INVALID_TOKEN`, `TOKEN_EXPIRED`; 403 `ACCOUNT_LOCKED`; 422 |
| `POST /change-password` | Bearer, 204, đổi mật khẩu và thu hồi mọi phiên refresh | 401 `UNAUTHENTICATED`, `INVALID_CREDENTIALS`, `INVALID_TOKEN`, `TOKEN_EXPIRED`; 403 `ACCOUNT_LOCKED`, `EMAIL_NOT_VERIFIED`; 422 |
| `POST /logout` | Origin hợp lệ, 204, thu hồi họ phiên hiện tại và xóa cookie | 403 `ORIGIN_NOT_ALLOWED`; lỗi DB 500 |

Chi tiết body, response và quy tắc token nằm trong [API contract](../../../../../docs/spec/03-api-contract.md). Schema đầu vào nằm trong `@cinema/shared/auth`; controller chỉ dùng `res.locals.validated.body` do `validate` tạo.

## Các factory và phụ thuộc

- `createAuthService(...)`: nhận repository, hàm gửi email, `webBaseUrl`, logger, cấu hình JWT, bản băm mật khẩu giả, các hàm ghi nhận đăng nhập và tạo phiên refresh. `now` có thể được truyền vào để test thời gian.
- `createAuthController({ authService, setRefreshCookie, clearRefreshCookie, refreshService, passwordService })`: gọi service, đặt trạng thái HTTP và chỉ trả các trường DTO được phép.
- `createAuthRouter({ authService, setRefreshCookie, clearRefreshCookie, refreshService, allowedOrigins, passwordService, authenticate })`: gắn chín endpoint, tự đọc cookie bằng `cookie-parser`; các tham số mới không làm thay đổi bốn endpoint task 1.2.

Các chữ ký phối hợp với task 1.3 và 1.4 được ghi trong [interfaces.md](../../../../../docs/ai/interfaces.md#điểm-nối-đăng-nhập-giữa-task-12-13-và-14). Bản giả chỉ nằm trong test; mã chạy thật cần implementation của các task tương ứng.

`refreshSession` là dữ liệu nội bộ. Controller đăng nhập chỉ trả `accessToken`, `expiresIn`, `user` trong `data`; token refresh được chuyển cho `setRefreshCookie`. Các response do controller tạo có `Cache-Control: no-store`.

Đăng nhập luôn đối chiếu mật khẩu trước khi trả thông tin khóa/email, kể cả tài
khoản đang khóa. Email không tồn tại dùng bản băm giả; sai mật khẩu trả cùng 401
`INVALID_CREDENTIALS`, bao gồm lần sai vừa kích hoạt khóa. Lỗi lưu trữ và các lỗi
nghiệp vụ khác của hook ghi nhận lần sai vẫn được chuyển tiếp. Mật khẩu đúng
mới được trả 403 `ACCOUNT_LOCKED` hoặc `EMAIL_NOT_VERIFIED`; các test service và
HTTP kiểm tra response và việc không tạo phiên/cookie ở các trường hợp này.

## Repository và tích hợp CSDL

`auth.repository.js` được kiểm chứng bằng PostgreSQL thật trong
`tests/integration/auth-repository.test.js`, với cấu hình Knex và bộ đổi tên
camelCase/snake_case dùng chung. Test HTTP hiện tại vẫn dùng repository giả;
test repository chạy SQL thật và các ca xác thực email chạy cả service thật.

Repository nhận Knex đã cấu hình qua tham số. Task 0.2 của mảng 4 cung cấp kết nối, `DB_SCHEMA`/`searchPath`, bộ đổi tên camelCase và snake_case, migration runner và CSDL test. Task 1.2 triển khai các thao tác trên bảng tài khoản, không tự sửa các file hạ tầng đó.

| Hàm | Hành vi đã triển khai và kiểm thử CSDL thật |
| --- | --- |
| `findUserByEmail(email)` | Trả tài khoản ở dạng camelCase hoặc `undefined`. Dữ liệu nội bộ có `passwordHash` để đối chiếu mật khẩu. |
| `createUserWithVerificationToken({ user, verificationToken })` | Lưu tài khoản và token trong cùng transaction, trả tài khoản; xử lý email trùng thành 409 `EMAIL_TAKEN`, kể cả khi có request đồng thời. |
| `transaction(callback)` | Truyền repository gắn với transaction vào callback, trả kết quả callback; hoàn tất commit trước khi resolve và rollback nếu có lỗi. |
| `findUserTokenByHashForUpdate(tokenHash)` | Tìm token theo bản băm và khóa dòng trong transaction. |
| `markEmailVerified({ userId, tokenId, verifiedAt })` | Trong transaction hiện tại, cập nhật thời điểm dùng token và xác thực email; chỉ chuyển `pending_verification` sang `active`, giữ khóa quản trị. |
| `findUserByEmailForUpdate(email)` | Tìm và khóa dòng tài khoản trong transaction. |
| `createUserToken(data)` | Thêm token mới, giữ nguyên hiệu lực các token cũ theo contract. |

## Refresh token — task 1.3

`refresh-token.repository.js` làm việc với bảng `refresh_tokens` hiện có từ
`002_users`; không thêm hoặc sửa migration. `refresh-token.service.js` tái sử dụng
`generateOpaqueToken`, `hashOpaqueToken`, `signAccessToken` của task 1.2.

`createRefreshSession({ userId, createdIp, userAgent, requestId })` trả đúng
`{ token, expiresAt }` để truyền vào `createAuthService` và controller login.
Mỗi lần đăng nhập tạo một `familyId` mới. Token 32 byte ngẫu nhiên chỉ được lưu
dưới dạng SHA-256; cookie gốc không trả trong JSON hay ghi log.

`refresh(token, { createdIp, userAgent, requestId }?)` đọc user hiện tại, tạo
access token 15 phút và refresh token mới hạn 7 ngày, giữ nguyên family, ghi
`revokedAt`/`replacedBy` trên token cũ. Mọi bước ghi nằm trong cùng transaction.
Khóa dòng user trước token tuần tự hóa cả token cha và con. Vì vậy reuse token
tổ tiên đồng thời với xoay vòng token con vẫn thu hồi được toàn bộ họ. Reuse
trả kết quả từ callback để commit thu hồi, rồi mới ném `REFRESH_REUSED` ngoài
transaction; ném lỗi ngay trong callback sẽ rollback việc thu hồi.

`createRefreshCookie({ cookieSecure })` cung cấp `setRefreshCookie` đúng chữ ký
task 1.2 và `clearRefreshCookie` cho refresh/logout. Cookie có `HttpOnly`,
`SameSite=Strict`, `Path=/api/v1/auth`; khi xóa dùng cùng Path và các cờ.
`loadRefreshConfig` parse `COOKIE_SECURE` bằng enum chuỗi, chỉ cho hạn 7 ngày,
chuẩn hóa danh sách origin HTTP/HTTPS; production bắt buộc `Secure=true`.

`POST /refresh` không cần JSON body hay `express.json()`. Origin được kiểm tra
trước xử lý phiên: thiếu/null/ngoài danh sách bị 403 và không đổi cookie.
Lỗi xác thực 401 hoặc user khóa/chưa active xóa cookie; lỗi hạ tầng giữ cookie.
Middleware `createVerifyOrigin` dùng lại được cho `/logout` trong task 1.4.

Khi ghép entrypoint, dùng cấu hình đã kiểm tra lúc khởi động và truyền các phụ
thuộc thật, không thêm hook giả vào runtime:

```js
const refreshConfig = loadRefreshConfig(process.env);
const refreshService = createRefreshTokenService({
  repository: createRefreshTokenRepository(db),
  jwtConfig,
  refreshTokenTtlDays: refreshConfig.refreshTokenTtlDays,
});
const cookies = createRefreshCookie(refreshConfig);
// authService được tạo bởi createAuthService, nhận
// createRefreshSession: refreshService.createRefreshSession và hook task 1.4 thật.
const authRouter = createAuthRouter({
  authService,
  refreshService,
  ...cookies,
  allowedOrigins: refreshConfig.allowedOrigins,
});
```

`revokeFamily(familyId, revokedAt)` và `revokeAllForUser(userId, revokedAt)` dành
cho task 1.4. Gọi qua `repository.transaction(...)`, hoặc tạo repository bằng
Knex transaction đang cập nhật password/status. Khóa user trước khi khóa token;
không xóa token cũ vì cần giữ bằng chứng để phát hiện reuse.

Test `auth-refresh.test.js` chạy router độc lập, không có body parser, cả khi có
và không có cookie parser toàn cục. `refresh-token-repository.test.js` dùng DB
thật trong schema `refresh_repo_test_<uuid>` riêng của `cinema_core_test`; kiểm
tra rollback, reuse sau commit, tranh chấp cùng token, tranh chấp cha/con,
metadata, quyền hiện tại, helper thu hồi và luồng HTTP login → refresh → reuse.
Chỉ hook bộ đếm đăng nhập task 1.4 trong luồng HTTP này là bản giả.

```powershell
npm.cmd test --workspace=services/api -- tests/integration/auth-refresh.test.js tests/integration/refresh-token-repository.test.js
```

Không coi test router là bằng chứng đã ghép entrypoint hay chạy E2E tài khoản
trên Compose/cloud. Khi tích hợp, dùng HTTP logger an toàn có sẵn
`createHttpLogger` để không ghi cookie/Set-Cookie hay body chứa token.

### Kết quả kiểm chứng task 1.3 — 23/12/2026

Đã chạy trong image kiểm thử riêng, Node.js `v22.24.0` trên Alpine Linux,
PostgreSQL `17.12` trong container riêng không gắn volume dev/cloud:

- `npm run lint`: pass.
- `npm test`: 939 test pass, 0 fail; web 273, API 536, notification 2,
  payment 18, shared 110. Không bỏ qua test PostgreSQL.
- `npm run test:coverage`: API 536 test pass; coverage dòng 96,27%,
  statement 96,32%, branch 91,49%, function 93,78%.
- `npm run format:check -- --end-of-line auto`: pass. Lệnh mặc định trong image
  copy từ Windows báo 175 file cũ có CRLF thay vì LF; không sửa các file ngoài
  task chỉ để chuẩn hóa xuống dòng. CI checkout Linux vẫn cần kiểm tra riêng.
- `git diff --check`: pass.

Báo cáo HTML đã trích từ Docker về `services/api/coverage/task-1.3/index.html`
(được gitignore). Container test và PostgreSQL tạm đã dừng/dọn sau khi kiểm tra.
Kết quả này chưa thay thế CI trên PR hay E2E với entrypoint auth thật.

## Mật khẩu và khóa đăng nhập — task 1.4

`password.repository.js` dùng bảng `users`, `user_tokens`, `refresh_tokens` hiện
có. Nó dùng lại helper thu hồi của task 1.3 trên cùng Knex transaction, không
thêm migration hay dependency. `password.service.js` xử lý quên/đặt lại/đổi mật
khẩu và logout; `login-attempts.service.js` cung cấp hook thật cho task 1.2.

Năm lần sai liên tiếp khóa tạm 15 phút và thu hồi mọi họ refresh. Hook phải
commit bộ đếm/khóa/thu hồi rồi mới ném `ACCOUNT_LOCKED`; HTTP login vẫn giữ
`INVALID_CREDENTIALS` khi mật khẩu sai. `recordSuccess` khóa và đọc lại user,
không ghi đè khóa tạm còn hạn hoặc khóa quản trị bằng snapshot trước bcrypt.
Khóa tạm hết hạn bắt đầu lại từ lần sai 1; khóa quản trị dùng `status = locked`
và không tự hết hạn.

Forgot trả 204 giống nhau cho email tồn tại/không tồn tại/khóa quản trị. Chỉ lưu
hash token reset hạn 1 giờ, gửi email sau commit. Lỗi email ghi log an toàn, vẫn
204; lỗi DB không bị che. Tài khoản khóa tạm có thể reset để xóa bộ đếm và
`lockedUntil`; tài khoản khóa quản trị không được gửi link hoặc reset/change.
Reset không tự xác thực email hay đổi trạng thái pending thành active.

Reset/check token theo thứ tự existence/purpose/used rồi mới expires. Đọc sơ bộ
không khóa, loại token sai purpose trước khi khóa, sau đó khóa user rồi token
và kiểm tra lại. Điều này tránh cả deadlock giữa hai reset token khác nhau lẫn
tranh chấp với token đang được verify-email xử lý. Cập nhật hash mật khẩu, dùng
mọi reset token chưa dùng và thu hồi mọi refresh token cùng commit/rollback.
Token xác thực email giữ nguyên.

Change dùng `currentPassword` theo quy tắc login (không áp lại độ dài tối thiểu
8 ký tự/chữ và số), `newPassword` theo quy tắc đăng ký. Route yêu cầu middleware
`authenticate` được truyền vào và kiểm tra `req.user` hợp lệ. Thiếu middleware
trả 500 an toàn khi gọi route, không làm gãy các route cũ khi khởi tạo router.
Đổi thành công xóa bộ đếm/khóa tạm, dùng reset token, thu hồi mọi phiên và xóa
cookie. `createRefreshSession` nhận tùy chọn nội bộ thứ hai
`{ expectedPasswordHash }` để kiểm tra snapshot mật khẩu dưới khóa user khi cấp
phiên, ngăn login dùng mật khẩu cũ tạo phiên sau khi reset đồng thời.

Logout không cần body, kiểm tra Origin bằng helper 1.3 rồi thu hồi đúng họ phiên
hiện tại, kể cả token cũ. Thiếu/sai cookie hoặc token không tồn tại vẫn trả 204
và xóa cookie; Origin sai hoặc lỗi DB không thay đổi cookie. Các route mật khẩu
và logout đều có `Cache-Control: no-store`. Thu hồi refresh không tự hủy JWT
access đã ký; chúng vẫn có hạn 15 phút theo contract.

Khi tích hợp entrypoint, cần truyền các phụ thuộc thật:

```js
const passwordRepository = createPasswordRepository(db);
const loginAttempts = createLoginAttemptsService({ repository: passwordRepository });
const passwordService = createPasswordService({
  repository: passwordRepository,
  sendPasswordReset, // Notification client của mảng 4
  webBaseUrl,
  logger,
});
// createAuthService nhận loginAttempts và refreshService.createRefreshSession.
// createAuthRouter nhận passwordService, authenticate của task 1.5 và cookie helpers.
```

Unit/HTTP test mới: `login-attempts.service.test.js`, `password.service.test.js`,
`auth-password.test.js`. `password-repository.test.js` dùng PostgreSQL thật trong
schema `password_repo_test_<uuid>` của `cinema_core_test`, có rollback và các ca
đồng thời, token cùng/khác nhau và toàn bộ HTTP khóa → quên/reset → đăng nhập →
đổi mật khẩu → logout. Sau task 1.5, luồng HTTP + DB này dùng cả middleware xác
thực thật; chỉ callback gửi email còn dùng bản giả. Hook đăng nhập, dịch vụ,
repository, bcrypt và cookie là thật.

Runtime `server.js` gọi `await createAuthDependencies({ db, logger, jwtConfig })`
trước khi mở cổng, rồi truyền `auth` vào `createServerApp`. Helper ghép repository,
auth/refresh/password service, login-attempt hooks và cookie helpers thật. Bản băm
mật khẩu giả cho email không tồn tại được tạo một lần khi khởi động. `WEB_BASE_URL`
và cấu hình refresh được kiểm tra trước khi server nhận request.

Callback xác minh email và đặt lại mật khẩu gọi Notification client thật, gộp
`requestId` của đối số metadata vào object mà client nhận. Middleware riêng cho
`change-password` bật `allowTemporaryLock: true`; các route bảo vệ khác giữ guard
thông thường. Khóa quản trị vẫn bị từ chối.

`auth-entrypoint.test.js` dùng đúng composition helper và factory của server,
PostgreSQL/JWT/bcrypt/cookie thật, chỉ giả lập việc gửi Notification trong test.
Không coi callback gửi email trong test là bằng chứng đã chạy Mailpit hay E2E cloud.

### Kết quả kiểm chứng task 1.4 — 23/12/2026

- Docker Node.js 22/PostgreSQL 17, database test riêng không gắn volume dev/cloud.
- `npm run lint`: pass.
- `npm run format:check -- --end-of-line auto`: pass (checkout Windows có CRLF).
- `npm test`: 1.090 test pass, 0 fail; web 273, API 652, notification 2,
  payment 18, shared 145. Test DB không bị bỏ qua.
- `npm run test:coverage`: 652 test API pass; dòng 96,51%, statement 96,60%,
  branch 92,30%, function 93,93%.
- `git diff --check`: pass.

Đã kiểm tra năm rủi ro: commit khóa trước ném lỗi; chu kỳ sau hết khóa và
recordSuccess đọc lại user; hai reset token khác nhau không deadlock; khóa tạm
khác khóa quản trị; schema/route guard đóng khi thiếu authenticate. Có thêm
test login/reset đồng thời và reset từ chối token email đang bị khóa.

HTML coverage: `services/api/coverage/task-1.4/index.html` (gitignore). Nhánh
`feature/1.4-password-and-logout` được tạo từ commit 1.3 `f053daf`, vì main chưa
chứa 1.3 ở thời điểm bắt đầu. Trước khi mở PR cần đồng bộ với main đã merge 1.3.
Chưa xác nhận CI hoặc E2E trên Compose/cloud.

## Xác thực, phân quyền và phạm vi — task 1.5

Task này không thêm endpoint, bảng hay thư viện. Bộ middleware/helper để chủ
các mảng 2/3/4 gắn vào endpoint hiện có được mô tả trong `docs/ai/interfaces.md`.
Middleware không tự gắn vào toàn bộ ứng dụng hoặc tự lọc mọi truy vấn.

`createAuthenticate` và `createOptionalAuthenticate` trong
`middlewares/authenticate.js` nhận `{ jwtConfig, repository, allowTemporaryLock?, now? }`
và trả middleware `(req, res, next)`. Dùng `loadJwtConfig` đã có để kiểm tra config
khi khởi động, `createAuthorizationRepository(db)` để đọc user. Query chỉ lấy
`id`, `role`, `cinemaId`, `status`, `lockedUntil`, `emailVerifiedAt`, không đọc hash
mật khẩu hay PII. JWT được verify trước khi truy vấn user; chỉ gán ba trường
`req.user = { id, role, cinemaId }` sau khi mọi kiểm tra thành công.

Optional auth chỉ cho guest khi header hoàn toàn vắng; `""`, `Basic ...`,
`Bearer` thiếu token, token sai/hết hạn đều 401. Middleware luôn xóa user/scope
cũ. User bị xóa hoặc role/rạp khác claims trả `INVALID_TOKEN` để FE refresh;
khóa/chưa active/xác thực trả 403, lỗi DB giữ 500. `allowTemporaryLock: true`
chỉ dành cho route đổi mật khẩu để khôi phục từ khóa tạm; khóa quản trị vẫn chặn.

```js
const repository = createAuthorizationRepository(db);
const authenticate = createAuthenticate({ jwtConfig, repository });
const optionalAuthenticate = createOptionalAuthenticate({ jwtConfig, repository });
const recoveryAuthenticate = createAuthenticate({
  jwtConfig, repository, allowTemporaryLock: true,
});
// createAuthRouter nhận authenticate: recoveryAuthenticate cho change-password.
// Route G,C: optionalAuthenticate -> allowGuestOrCustomer -> validate -> controller.
// Route vận hành: authenticate -> authorize(...roles) -> scopeToCinema -> validate.
```

`authorize(...roles)` từ chối cấu hình rỗng/role lạ khi tạo route. Khi có request:
thiếu user 401, sai role 403. `allowGuestOrCustomer` là helper riêng, không tạo
role guest giả và không cho nhân viên/quản trị fallback qua guest header.

`scopeToCinema` lấy scope từ user: staff/manager UUID rạp, admin null. Customer
bị 403; thiếu/sai danh tính bị 401 và không để lại scope cũ. Repository phải dùng
`applyCinemaScope(query, scope, column)` để thêm điều kiện vào SELECT/UPDATE/DELETE.
`column` là hằng server; scope undefined không được coi là null/admin. Khi request
có cinemaId tường minh, dùng `assertCinemaScope(scope, targetCinemaId)` trước
query; khác rạp là 404, kể cả API danh sách. Admin vẫn cần áp dụng bộ lọc đích
khi có, bên cạnh scope cho phép toàn hệ thống.

`assertResourceOwner(req, resource)` chỉ cho customer khớp userId hoặc guest
khớp bản băm token. Nó không so `null === null`, không trim nội dung token khi
băm, không fallback guest khi có user, không mở dữ liệu gắn user bằng guest
token. Hash hex đủ 64 ký tự mới được chuyển buffer và so bằng `timingSafeEqual`.
Sai chủ/thiếu token/tài nguyên không có đều cùng 404. Helper trả resource nội bộ,
không dùng resource chứa hash làm response trực tiếp.

`assertBookingReadAccess` dành riêng cho GET chi tiết booking: thêm quyền admin
và manager đúng rạp, staff bị 403. Nhánh quản trị phải chạy scopeToCinema trước;
route hỗn hợp chỉ gắn scope cho manager/admin, không áp scope vận hành cho customer.
`booking.cinemaId` phải được join từ showtime/room. Hold/payment vẫn dùng helper
owner mặc định, không có ngoại lệ quản trị. Không thay cấu trúc actor của mảng 3.

Test mới: `authenticate.test.js`, `authorization.test.js`, `resource-access.test.js`
và `authorization-repository.test.js`. Test PostgreSQL dựng schema
`authorization_test_<uuid>` riêng từ migration 001–004, kiểm tra đúng sáu trường xác thực,
trạng thái tài khoản hiện tại, role/rạp cũ, phạm vi SQL đọc/sửa/xóa, user/guest
ownership trên bookings/seat_holds. Các route `/test/*` chỉ tồn tại trong test;
không phải endpoint production mới. Test của 1.4 dùng middleware thật; riêng
case middleware gán user lỗi vẫn giữ stub để kiểm tra lớp phòng vệ ở router.

`app.js` vẫn chưa gắn auth; cần Notification client thật trước khi hoàn tất khởi
tạo toàn bộ luồng tài khoản. Chủ các module khác cần tích hợp middleware và helper
vào endpoint của mình. Test bàn giao chưa chứng minh mọi endpoint production đã
được bảo vệ và không thay thế E2E Compose/cloud.

### Kết quả kiểm chứng task 1.5 — 24/12/2026

- Docker Node.js `v22.24.0`, PostgreSQL `17.12`; database test riêng, không gắn
  volume dev/cloud. Dựng image kiểm thử từ source, dependency theo lockfile.
- `npm run lint`: pass.
- `npm run format:check -- --end-of-line auto`: pass (checkout Windows có CRLF).
- `npm test`: 1.282 test pass, 0 fail; web 273, API 844, notification 2,
  payment 18, shared 145. Không bỏ qua test PostgreSQL.
- `npm run test:coverage`: 844 test API pass; dòng 96,75%, statement 96,86%,
  branch 93,80%, function 94,02%.
- `git diff --check`: pass.

Test bao phủ Authorization vắng/rỗng/sai/hết hạn, xóa user/scope cũ, role/DB state,
role/rạp thay đổi, lỗi DB giữ 500, G,C chặn nhân viên, scope SQL SELECT/UPDATE/DELETE,
cinemaId tường minh ở query/path, owner user/guest trên bookings/seat_holds, mẫu
404 thống nhất, ngoại lệ chỉ đọc của manager/admin và phục hồi mật khẩu khi khóa tạm.
Test stub gán user lỗi của 1.4 vẫn được giữ để kiểm chứng guard trong router.

Báo cáo HTML: `services/api/coverage/task-1.5/index.html` (gitignore). Nhánh
`feature/1.5-authorization` tạo từ `1ce3691` của task 1.4 theo lựa chọn kế thừa
đã được duyệt; cần đồng bộ main sau khi PR 1.3 → 1.4 merge. Kết quả trên chưa
thay thế CI của PR hay kiểm chứng endpoint production sau khi các mảng tích hợp.

## OpenAPI

`auth.openapi.js` xuất `registerAuthPaths(registry)` cho chín endpoint auth.
Refresh có cookie security scheme, header Origin bắt buộc, không có requestBody,
response dùng `refreshResponseSchema` từ `@cinema/shared/auth` và header cookie.

Schema request, response thành công và response lỗi được lấy từ `@cinema/shared/auth`.

`tests/unit/auth-openapi.test.js` dùng bộ sinh OpenAPI 3.1 thật để kiểm tra schema đầu vào, DTO đầu ra, header và response 204 không có body. Các test HTTP đăng ký và đăng nhập cũng kiểm tra response bằng schema dùng chung.

Registry chung ở `src/docs/openapi.js` đã đăng ký auth cùng các module khác.
Từ thư mục gốc, chạy `npm run openapi:generate` và `npm run openapi:lint`;
API phục vụ tài liệu tại `/openapi.json` và Swagger UI tại `/docs`.

## Chạy test hiện có

Từ thư mục gốc, trên Windows PowerShell:

```powershell
npm.cmd test
npm.cmd run lint
```

Các test HTTP cô lập dùng router/controller/service thật với repository và adapter giả.
`tests/integration/auth-entrypoint.test.js` kiểm tra composition giống server với
PostgreSQL, JWT, refresh/cookie và middleware thật; adapter gửi email được thay
bằng hàm giả trong suite này. Test đó không chứng minh SMTP/Mailpit đã gửi thư.
Test thiếu hàm đặt cookie kiểm tra riêng việc controller dừng trước khi gọi service.

Nhánh đã đồng bộ với main, giữ export `./auth`, `./seat-rules`, `./totals` và các
export Knex trong `@cinema/shared`, dùng Vitest 5.1.2. Kết quả kiểm tra cập nhật
nằm trong mô tả PR #8 trên commit cuối; không dùng số test của nền Vitest cũ để
suy ra CI mới đã pass. Test HTTP auth vẫn dùng các phụ thuộc giả như mô tả trên.

PR #7 đã merge; nhánh auth đồng bộ cả `001_cinemas` và `002_users` từ main.
Test repository chỉ nhận `TEST_DATABASE_URL` trỏ tới `cinema_core_test`, tạo
schema `auth_repo_test_<uuid>` riêng, chạy hai migration và dùng nhiều connection
để kiểm tra tranh chấp thật. Sau test, chỉ schema do file test tạo được dọn.

Các ca SQL kiểm tra: lưu user/token theo camelCase, email citext, hai đăng ký
đồng thời chỉ tạo một tài khoản, rollback user khi lưu token lỗi, commit/rollback
callback, yêu cầu transaction và khóa dòng `FOR UPDATE`, hai xác thực đồng thời
chỉ dùng token một lần, token hết hạn/đã dùng/sai purpose, chủ token không khớp,
rollback việc dùng token khi UPDATE user lỗi, không mở khóa tài khoản và giữ hiệu
lực token cũ khi gửi lại email. Không đổi schema ứng dụng để hỗ trợ test.

## Node.js, bcrypt và Docker/Render

- Workflow CI chính dùng `actions/setup-node` với `node-version: 22` cho lint,
  test và coverage. Máy phát triển có thể dùng phiên bản khác; kết quả đó không
  thay thế kiểm tra Node.js 22.
- `services/api/Dockerfile` dùng `node:22-alpine` và `npm ci --omit=dev`.
  Đây là Dockerfile của API trong Compose và runtime Docker của Render theo
  `docs/spec/05-env-and-seed.md`; không dùng runtime Node native của Render.
- Workflow riêng `.github/workflows/auth-docker-smoke.yml` build Dockerfile thật,
  rồi chạy `scripts/check-bcrypt-runtime.mjs` trong image production. Script
  kiểm tra Node major 22, Linux, bcrypt cost 12, mật khẩu đúng/sai và giới hạn
  byte; chỉ in phiên bản/kết quả, không in mật khẩu hay hash.
- Kiểm tra Docker local đã pass với Node `v22.24.0`, Linux x64, bcrypt `6.0.0`.
  Kiểm chứng image không thay thế deploy và kiểm tra biến môi trường trên Render.

Chạy lại từ thư mục gốc (không gọi entrypoint migrate/seed của container):

```powershell
docker build --file services/api/Dockerfile --tag cinema-api-auth-smoke .
docker run --rm --entrypoint node cinema-api-auth-smoke scripts/check-bcrypt-runtime.mjs
```

## Điều kiện còn lại trước khi báo hoàn thành

- [x] Hoàn thiện repository và kiểm chứng Knex/PostgreSQL cùng migration `001_cinemas`, `002_users` trong CSDL test riêng.
- [x] Test DB thật cho rollback khi lưu user/token lỗi, email trùng khi đồng thời, token chỉ dùng một lần và giữ nguyên trạng thái tài khoản đang khóa.
- [x] Ghép module vào entrypoint API với cấu hình kiểm tra lúc khởi động, request-id, HTTP logger, body parser và middleware lỗi (#82).
- [x] Tích hợp Notification client thật; test entrypoint thay adapter gửi thư để cô lập SMTP.
- [ ] Kiểm tra email trong Mailpit/SMTP trên đúng môi trường demo khi nghiệm thu.
- [x] Task 1.3: tạo phiên/đặt cookie thật và test HTTP login → refresh → reuse với PostgreSQL.
- [x] Task 1.4: hook lần sai/khóa thật và luồng mật khẩu/logout đã có test PostgreSQL và HTTP.
- [x] Task 1.5: middleware thật, helper scope/owner và test PostgreSQL; test mật khẩu dùng authenticate thật.
- [x] Ghép entrypoint/Notification client, xác thực và helper quyền vào các router đã tích hợp.
- [x] Khai báo chín endpoint auth và kiểm thử bằng bộ sinh OpenAPI 3.1.
- [x] Ghép bộ sinh OpenAPI chung, xuất `openapi.json`, cung cấp Swagger UI và lệnh kiểm tra OpenAPI.
- [x] Có kết quả lint/test Node.js 22 và báo cáo coverage; xem nguồn/ngày tại [7.2-api-coverage.md](../../../../../docs/ai/7.2-api-coverage.md) và project-status.
- [ ] Review/merge PR còn mở và kiểm chứng môi trường demo cuối theo project-status.

## Giới hạn tần suất đăng nhập — task 1.6

`createAuthRouter` tự gắn limiter 10 request/15 phút/IP trước validate và service.
Tính cả lần đăng nhập thành công và lỗi validation/nghiệp vụ; độc lập với cơ chế
khóa tài khoản sau 5 lần sai mật khẩu. Mỗi lần tạo router có bộ đếm riêng.
Vượt hạn mức trả 429 `RATE_LIMITED`, có `Retry-After` (số giây nguyên), requestId
và `Cache-Control: no-store`. Khi mount trong app, giới hạn chung `/api/v1` là
300 request/phút/IP. JSON hỏng/quá lớn bị parser chung chặn trước limiter login.
