# Bàn giao task 5.2 — lớp API và quản lý phiên

> Tài liệu bàn giao theo mốc PR và kết quả ghi bên dưới. Các số test, trạng thái deploy và ghi chú chưa tích hợp là lịch sử của mốc đó; trạng thái hiện tại xem [project-status](../../../docs/ai/project-status.md).


## Phạm vi

Mảng 1: `apiFetch`, `ApiError`, access token trong bộ nhớ, guest token trong
sessionStorage, tự refresh một lần, TanStack Query và khôi phục phiên khi khởi động.
Đã bổ sung điều phối refresh và thao tác thay đổi cookie giữa các tab cùng origin.
Không đổi hợp đồng API, schema DB hay module backend. Không thêm dependency cho
browser smoke test; dùng Chromium DevTools Protocol và các module có sẵn của Node.

## Kiểm tra tự động

- [x] Unit/component: 248 test web, 24 file trên nền main hiện tại, gồm các test
      giữ `seatId` trong lỗi 409/422, lọc sai kiểu và vòng đời guest qua login/logout.
- [x] HTTP giữ envelope, lỗi chuẩn hóa, token/header và body JSON.
- [x] Gộp refresh trong tab và giữa các bộ điều phối; request chỉ tự thử lại một lần.
- [x] Đăng nhập/đăng xuất/đổi mật khẩu/đặt lại mật khẩu tuần tự với refresh.
- [x] Token được áp dụng trước khi nhả khóa; response muộn không thay phiên mới.
- [x] Hủy một request không hủy refresh chung; timeout chặn cả fetch và đọc body treo.
- [x] Đổi phiên dọn cache; refresh trong phiên giữ cache.
- [x] Storage bị chặn hoặc hết quota trả lỗi đã chuẩn hóa; channel/listener được đóng.
- [x] Thiếu tính năng trình duyệt dùng fallback trong tab, giới hạn được ghi ở README.
- [x] Build production thành công.
- [x] Lint repository và `git diff --check` sạch.
- [x] Sau khi đồng bộ main và sửa review PR #13: 761 test pass với Vitest 5.1.2
      trên toàn bộ workspace, gồm 248 test web và 513 test ngoài web. Có chạy các test
      PostgreSQL migration/repository trong database test riêng bằng cluster tạm;
      không loại test tích hợp DB. Các biến môi trường test chỉ được đặt trong
      process bằng giá trị giả. Coverage dòng API đạt 98,37% cục bộ.

Browser smoke thực hiện trong profile tạm với API giả, cùng origin:

1. Hai tab thực sự cùng refresh chỉ tạo một yêu cầu HTTP.
2. Cookie giả thực sự có HttpOnly, Secure, SameSite=Strict và Path=/api/v1/auth.
3. Đổi tài khoản xóa token/cache tài khoản cũ ở cả hai tab.
4. Token hết hạn tạo một refresh rồi thử lại request ban đầu đúng một lần.
5. Đăng xuất loại response hồ sơ đang chờ của phiên cũ.
6. Access token không xuất hiện trong Web Storage; logout xóa cookie refresh.
7. Đóng runtime hai lần an toàn trong cả hai tab.
8. Thiếu Web Locks vẫn gộp refresh trong một tab.
9. Storage bị chặn trả ApiError, không lộ chi tiết lỗi trình duyệt.
10. Dark mode, màu chữ, font cục bộ, logo và chữ số tabular ở 360/768/1280px.
11. Bấm logo khách hàng trở về trang chủ.
12. Layout quản trị không tràn ngang ở ba kích thước và logo dẫn về trang chủ.

Lệnh chạy từ thư mục gốc:

```powershell
npm.cmd run lint
npm.cmd test --workspace=apps/web
npm.cmd run build --workspace=apps/web
npm.cmd run test:browser --workspace=apps/web
git diff --check
```

Script browser tự dựng Vite trên cổng trống và đóng server/trình duyệt sau khi chạy.
Không cần mở server dev riêng; không dùng profile Edge hiện có của người dùng.

## Người thực hiện kiểm tra cuối

- [ ] Chạy `npm.cmd run dev:web`, mở URL Local do Vite in ra.
- [ ] Nếu backend chưa có refresh, xác nhận thông báo khôi phục phiên thất bại có
      nút Thử lại và vẫn mở được các trang công khai.
- [ ] Kiểm tra điều hướng, trang không tồn tại và nút quay lại của trình duyệt.
- [ ] Kiểm tra layout 360×800, 768×1024, 1280×800 và thao tác bàn phím sau khi sửa UI.
- [ ] Xem diff và sửa giao diện theo yêu cầu trước khi commit.

## Phần kiểm chứng còn chờ tích hợp

- [ ] Cấu hình Docker Compose thực tế cho toàn bộ luồng tài khoản.
- [ ] Cookie qua proxy cùng origin trong Docker/triển khai.
- [ ] Backend task 1.3/1.4: rotation, refresh reuse, logout, đổi/quên mật khẩu.
- [ ] Luồng tài khoản thật, quyền và route guard khi các task tương ứng hoàn thành.

Test FE dùng API giả, không thay thế kiểm thử tài khoản thật, gửi email hay E2E
nghiệp vụ. Các test PostgreSQL từ main đã chạy trong lần kiểm tra toàn workspace
nhưng không chứng minh luồng FE đã tích hợp backend. Không reset dữ liệu dev hay
cloud để kiểm tra task FE.

## Trình tự PR

Task 5.2 nằm trên `feature/5.2-api-client`, đã đồng bộ main sau khi PR 5.1 (#12)
merge. PR #13 dùng đích `main`; chỉ review phần lớp API và quản lý phiên của 5.2.
Giữ một khối `test` trong Vite, môi trường jsdom tùy chỉnh, jest-dom/cleanup và
tài liệu token màu từ 5.1; dependency Geist không dùng đã được bỏ.

CI dùng Node.js 22 và PostgreSQL 17. Kết quả trên commit cuối, bao gồm job Docker,
được ghi trong mô tả PR #13 trước khi merge; browser smoke chạy cục bộ trên Edge.
File kế hoạch cá nhân của người dùng ở root được giữ nguyên, không đưa vào commit.
