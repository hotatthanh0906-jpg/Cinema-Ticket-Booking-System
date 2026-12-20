# Auth — task 1.2

Task 1.2 đang thực hiện. Đã có schema dùng chung, middleware, controller, router, service và test với các phụ thuộc giả. Chưa xác nhận module chạy với PostgreSQL, email và phiên refresh thật.

## Endpoint đã có luồng xử lý

Router được gắn tại `/api/v1/auth`.

| Endpoint | Thành công | Lỗi chính |
| --- | --- | --- |
| `POST /register` | 201, hồ sơ chờ xác thực và header `Location` | 409 `EMAIL_TAKEN`, 422 |
| `POST /verify-email` | 204, không có body | 401 `INVALID_TOKEN` hoặc `TOKEN_EXPIRED`, 422 |
| `POST /resend-verification` | 204 cho các nhánh nghiệp vụ với email hợp lệ | 422, lỗi hạ tầng 500 |
| `POST /login` | 200, access token và hồ sơ; phiên refresh chuyển cho hàm đặt cookie | 401 `INVALID_CREDENTIALS`, 403 `EMAIL_NOT_VERIFIED` hoặc `ACCOUNT_LOCKED`, 422 |

Chi tiết body, response và quy tắc token nằm trong [API contract](../../../../../docs/spec/03-api-contract.md). Schema đầu vào nằm trong `@cinema/shared/auth`; controller chỉ dùng `res.locals.validated.body` do `validate` tạo.

## Các factory và phụ thuộc

- `createAuthService(...)`: nhận repository, hàm gửi email, `webBaseUrl`, logger, cấu hình JWT, bản băm mật khẩu giả, các hàm ghi nhận đăng nhập và tạo phiên refresh. `now` có thể được truyền vào để test thời gian.
- `createAuthController({ authService, setRefreshCookie })`: gọi service, đặt trạng thái HTTP và chỉ trả các trường DTO được phép.
- `createAuthRouter({ authService, setRefreshCookie })`: gắn schema và controller cho bốn endpoint.

Các chữ ký phối hợp với task 1.3 và 1.4 được ghi trong [interfaces.md](../../../../../docs/ai/interfaces.md#điểm-nối-đăng-nhập-giữa-task-12-13-và-14). Bản giả chỉ nằm trong test; mã chạy thật cần implementation của các task tương ứng.

`refreshSession` là dữ liệu nội bộ. Controller đăng nhập chỉ trả `accessToken`, `expiresIn`, `user` trong `data`; token refresh được chuyển cho `setRefreshCookie`. Các response do controller tạo có `Cache-Control: no-store`.

Đăng nhập luôn đối chiếu mật khẩu trước khi trả thông tin khóa/email, kể cả tài
khoản đang khóa. Email không tồn tại dùng bản băm giả; sai mật khẩu trả cùng 401
`INVALID_CREDENTIALS`, bao gồm lần sai vừa kích hoạt khóa. Lỗi lưu trữ và các lỗi
nghiệp vụ khác của hook ghi nhận lần sai vẫn được chuyển tiếp. Mật khẩu đúng
mới được trả 403 `ACCOUNT_LOCKED` hoặc `EMAIL_NOT_VERIFIED`; các test service và
HTTP kiểm tra response và việc không tạo phiên/cookie ở các trường hợp này.

## Repository và tích hợp CSDL

`auth.repository.js` đã triển khai các thao tác trong bảng dưới đây, nhưng chưa được kiểm chứng bằng PostgreSQL thật. Các test nghiệp vụ hiện tại vẫn dùng repository giả.

Repository nhận Knex đã cấu hình qua tham số. Task 0.2 của mảng 4 cung cấp kết nối, `DB_SCHEMA`/`searchPath`, bộ đổi tên camelCase và snake_case, migration runner và CSDL test. Task 1.2 triển khai các thao tác trên bảng tài khoản, không tự sửa các file hạ tầng đó.

| Hàm | Hành vi đã triển khai (chờ kiểm thử CSDL thật) |
| --- | --- |
| `findUserByEmail(email)` | Trả tài khoản ở dạng camelCase hoặc `undefined`. Dữ liệu nội bộ có `passwordHash` để đối chiếu mật khẩu. |
| `createUserWithVerificationToken({ user, verificationToken })` | Lưu tài khoản và token trong cùng transaction, trả tài khoản; xử lý email trùng thành 409 `EMAIL_TAKEN`, kể cả khi có request đồng thời. |
| `transaction(callback)` | Truyền repository gắn với transaction vào callback, trả kết quả callback; hoàn tất commit trước khi resolve và rollback nếu có lỗi. |
| `findUserTokenByHashForUpdate(tokenHash)` | Tìm token theo bản băm và khóa dòng trong transaction. |
| `markEmailVerified({ userId, tokenId, verifiedAt })` | Trong transaction hiện tại, cập nhật thời điểm dùng token và xác thực email; chỉ chuyển `pending_verification` sang `active`, giữ khóa quản trị. |
| `findUserByEmailForUpdate(email)` | Tìm và khóa dòng tài khoản trong transaction. |
| `createUserToken(data)` | Thêm token mới, giữ nguyên hiệu lực các token cũ theo contract. |

## OpenAPI

`auth.openapi.js` xuất `registerAuthPaths(registry)` để đăng ký bốn endpoint của task 1.2 vào registry OpenAPI chung.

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

Main đã có test migration `001_cinemas` trên PostgreSQL. Migration `002_users`
và test của nó nằm ở PR #7 đang chờ review; nhánh auth chưa đưa migration đó vào.
Kiểm chứng SQL của repository auth cần nền đủ `001` và `002` sau khi PR #7 merge.

## Điều kiện còn lại trước khi báo hoàn thành

- [ ] Hoàn thiện repository và tích hợp Knex/PostgreSQL cùng migration `001_cinemas`, `002_users` trong CSDL test riêng.
- [ ] Test DB thật cho rollback khi lưu user/token lỗi, email trùng khi đồng thời, token chỉ dùng một lần và giữ nguyên trạng thái tài khoản đang khóa.
- [ ] Ghép module vào entrypoint API với cấu hình được kiểm chứng lúc khởi động, request-id, HTTP logger, body parser và middleware lỗi.
- [ ] Tích hợp Notification client và kiểm tra email trong Mailpit.
- [ ] Tích hợp tạo phiên/đặt cookie thật của task 1.3 và chính sách lần sai/khóa thật của task 1.4.
- [x] Khai báo bốn endpoint auth và kiểm thử bằng bộ sinh OpenAPI 3.1.
- [ ] Ghép vào bộ sinh OpenAPI chung, xuất `openapi.json` và kiểm tra bằng Redocly.
- [ ] Chạy lint thật, đo coverage API tối thiểu 60%, kiểm tra Node.js 22 và hoàn tất review PR.
