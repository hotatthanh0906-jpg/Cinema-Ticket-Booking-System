# Mảng 2 – Phim, rạp, suất chiếu (40 giờ)

Người phụ trách: **HDA** (nhóm xác nhận ngày 29/12/2026). Trạng thái task: xem [task-board](../task-board.md); trạng thái source/PR: xem [project-status](../project-status.md).

## Mục tiêu

Dữ liệu nền của hệ thống: cụm rạp, phòng và sơ đồ ghế, phim, suất chiếu, bảng giá, combo; khách tìm phim và lịch chiếu dễ dàng; admin và manager quản trị được tất cả. Mảng 3 đặt vé dựa trên dữ liệu này.

## Task

BE: 2.1, 2.2, 2.3, 2.4, 2.5, 2.6, 2.7. FE: 5.3, 6.2, 6.3, 6.4. Test và báo cáo: 7.2, 8.2. Chi tiết và tuần dự kiến: `docs/ai/task-board.md`.

## Đọc trước

- `docs/spec/02-business-rules.md`: mục 1, 3 (suất chiếu), 4 (sơ đồ ghế), 6 (giá).
- `docs/spec/03-api-contract.md`: mục 3 (danh mục và lịch chiếu).
- `docs/spec/04-database.md`: nhóm bảng Danh mục, mục 1 (extension), mục 6 (hiệu năng).
- `docs/spec/05-env-and-seed.md`: mục 5 (dữ liệu mẫu).
- `docs/ai/interfaces.md`: các dòng chủ sở hữu "Mảng 2".

## Bạn sở hữu

- Endpoint: `/genres`, `/movies`, `/search/suggestions`, `/cinemas`, `/rooms`, `/showtimes` (trừ `/showtimes/:id/seats`, `/showtimes/:id/holds`, `/showtimes/:id/attendees`), `/price-rules`, `/combos`, và trang SSR `/share/movies/:id`.
- Bảng: `cinemas`, `rooms`, `seats`, `genres`, `movies`, `movie_genres`, `showtimes`, `price_rules`, `combos`.
- Module dùng chéo: `pricing.service` và `showtime.service`.
- Front-end: `components/data-table`, trang khách (trang chủ, danh sách phim, chi tiết phim, lịch chiếu), trang admin cụm rạp, phòng, phim, suất chiếu, giá, combo.
- Migration `001_cinemas` và `003_catalog`; seed `seeds/01_catalog.js` (cụm rạp, phòng, ghế, phim, suất chiếu, giá, combo theo `05-env-and-seed.md`). Seed danh mục chạy **trước** seed người dùng, nên `showtimes.created_by` để NULL.

## Phụ thuộc

- Ngày 1: viết migration `001_cinemas` để mảng 1 tham chiếu `users.cinema_id`. `003_catalog` viết sau `002_users` của mảng 1 vì `showtimes.created_by` tham chiếu `users`. Knex và script migrate, seed do mảng 4 cài đặt (task 0.2).
- Cần từ mảng 1: `authenticate`, `authorize`, `scopeToCinema`, `validate`, `lib/api.js`, `lib/format.js`, `RequireRole`. Chưa có thì dùng stub theo `interfaces.md`.
- Cấp cho mảng 3: schema, migration và seed ngay trong 2 ngày đầu (suất chiếu và ghế thật), `getPriceMap`, `getShowtimeForSale` (tuần 1–2). Cấp cho mảng 4: danh sách suất theo rạp cho báo cáo (thông qua bảng, không qua API).

## Thứ tự gợi ý

1. Ngày 1–2: migration cinemas, rooms, seats, movies, showtimes (task 2.1) và seed để cả nhóm có dữ liệu.
2. Tuần 1: 2.2, 2.3, 5.3 (dùng dữ liệu giả nếu API chưa có).
3. Tuần 2: 2.4, 2.5, 2.6, 6.2, 6.3.
4. Tuần 3: 6.4, 2.7, test tích hợp, `EXPLAIN ANALYZE`, báo cáo (ERD, sơ đồ kiến trúc).

## Tiêu chí hoàn thành

- `docker compose up` có sẵn 2 cụm rạp, 6 phòng, 12 phim, suất chiếu 7 ngày tới, bảng giá, combo.
- Khách lọc được theo rạp, ngày, định dạng, khung giờ; autocomplete tìm không dấu, trả tối đa 8 kết quả.
- Không tạo được hai suất chồng giờ cùng phòng (cả ở tầng ứng dụng lẫn ràng buộc CSDL); chỉ `draft` mới sửa hoặc xóa được; chuyển trạng thái sai thứ tự trả 409.
- Manager chỉ thao tác được suất của rạp mình; admin quản lý toàn bộ.
- Các danh sách phân trang (`pageSize` ≤ 100), sắp xếp theo cột cho phép, có chỉ mục.
- Trang `/share/movies/:id` render phía server và escape dữ liệu.
- OpenAPI và README module catalog được cập nhật.

## Test cần viết

- Unit: `getPriceMap` (ưu tiên quy tắc theo rạp, ngày thường và cuối tuần, định dạng), chuẩn hóa chuỗi tìm kiếm không dấu, tính `endsAt` và `blockedUntil`, kiểm tra chuyển trạng thái suất chiếu; mỗi module ≥ 8 case.
- Tích hợp: CRUD mỗi tài nguyên (thành công và lỗi); `SHOWTIME_OVERLAP`; phân quyền manager rạp A với dữ liệu rạp B; lọc và phân trang; trang SSR escape `<script>`.
- Component: DataTable (đổi trang, sắp xếp, lọc).

## Lỗi dễ mắc

- Tính "ngày" theo UTC thay vì giờ Việt Nam khi lọc `date`.
- Trả cả suất `draft` cho khách, hoặc quên lọc theo trạng thái.
- Ràng buộc `EXCLUDE` dùng biểu thức không bất biến; dùng cột `blocked_until` đã lưu sẵn như trong `04-database.md`.
- Sắp xếp theo cột lấy thẳng từ query.
- Xóa phim, phòng, ghế đang có suất chiếu hoặc vé.
- N+1 khi lấy thể loại cho danh sách phim.

## Prompt khởi động mẫu

```text
Đọc AGENTS.md, docs/ai/slices/slice-2-catalog.md và docs/ai/interfaces.md.
Tôi làm mảng 2, task 2.4: CRUD suất chiếu, vòng đời trạng thái, chống trùng lịch phòng.
Tóm tắt phạm vi và nêu kế hoạch (file, schema zod, các case lỗi, test). Chưa viết code.
```
