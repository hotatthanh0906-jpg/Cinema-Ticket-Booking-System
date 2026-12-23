# Auth — task 1.2 và 1.3

Task 1.2 có schema dùng chung, middleware, controller, router, service và repository.
Repository đã có test PostgreSQL thật, bao gồm transaction và request đồng thời.
Task 1.3 cung cấp phiên refresh, cookie và endpoint refresh tại router auth.
Email, hook khóa tài khoản task 1.4 và entrypoint auth đầy đủ vẫn chờ tích hợp.

## Endpoint đã có luồng xử lý

Router được thiết kế để gắn tại `/api/v1/auth`; `app.js` hiện chưa gắn router này.

| Endpoint | Thành công | Lỗi chính |
| --- | --- | --- |
| `POST /register` | 201, hồ sơ chờ xác thực và header `Location` | 409 `EMAIL_TAKEN`, 422 |
| `POST /verify-email` | 204, không có body | 401 `INVALID_TOKEN` hoặc `TOKEN_EXPIRED`, 422 |
| `POST /resend-verification` | 204 cho các nhánh nghiệp vụ với email hợp lệ | 422, lỗi hạ tầng 500 |
| `POST /login` | 200, access token và hồ sơ; phiên refresh chuyển cho hàm đặt cookie | 401 `INVALID_CREDENTIALS`, 403 `EMAIL_NOT_VERIFIED` hoặc `ACCOUNT_LOCKED`, 422 |
| `POST /refresh` | 200, `{ data: { accessToken, expiresIn, user } }`, cookie mới | 401 `UNAUTHENTICATED`, `INVALID_TOKEN`, `TOKEN_EXPIRED`, `REFRESH_REUSED`; 403 `ORIGIN_NOT_ALLOWED`, `ACCOUNT_LOCKED`, `EMAIL_NOT_VERIFIED` |

Chi tiết body, response và quy tắc token nằm trong [API contract](../../../../../docs/spec/03-api-contract.md). Schema đầu vào nằm trong `@cinema/shared/auth`; controller chỉ dùng `res.locals.validated.body` do `validate` tạo.

## Các factory và phụ thuộc

- `createAuthService(...)`: nhận repository, hàm gửi email, `webBaseUrl`, logger, cấu hình JWT, bản băm mật khẩu giả, các hàm ghi nhận đăng nhập và tạo phiên refresh. `now` có thể được truyền vào để test thời gian.
- `createAuthController({ authService, setRefreshCookie, clearRefreshCookie, refreshService })`: gọi service, đặt trạng thái HTTP và chỉ trả các trường DTO được phép.
- `createAuthRouter({ authService, setRefreshCookie, clearRefreshCookie, refreshService, allowedOrigins })`: gắn năm endpoint, tự đọc cookie bằng `cookie-parser`; các tham số mới không làm thay đổi bốn endpoint task 1.2.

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

## OpenAPI

`auth.openapi.js` xuất `registerAuthPaths(registry)` cho năm endpoint auth.
Refresh có cookie security scheme, header Origin bắt buộc, không có requestBody,
response dùng `refreshResponseSchema` từ `@cinema/shared/auth` và header cookie.

Schema request, response thành công và response lỗi được lấy từ `@cinema/shared/auth`.

`tests/unit/auth-openapi.test.js` dùng bộ sinh OpenAPI 3.1 thật để kiểm tra schema đầu vào, DTO đầu ra, header và response 204 không có body. Các test HTTP đăng ký và đăng nhập cũng kiểm tra response bằng schema dùng chung.

Chưa có script sinh `openapi.json` chung, kiểm tra bằng Redocly hoặc tích hợp Swagger UI.

## Chạy test hiện có

Từ thư mục gốc, trên Windows PowerShell:

```powershell
npm.cmd test
npm.cmd run lint
```

Các test HTTP nghiệp vụ auth dùng router/controller/service thật, repository giả và hàm giả cho email, bộ đếm đăng nhập, phiên refresh, cookie. Test thiếu hàm đặt cookie kiểm tra riêng việc controller dừng trước khi gọi service.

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
- [ ] Ghép module vào entrypoint API với cấu hình được kiểm chứng lúc khởi động, request-id, HTTP logger, body parser và middleware lỗi.
- [ ] Tích hợp Notification client và kiểm tra email trong Mailpit.
- [x] Task 1.3: tạo phiên/đặt cookie thật và test HTTP login → refresh → reuse với PostgreSQL.
- [ ] Ghép với entrypoint và chính sách lần sai/khóa thật của task 1.4.
- [x] Khai báo năm endpoint auth và kiểm thử bằng bộ sinh OpenAPI 3.1.
- [ ] Ghép vào bộ sinh OpenAPI chung, xuất `openapi.json` và kiểm tra bằng Redocly.
- [ ] Chạy lint thật, đo coverage API tối thiểu 60%, kiểm tra Node.js 22 và hoàn tất review PR.
