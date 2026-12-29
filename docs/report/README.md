# Khung báo cáo đồ án — task 8.1

**Cinema Ticket Booking System** — đồ án nhóm 4 sinh viên. Đây là khung nội dung để nhóm ghép báo cáo PDF; không phải bản PDF cuối cùng hoặc bằng chứng mọi chức năng đã được nghiệm thu.

Nguồn yêu cầu: [đề bài, mục 4.1](../spec/00-assignment.md), [đặc tả](../spec/README.md), [bảng task](../ai/task-board.md). Trạng thái source/PR và giới hạn kiểm chứng nằm trong [project-status.md](../ai/project-status.md), được đối chiếu ngày 29/12/2026.

## 1. Thông tin bìa và nhóm thực hiện

| Trường | Nội dung cần có |
| --- | --- |
| Tên đề tài | Cinema Ticket Booking System — Hệ thống đặt vé xem phim trực tuyến |
| Học phần / lớp / giảng viên | Nhóm điền theo thông tin chính thức của học phần |
| Nhóm / thành viên / MSSV | Điền theo xác nhận của nhóm; không suy ra MSSV hoặc họ tên từ tài khoản Git |
| Thời gian thực hiện | 3 tuần; ghi khoảng ngày thực tế khi chốt báo cáo |
| Repo và bản triển khai | Liên kết repo/SPA/Swagger theo README; kiểm tra truy cập trước khi nộp |

| Mảng | Người phụ trách | Nội dung chính |
| --- | --- | --- |
| 1 | PHTA | Tài khoản, phân quyền, khung SPA, quản lý người dùng, rà soát test/bảo mật, khung báo cáo |
| 2 | HDA | Phim/rạp/suất chiếu, giá/combo, tìm kiếm/SSR, giao diện catalog/quản trị và sơ đồ hệ thống |
| 3 | HQK | Giữ ghế/booking/guest, SeatMap/checkout, E2E, số liệu và ghép báo cáo/demo |
| 4 | HTT | Hạ tầng, Payment/Notification, S2S, check-in, báo cáo và giao diện vận hành |

Tên viết tắt và phân công được nhóm xác nhận ngày 29/12/2026. Bảng task dùng trạng thái “Xong” theo xác nhận này; các mốc merge/kiểm chứng ghi riêng trong project-status. Khi làm bìa PDF, nhóm bổ sung họ tên đầy đủ và MSSV. Mức đóng góp cá nhân đối chiếu commit/PR và công việc thực tế.

## 2. Mục lục nội dung dự kiến

| Chương | Nội dung cần viết | Nguồn và người tổng hợp |
| --- | --- | --- |
| 1. Giới thiệu | Bài toán đặt vé chuỗi rạp, mục tiêu, phạm vi, 5 vai trò, giới hạn thanh toán giả lập | Mảng 1; [đề bài](../spec/00-assignment.md) |
| 2. Phân tích yêu cầu | User story, tiêu chí chấp nhận, use case chính, yêu cầu phi chức năng | Mảng 1 điều phối; [user story](./8.1-user-stories.md), [use case](./8.1-use-cases.md) |
| 3. Kiến trúc hệ thống | SOA, ba service, ranh giới dữ liệu, CSR/SSR và proxy cùng origin | Mảng 2; [8.2/01-architecture.md](./8.2/01-architecture.md) |
| 4. Thiết kế API và CSDL | Chuẩn REST, ví dụ OpenAPI, ERD, ràng buộc/chỉ mục, migration/seed | Mảng 2 và các chủ module; [ERD](./8.2/02-erd.md), [API](../spec/03-api-contract.md), [DB](../spec/04-database.md) |
| 5. Kiến trúc front-end | Route/lazy/layout, component, server state/URL state/Context/useReducer | Mảng 2; [route](./8.2/03-routes.md), [component](./8.2/04-components.md), [Flux](./8.2/05-flux.md) |
| 6. Chức năng và giao diện | Luồng customer/guest, quản trị/vận hành, ảnh desktop/mobile, trạng thái tải/rỗng/lỗi | Mỗi mảng viết phần mình; ảnh hiện có trong `docs/screenshots/` |
| 7. Bảo mật và kiểm thử | JWT/refresh, role/scope/owner, input/DTO/log, S2S; unit/integration/component/E2E và coverage | Mảng 1 điều phối; [7.1](../ai/7.1-unit-test-review.md), [7.2](../ai/7.2-api-coverage.md), [7.3](../ai/7.3-component-test-review.md), [7.5](../ai/7.5-security-results.md) |
| 8. Hiệu năng và triển khai | EXPLAIN ANALYZE, bundle/Lighthouse, CSR so với SSR, Docker/CI/cloud | Mảng 3 + 4; [8.3-metrics.md](./8.3-metrics.md), README và cấu hình triển khai |
| 9. Quy trình và kết luận | Phân công, commit/PR thực tế, khó khăn, bài học, hạn chế và hướng phát triển | Mảng 3 ghép; cả nhóm xác nhận nội dung cá nhân |
| Phụ lục | URL/tài khoản demo được phép chia sẻ, lệnh chạy/test, ảnh bổ sung, liên kết video ≤ 15 phút | Mảng 3 tổng hợp; không đưa mật khẩu thật, khóa hoặc token vào báo cáo |

## 3. Tóm tắt đề tài dùng cho phần mở đầu

Hệ thống hỗ trợ một chuỗi rạp tại Việt Nam quản lý phim, phòng, suất chiếu và bán vé trực tuyến. Khách vãng lai hoặc customer có thể tìm suất, chọn ghế, giữ ghế có thời hạn, chọn bắp nước, thanh toán giả lập và nhận vé QR qua email. Manager vận hành dữ liệu trong phạm vi rạp được phân công; staff soát vé; admin quản trị toàn hệ thống theo ma trận quyền.

Ứng dụng gồm SPA React và ba service Express: Core API, Payment và Notification. Front-end gọi Core qua đường dẫn tương đối; Core tính giá và xử lý trạng thái đặt chỗ. Payment thông báo kết quả qua webhook đã xác thực; Notification gửi email và QR. Dữ liệu của từng service được cô lập theo thiết kế. Giờ hiển thị theo Việt Nam và tiền là số nguyên VND.

Phạm vi bắt buộc không gồm cổng thanh toán thật, WebSocket, đăng nhập Google hoặc chatbot. Nếu nhóm trình bày phần mở rộng, phải ghi rõ đó là kế hoạch hay đã có code và bằng chứng chạy thực tế.

## 4. Bằng chứng phải gắn với mỗi chương

- Ghi ngày, SHA nguồn, runtime, dữ liệu và lệnh cho mỗi bảng test/coverage/hiệu năng. Không lấy số của nhiều nền code rồi gọi là một lần kiểm thử.
- Ảnh giao diện ghi vai trò, route, kích thước màn hình và chức năng; tránh ảnh chứa token, email cá nhân thật hoặc dữ liệu bí mật.
- Mô tả đúng phần đã chạy qua UI/API. E2E có bước dùng API hoặc dịch chuyển thời gian trong DB test phải được ghi rõ như [e2e/README.md](../../e2e/README.md).
- Phân biệt source đã merge, PR chờ review, cấu hình deploy và kiểm chứng cloud. Không ghi “hoàn thành toàn bộ” chỉ vì unit test pass.
- Kết quả bảo mật là kiểm tra hành vi ứng dụng và cách tích hợp thư viện; không suy diễn thành chứng minh an toàn toán học của thuật toán.

## 5. Checklist trước khi xuất PDF và quay demo

- [ ] Họ tên/MSSV, lớp, giảng viên, nhóm và khoảng thời gian được xác nhận.
- [ ] Các chương đã được mỗi thành viên rà lại; sơ đồ và API khớp nguồn đã chọn.
- [ ] Merge các PR được nhóm duyệt; chạy lại seed/test/build trên nền demo.
- [ ] Cập nhật ảnh desktop/mobile và các số liệu chưa có bằng chứng trên nền cuối.
- [ ] Thử đủ 5 luồng trong [use case](./8.1-use-cases.md), kiểm tra email/QR và phạm vi quyền.
- [ ] Ghi các lỗi/hạn chế còn lại, không xóa khỏi báo cáo chỉ để đánh dấu đạt.
- [ ] Xuất PDF, kiểm tra mục lục/liên kết/ảnh và ghi đường dẫn bản nộp.
- [ ] Ghi liên kết video demo tối đa 15 phút và kiểm tra quyền truy cập.

Các ô trên là checklist nghiệm thu, không phải kết quả đã thực hiện. Tài liệu này không tự tạo file PDF hoặc video.
