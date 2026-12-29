# Trạng thái dự án và bằng chứng bàn giao

Ngày đối chiếu: **29/12/2026**. Nền `main`: `1748571`; nhánh PR #90 có bản sửa checkout tại `160836c`. Tài liệu bổ sung đã được người dùng kiểm tra và duyệt đưa lên cùng PR #90; commit bàn giao xem trong lịch sử PR.

Đây là bản đối chiếu trạng thái, không thay thế hợp đồng trong [docs/spec](../spec/README.md). Lịch sử PR được kiểm tra trên GitHub; chức năng được đối chiếu với source và kết quả kiểm thử ghi rõ bên dưới. “Đã merge” không tự chứng minh mọi luồng trên cloud hoặc sản phẩm PDF/video đã được nghiệm thu.

Phân công được người dùng xác nhận ngày 29/12/2026: **PHTA — mảng 1; HDA — mảng 2; HQK — mảng 3; HTT — mảng 4**. Cột trạng thái trong bảng task được chuyển thành **Xong** theo yêu cầu của nhóm. Các bảng bên dưới ghi riêng phần đã có trên main, PR còn mở và bằng chứng kiểm thử.

## Các thay đổi chưa có trong main

| PR | Nội dung | Trạng thái tại lần đối chiếu | Việc còn lại |
| --- | --- | --- | --- |
| [#87](https://github.com/hotatthanh0906-jpg/Cinema-Ticket-Booking-System/pull/87) | Limiter forgot-password 5 request/15 phút/IP, compression và README module | Đang mở | Review và merge; không coi limiter riêng đã có trên main |
| [#88](https://github.com/hotatthanh0906-jpg/Cinema-Ticket-Booking-System/pull/88) | Ảnh chụp và phần so sánh CSR/SSR cho báo cáo | Đang mở | Review nội dung và ghép vào báo cáo |
| [#89](https://github.com/hotatthanh0906-jpg/Cinema-Ticket-Booking-System/pull/89) | Seed `02_users.js`, giữ nguyên tài khoản cũ và cấu hình mật khẩu giả cho CI | Đang mở | Merge rồi chạy seed trên môi trường cần tài khoản demo |
| [#90](https://github.com/hotatthanh0906-jpg/Cinema-Ticket-Booking-System/pull/90) | Điền sẵn tên/email/điện thoại customer ở checkout; bổ sung tài liệu 8.1 và cập nhật trạng thái/phân công | Đang mở | Review/merge PR; tài liệu đã được người dùng duyệt đưa lên cùng nhánh |

Khi một PR được merge, cập nhật bảng này và [task-board](./task-board.md) bằng SHA/bằng chứng mới. Không tự sửa bảng để suy ra trạng thái triển khai từ trạng thái merge.

## Mảng 1 — đối chiếu đủ 14 task

| Task | Phần đã có trong main | Phần còn chờ / bằng chứng |
| --- | --- | --- |
| 1.1 | Migration `users`, `user_tokens`, `refresh_tokens`, ràng buộc role–cinema | Migration: #7; seed đủ 4 role đang chờ #89 |
| 1.2 | Đăng ký, xác thực/gửi lại email, đăng nhập, DTO, JWT và middleware lỗi | #8; composition chạy thật đã vào main qua #82 |
| 1.3 | Refresh token băm, cookie, xoay vòng, phát hiện dùng lại và thu hồi cả họ | #32; test PostgreSQL và luồng entrypoint trong `auth-entrypoint.test.js` |
| 1.4 | Quên/reset/đổi mật khẩu, khóa tạm, logout và thu hồi refresh token | #33/#82; hạn mức forgot-password riêng chờ #87 |
| 1.5 | Authenticate/optional authenticate, authorize, scope rạp và helper quyền sở hữu | #34; route booking/ghế đã nối qua `createServerApp` |
| 1.6 | Helmet, CORS, Origin refresh/logout, parser/body limit, global/login limit | #45; phần bổ sung forgot-password/compression chờ #87 |
| 5.1 | Router object/lazy, layout, theme, font và `lib/format.js` | #12/#16; source route đã có trang thật cho các phân hệ chính |
| 5.2 | `apiFetch`, Query Client, token trong bộ nhớ, bootstrap và đồng bộ refresh nhiều tab | #13; giới hạn browser fallback ghi trong README web |
| 5.7 | Trang tài khoản, hồ sơ, lịch sử gọi API thật | #46/#47; điền sẵn thông tin ở checkout có trong #90, chưa có trên main |
| 6.1 | Guard layout và từng route theo role; menu theo quyền | Đã ghép cùng #56; staff chỉ vào màn soát vé, không có quyền admin |
| 6.5a | Quản trị người dùng: danh sách, lọc, tạo staff/manager, đổi role/rạp, khóa | #56; backend chặn tự khóa/tự hạ quyền và giữ admin active cuối cùng |
| 7.1 | Rà soát unit test và báo cáo theo module | #57; số đếm trong báo cáo cũ chỉ áp dụng nền/SHA được ghi ở đó |
| 7.5 | Báo cáo bảo mật, sửa log và kiểm chứng entrypoint/authorization | #58/#82; SEC-04 còn chờ #87, kiểm chứng cloud đầy đủ vẫn cần làm riêng |
| 8.1 | Chưa có tài liệu 8.1 trên main tại lần đối chiếu | Đã bổ sung [khung báo cáo](../report/README.md), [user story](../report/8.1-user-stories.md), [use case](../report/8.1-use-cases.md) trên nhánh #90; người dùng đã kiểm tra và duyệt |

## Các mốc của ba mảng còn lại

- Mảng 2: catalog/giá/tìm kiếm/SSR, UI khách, DataTable và UI quản trị đã có trong main; sơ đồ 8.2 đã có qua #70. Tài liệu sơ đồ được cập nhật theo wiring hiện tại, không dùng các ghi chú placeholder của nền `434c1b2` làm trạng thái mới.
- Mảng 3: giữ ghế, booking/payment phía Core, tra cứu/hủy/lịch sử, SeatMap/checkout và quản trị booking đã merge. #79 đã thêm `expectedStatus` cho hủy hộ; guest cancel không đổi. E2E #85 và số liệu #86 đã merge; ảnh/CSR–SSR bổ sung chờ #88. Chưa có bằng chứng về PDF báo cáo ghép và video demo cuối cùng trong repo ở lần rà soát này.
- Mảng 4: cấu hình hạ tầng/deploy, Payment, Notification, bảo mật S2S, check-in, báo cáo và UI vận hành đã merge. Cấu hình cloud và endpoint health phải được kiểm tra ở môi trường triển khai khi nghiệm thu; không suy ra cloud đang chạy từ source.

## Kết quả kiểm chứng đã thực hiện

| Nền nguồn | Môi trường / lệnh | Kết quả và phạm vi |
| --- | --- | --- |
| #90, source `160836c` | Node 22.24.0/PostgreSQL 17 riêng, `npm test` | 3.105 test pass: web 778, API 2.055, notification 17, payment 23, shared 232; không skip |
| Cùng nền #90 | Lint, format trên nguồn LF, build production | Pass; build vẫn có cảnh báo kích thước một số chunk. Không biến cảnh báo thành số liệu Lighthouse mới |
| #89, source `ccd982b` | Seed toàn chuỗi hai lần và 13 integration test mới | 7 tài khoản active/đã xác thực, không nhân đôi và không ghi đè; server thật login/profile 200 cho cả 7. Đây là kết quả của PR chưa merge, không phải main |
| Báo cáo [7.1](./7.1-unit-test-review.md), [7.2](./7.2-api-coverage.md), [7.3](./7.3-component-test-review.md), [7.5](./7.5-security-results.md), [8.3](../report/8.3-metrics.md) | Các nền/SHA và ngày ghi riêng trong từng báo cáo | Giữ nguyên số đo lịch sử; không gộp thành một lần kiểm thử hoặc một coverage hiện tại |

Đợt chỉnh tài liệu này không đổi runtime. Ngày 29/12/2026 đã chạy lại `npm run lint` trên working tree và `npm test` trên snapshot runtime #90 trong container Node 22.24.0/PostgreSQL 17 riêng: lint pass, 3.105 test pass, không skip. SHA-256 hai file checkout/test khớp working tree. Lượt test đầu có một case `admin-access.test.jsx` không tìm thấy heading từ chối quyền; chạy riêng suite đạt 48/48 và chạy lại toàn bộ đạt 3.105/3.105 mà không đổi code. Đây là giới hạn ổn định của test cần theo dõi, không phải lỗi được sửa trong PR tài liệu.

Kiểm tra tài liệu: 28 file Markdown; 282 liên kết nội bộ trỏ tới file tồn tại; đủ 55 task, đúng người và trạng thái Xong (PHTA: 14, HDA: 13, HQK: 13, HTT: 15). Không sửa API, migration, OpenAPI hoặc dependency trong đợt này.

## Trước khi chốt báo cáo và demo

1. Dùng tên viết tắt đã xác nhận trong bảng task; bổ sung họ tên đầy đủ/MSSV trên bìa báo cáo khi nhóm cung cấp.
2. Review/merge các PR còn mở theo thứ tự nhóm thống nhất, gồm tài liệu bổ sung trên #90.
3. Sau khi #89 merge, cấu hình `SEED_DEMO_PASSWORD` và chạy seed hoặc startup có `SEED_ON_START=true`. Tài khoản đã tồn tại đang locked/chưa xác thực được giữ nguyên.
4. Môi trường local không đặt biến chung `SERVICE_TOKEN_AUDIENCE=payment`; mỗi service nhận audience riêng. `WEB_BASE_URL` phải là URL HTTP(S) hợp lệ. Không đưa giá trị bí mật vào tài liệu.
5. Nếu main thay đổi OpenAPI, sinh lại bằng `npm run openapi:generate`; không tự ghép các khối JSON bị conflict.
6. Chạy demo bằng Compose/cloud với email thực tế của môi trường demo; kiểm tra cookie/proxy, quyền theo rạp, 5 luồng nghiệp vụ và bổ sung ảnh chụp cùng ngày/SHA.
7. Ghép PDF/video và lịch sử đóng góp thực tế. Các ô còn thiếu bằng chứng trong [khung báo cáo](../report/README.md) phải được điền trước khi nộp.
