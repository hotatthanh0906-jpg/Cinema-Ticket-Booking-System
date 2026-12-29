# Bảng task

Phân công được nhóm xác nhận ngày 29/12/2026: PHTA (mảng 1), HDA (mảng 2), HQK (mảng 3), HTT (mảng 4). Cột "Trạng thái" chuyển sang **Xong** theo xác nhận của nhóm. Trạng thái merge, PR còn mở và bằng chứng kiểm chứng ghi riêng trong [project-status.md](./project-status.md). Giờ là ước lượng gồm viết code, tự test và review PR. Tổng 158 giờ cộng 2 giờ dự phòng.

Tuần là tuần dự kiến hoàn thành (1, 2 hoặc 3). Mã task dùng trong tên nhánh, commit và PR.

| Mã | Task | Mảng | Loại | Giờ | Tuần | Người làm | Trạng thái |
| --- | --- | --- | --- | --- | --- | --- | --- |
| 0.1 | Khởi tạo monorepo, eslint/prettier, .env.example, quy ước nhánh và PR | 4 | Hạ tầng | 2 | 1 | HTT | Xong |
| 0.2 | Docker Compose (3 service, PostgreSQL, Mailpit), health check; cài PostgreSQL (script khởi tạo, extension, role) và Knex (knexfile, db module, script migrate, rollback, seed, CSDL test); tự migrate và seed | 4 | Hạ tầng | 4 | 1 | HTT | Xong |
| 0.3 | CI GitHub Actions: lint, test, npm audit, kiểm tra OpenAPI | 4 | Hạ tầng | 3 | 1 | HTT | Xong |
| 0.4 | Deploy bản khung lên cloud (Vercel + Render gói free), URL Swagger UI | 4 | Hạ tầng | 3 | 1 | HTT | Xong |
| 1.1 | Schema và migration users, user_tokens, refresh_tokens | 1 | BE | 2 | 1 | PHTA | Xong |
| 1.2 | Đăng ký, xác thực email, đăng nhập, access token JWT; khung AppError, validate, error handler | 1 | BE | 4 | 1 | PHTA | Xong |
| 1.3 | Refresh token: băm, cookie, xoay vòng, phát hiện dùng lại | 1 | BE | 4 | 2 | PHTA | Xong |
| 1.4 | Đổi/quên mật khẩu, khóa tài khoản, đăng xuất | 1 | BE | 2 | 2 | PHTA | Xong |
| 1.5 | Middleware authorize, scopeToCinema, kiểm tra quyền sở hữu | 1 | BE | 3 | 2 | PHTA | Xong |
| 1.6 | helmet, CORS, kiểm tra Origin, rate limit đăng nhập | 1 | BE | 1 | 2 | PHTA | Xong |
| 2.1 | Schema, migration, seed danh mục (cinemas, rooms, seats, genres, movies, showtimes, price_rules, combos) | 2 | BE | 2 | 1 | HDA | Xong |
| 2.2 | CRUD cụm rạp, phòng chiếu, sơ đồ ghế | 2 | BE | 3 | 1 | HDA | Xong |
| 2.3 | CRUD phim, thể loại | 2 | BE | 2 | 1 | HDA | Xong |
| 2.4 | CRUD suất chiếu, vòng đời trạng thái, chống trùng lịch phòng | 2 | BE | 3 | 2 | HDA | Xong |
| 2.5 | Bảng giá và combo | 2 | BE | 1 | 2 | HDA | Xong |
| 2.6 | API tìm kiếm, autocomplete, lọc suất chiếu, phân trang | 2 | BE | 3 | 2 | HDA | Xong |
| 2.7 | Trang chia sẻ phim SSR | 2 | BE | 2 | 3 | HDA | Xong |
| 3.1 | Schema và migration seat_holds, bookings, booking_seats, booking_combos, tickets, booking_payments | 3 | BE | 2 | 1 | HQK | Xong |
| 3.2 | API trạng thái ghế theo suất chiếu | 3 | BE | 2 | 1 | HQK | Xong |
| 3.3 | Giữ ghế có thời hạn, xung đột 409, giải phóng ghế hết hạn | 3 | BE | 5 | 2 | HQK | Xong |
| 3.4 | Hàm thuần khiết: quy tắc ghế lẻ, ghế đôi, tính giá (kèm unit test) | 3 | BE | 3 | 1 | HQK | Xong |
| 3.5 | Tạo đặt chỗ (customer và guest), mã đặt chỗ, DTO che thông tin | 3 | BE | 4 | 2 | HQK | Xong |
| 3.6 | Tra cứu bằng mã, hủy vé theo chính sách | 3 | BE | 2 | 3 | HQK | Xong |
| 3.7 | Check-in cho staff, danh sách khán giả | 4 | BE | 2 | 3 | HTT | Xong |
| 3.8 | API báo cáo: doanh thu, số vé, tỉ lệ lấp đầy | 4 | BE | 2 | 3 | HTT | Xong |
| 4.1 | Payment service: giao dịch giả lập, DB riêng | 4 | BE | 3 | 2 | HTT | Xong |
| 4.2 | Webhook ký HMAC, timestamp, event id, chống phát lại | 4 | BE | 3 | 2 | HTT | Xong |
| 4.3 | API key và token dịch vụ Ed25519 | 4 | BE | 3 | 2 | HTT | Xong |
| 4.4 | Notification service: email xác thực, email vé có QR | 4 | BE | 3 | 3 | HTT | Xong |
| 4.5 | Timeout, retry giữa service, request-id, log pino | 4 | BE | 2 | 2 | HTT | Xong |
| 5.1 | Khung app: Vite, Tailwind, shadcn/ui, Router, layout responsive, lib/format | 1 | FE | 4 | 1 | PHTA | Xong |
| 5.2 | Lớp gọi API, TanStack Query, xử lý lỗi, token trong bộ nhớ và tự refresh | 1 | FE | 4 | 1 | PHTA | Xong |
| 5.3 | Trang chủ, danh sách phim, chi tiết phim, lịch chiếu, bộ lọc, autocomplete | 2 | FE | 5 | 1 | HDA | Xong |
| 5.4 | SeatMap, đồng bộ trạng thái ghế bằng polling | 3 | FE | 6 | 1 | HQK | Xong |
| 5.5a | Bước thanh toán (gọi Payment qua Core) và trang vé QR | 4 | FE | 3 | 2 | HTT | Xong |
| 5.5b | BookingProvider (Context + useReducer), chọn bắp nước, form thông tin, đếm ngược giữ ghế | 3 | FE | 5 | 2 | HQK | Xong |
| 5.6 | Guest checkout, tra cứu và hủy vé bằng mã | 3 | FE | 3 | 3 | HQK | Xong |
| 5.7 | Đăng ký, đăng nhập, xác thực email, hồ sơ, lịch sử đặt vé | 1 | FE | 4 | 2 | PHTA | Xong |
| 6.1 | Layout admin, route guard theo vai trò | 1 | FE | 3 | 3 | PHTA | Xong |
| 6.2 | DataTable dùng chung | 2 | FE | 3 | 2 | HDA | Xong |
| 6.3 | CRUD cụm rạp, phòng chiếu, trình chỉnh sơ đồ ghế | 2 | FE | 5 | 2 | HDA | Xong |
| 6.4 | CRUD phim, suất chiếu, bảng giá, combo | 2 | FE | 5 | 3 | HDA | Xong |
| 6.5a | Quản lý người dùng (admin) | 1 | FE | 1 | 3 | PHTA | Xong |
| 6.5b | Quản lý đặt chỗ (admin, manager) | 3 | FE | 1 | 3 | HQK | Xong |
| 6.5c | Màn hình soát vé cho staff | 4 | FE | 1 | 3 | HTT | Xong |
| 6.6 | Dashboard báo cáo với Recharts | 4 | FE | 3 | 3 | HTT | Xong |
| 7.1 | Rà soát unit test các hàm thuần khiết | 1 | Test | 3 | 3 | PHTA | Xong |
| 7.2 | Rà soát test tích hợp API, coverage services/api >= 60% | 2 | Test | 3 | 3 | HDA | Xong |
| 7.3 | Rà soát component test (form, SeatMap, DataTable) | 4 | Test | 2 | 3 | HTT | Xong |
| 7.4 | E2E Playwright cho 5 luồng nghiệp vụ | 3 | Test | 2 | 3 | HQK | Xong |
| 7.5 | Chạy danh sách kiểm thử bảo mật và ghi kết quả | 1 | Test | 2 | 3 | PHTA | Xong |
| 8.1 | Khung báo cáo, user story, use case | 1 | Báo cáo | 2 | 3 | PHTA | Xong |
| 8.2 | Sơ đồ kiến trúc, ERD, cây route, sơ đồ component, luồng Flux | 2 | Báo cáo | 3 | 3 | HDA | Xong |
| 8.3 | Số liệu hiệu năng, kết quả bảo mật và test | 3 | Báo cáo | 2 | 3 | HQK | Xong |
| 8.4 | README từng service, tài khoản demo, ghép báo cáo PDF, quay video demo | 3 | Báo cáo | 3 | 3 | HQK | Xong |

## Tổng giờ theo mảng (chưa gồm dự phòng)

| Mảng | Nội dung | Giờ |
| --- | --- | --- |
| 1 | Tài khoản, phân quyền, khung ứng dụng | 39 |
| 2 | Phim, rạp, suất chiếu | 40 |
| 3 | Chọn ghế và đặt vé | 40 |
| 4 | Thanh toán, vé, soát vé, báo cáo, hạ tầng | 39 |
