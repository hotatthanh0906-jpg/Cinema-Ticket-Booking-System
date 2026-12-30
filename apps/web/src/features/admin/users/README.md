# Quản lý người dùng — task 6.5a

Route `/admin/users` dùng RequireRole admin từ task 6.1. API qua apiFetch với
đường dẫn tương đối; response được kiểm tra bằng schema dùng chung. Danh sách
tìm email/họ tên, lọc role/status, sort và pagination trên URL; đổi bộ lọc reset
trang. Query theo authVersion, dùng cơ chế xóa cache phiên của App từ 5.7.

Form React Hook Form + Zod tạo staff/manager và gắn rạp; form sửa gửi đúng trường
đã đổi, tự xóa rạp khi chuyển sang customer/admin. Có xác nhận trước cập nhật,
chống gửi lặp, lỗi server theo field, trạng thái loading/error/empty. Mutation
invalidate danh sách. Người dùng hiện tại không có nút tự đổi quyền/khóa; API vẫn
chặn cả request gửi thủ công. Dialog có focus trap và trả focus khi đóng.

Trong form chỉnh sửa có Xóa tài khoản và xác nhận theo email. DELETE không body,
chặn gửi lặp; thành công/404 đóng form và làm mới danh sách, tự về trang hợp lệ
nếu xóa dòng cuối. Lỗi 409 giữ form và hiện hướng dẫn khóa tài khoản có dữ liệu
nghiệp vụ liên quan. Người thao tác không có nút chỉnh sửa/xóa chính mình.

Dropdown trạng thái dựa trên emailVerifiedAt từ DTO quản trị: user chưa xác thực
chỉ chuyển pending ↔ locked; user đã xác thực chuyển active ↔ locked. Form không
cho chọn active khi user chưa xác thực dù hiện đang locked. Backend vẫn kiểm
tra lại trạng thái mới nhất. Nếu user xác thực email lúc locked, tải lại danh
sách để nhận tình trạng xác thực mới trước khi mở về active.

Bảng nằm riêng trong feature này để không thay module DataTable task 6.2. Form
đọc GET `/cinemas?pageSize=100` và các trang tiếp theo. Lỗi không tự sinh rạp giả.
Nếu Catalog chưa mount ở dev, có thể bật fixture có cảnh báo bằng:

```powershell
$env:VITE_ADMIN_CINEMAS_MOCK='1'
npm.cmd run dev:web
```

Chỉ danh sách rạp dùng fixture; users API và guard vẫn thật. Build production
không dùng fixture dù flag được đặt. Khi nối API thật phải tắt flag và dùng UUID
rạp thật; fixture không bảo đảm trùng dữ liệu DB.

Test: `npm.cmd test --workspace=apps/web -- admin-users-page users-api users-filters admin-access`.
