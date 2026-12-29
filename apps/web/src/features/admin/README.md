# Khung quản trị — task 6.1

`AdminLayout` dùng `RequireRole` chặn toàn nhánh `/admin` trước khi render header,
sidebar hoặc trang 404. Chờ khôi phục phiên và GET `/users/me`; hồ sơ lỗi có nút
thử lại, guest được chuyển đến login với đường dẫn quay lại an toàn. Không đọc
vai trò từ URL hay localStorage.

`admin-navigation.js` là cấu hình chung cho sidebar và guard từng trang, gồm cả
route phòng không có trên sidebar. Staff chỉ thấy soát vé; manager thấy tổng quan,
suất chiếu, đặt chỗ và soát vé; admin có tất cả mục. Chỉ các trang được quyền mới
render nội dung. Backend vẫn phải xác thực và phân quyền từng API.

Header dùng AccountNavigation và authApi.logout của task 5.7; giữ logo/theme
theo giao diện đang chọn. RequireCustomer tái sử dụng RequireRole.

Kiểm thử: `npm.cmd test --workspace=apps/web -- admin-access router account-pages`.
