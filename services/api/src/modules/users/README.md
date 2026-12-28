# Người dùng — hồ sơ 5.7 và quản trị 6.5a

`createUsersRouter({ service, authenticate })` mount ở `/api/v1/users`, dùng
`createAuthenticate` thật. Module theo routes → controller → service → repository.
Không tự khởi tạo service/authenticate giả ở app; khung mount route của nhóm
khởi tạo `createUsersRepository(db)` → `createUsersService({ repository })`.

GET/PATCH `/me` trả `{ data: { id, email, fullName, phone, role, cinemaId } }`.
GET không có body. PATCH chỉ nhận fullName/phone và bắt buộc có ít nhất một trường.
Chuỗi phone rỗng xóa số; bỏ phone giữ nguyên; null không hợp lệ. Repository chỉ
đọc/trả sáu cột DTO và chỉ cập nhật fullName/phone/updatedAt của req.user.id.
Không cho sửa email, role, cinemaId, status hay id. Tất cả response qua router có
Cache-Control: no-store. Account đã bị xóa giữa authenticate và truy vấn hồ sơ
trả 401 INVALID_TOKEN; lỗi DB giữ nguyên để errorHandler trả 500.

`mountRoutes` gắn `/api/v1/users` khi nhận usersService + authenticate hoặc
usersRouter đã cấu hình. `server.js` khởi tạo service/repository và middleware JWT
thật; yêu cầu các biến JWT đã có trong `.env.example`. OpenAPI registry chung gọi
registerUsersPaths, gồm cả hồ sơ và ba endpoint quản trị.

Docker Compose truyền JWT_SECRET, JWT_ISSUER, JWT_AUDIENCE và
ACCESS_TOKEN_TTL_SECONDS vào API. JWT_SECRET bắt buộc cấu hình trong `.env`;
không có giá trị mặc định dùng chung. Chỉ dùng giá trị giả khi kiểm thử cấu hình.

GET `/users`, POST `/users`, PATCH `/users/:id` gắn authorize('admin') riêng;
không gắn admin guard cho toàn router. Danh sách có q, role, status, pagination,
sort whitelist; ILIKE escape %, _ và backslash. DTO quản trị chỉ có id, email,
fullName, role, cinemaId, status, createdAt. Không trả hash hay thông tin xác thực.

POST chỉ tạo staff/manager với rạp tồn tại, bcrypt cost 12 và email do admin xác
nhận; trả 201 kèm Location. PATCH kiểm tra role–cinema sau khi kết hợp dữ liệu cũ
với body, chặn tự khóa/hạ quyền và mất admin active cuối cùng. Không kích hoạt
pending; có thể khóa pending nhưng vẫn giữ email chưa xác thực. Mở khóa tài khoản
đã xác thực xóa khóa tạm/bộ đếm, không khôi phục phiên đã thu hồi.

Thao tác quản trị dùng advisory transaction lock trước khi khóa tập admin active
theo thứ tự id rồi user mục tiêu. Điều này giữ tập admin ổn định khi đồng thời
thăng/hạ quyền; kiểm tra lại actor sau khi có khóa tránh quyền cũ từ middleware.
RevokeAllForUser dùng cùng transaction và khóa users trước refresh_tokens. Nếu
thu hồi lỗi, việc khóa user rollback cùng lúc. Chi tiết ở 03-api-contract.md.

Test: `npm.cmd test --workspace=services/api -- admin-users users-profile users-schema`.
