# Tài khoản — task 5.7

Các route lazy: `/register`, `/login`, `/verify-email`, `/forgot-password`,
`/reset-password`, `/me`, `/me/bookings`. Form dùng React Hook Form và resolver
Zod 4 với schema auth dùng chung. Mật khẩu giữ nguyên nội dung; confirmPassword
chỉ kiểm tra ở UI và không gửi cho API. Lỗi 422 gắn đúng trường. Các API gọi qua
apiFetch với đường dẫn tương đối, không giữ token trong localStorage.

`useAuth()` đọc trạng thái token/phiên hiện có và query hồ sơ
`['account', 'me', authVersion]` qua GET `/users/me`. Không tự clear token sau
logout/change/reset: apiFetch đã làm và App đã xóa cache/remount theo authVersion.
GET hồ sơ dùng AbortSignal và cơ chế kiểm tra phiên sẵn có, nên response của tài
khoản cũ không được ghi đè tài khoản mới. PATCH cập nhật cache hồ sơ để header đổi
tên ngay. Tab nhận token qua cơ chế refresh hiện có cũng đọc hồ sơ từ server.
`subscribeAccessTokenChange` là kênh theo dõi token riêng cho UI; refresh âm thầm
chỉ refetch DTO, không tăng authVersion hay kích hoạt App xóa cache của cả phiên.

AuthBootstrap cung cấp trạng thái khôi phục phiên. Khi lỗi mạng, trang công khai
vẫn mở cùng banner thử lại; RequireCustomer không redirect sai sang login.
Đăng nhập thành công sau lỗi bootstrap cũng đưa trạng thái về ready. Chỉ customer
được vào `/me` và `/me/bookings`; guard toàn bộ admin thuộc task 6.1.

Trang verify-email yêu cầu người dùng nhấn xác nhận, không tự POST trong effect,
nên StrictMode không dùng token hai lần. Form khóa submit trong lúc xử lý.

## Phụ thuộc và dữ liệu mẫu

Backend GET/PATCH `/users/me` đã được ghép vào main cùng module users; auth và
Notification dependency thật được entrypoint khởi tạo qua PR #82. Các route tài
khoản không còn phụ thuộc vào nhánh profile-api riêng. Tài khoản demo seed đang
ở PR #89; xem [trạng thái dự án](../../../../../docs/ai/project-status.md).

Lịch sử gọi GET `/me/bookings?page=1&pageSize=20&sort=createdAt:desc`, dùng tối thiểu
id, code, status, totalAmount, createdAt và meta phân trang. API thuộc mảng 3.
Không tự thay lỗi API bằng dữ liệu mẫu. Chỉ khi chạy development và mở
`/me/bookings?mock=1` mới dùng `src/mocks/account-bookings.js`; không giả lập đăng
nhập và không bỏ qua guard customer. Production loại nhánh mock khỏi bundle.

Profile PATCH gửi phone="" để xóa; không ép thành null. Form dùng resolver raw
để giữ phân biệt này, vẫn kiểm tra đầy đủ bằng schema dùng chung.

## Điền sẵn hồ sơ vào checkout — PR #90

Checkout đọc hồ sơ qua `useAuth` và chỉ điền `fullName`, `email`, `phone` cho
customer. Chỉ trường trống chưa được người dùng sửa mới nhận dữ liệu hồ sơ;
giá trị đã nhập, dữ liệu từ BookingProvider và thao tác chủ động xóa được giữ
nguyên khi query trả chậm hoặc refetch. Có 11 test riêng trong
`features/booking/checkout-profile-prefill.test.jsx`. Phần này có trên nhánh
PR #90, chưa phải trạng thái main khi đối chiếu ngày 29/12/2026.

## Kiểm tra

`npm test --workspace=apps/web`: component form, guard, đổi phiên, cache, bootstrap,
schema/redirect, hồ sơ và phân trang lịch sử. Build bằng
`npm run build --workspace=apps/web`. Các bài test router khung cũ đã đổi kỳ vọng
`/me` từ placeholder sang route yêu cầu customer. Thao tác chính có label, thông
báo tải/lỗi/rỗng, hỗ trợ bàn phím và giao diện responsive.
