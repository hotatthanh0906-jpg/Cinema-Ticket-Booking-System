# Catalog · Mảng 2

Catalog quản lý phim, thể loại, cụm rạp, phòng, ghế, suất chiếu, giá vé và combo.
Task 2.1 gồm migration, seed danh mục và các hàm tính giá, chuẩn hóa từ khóa, tính giờ kết thúc suất chiếu.

## Tính giá và tìm kiếm

[`getPriceMap({ cinemaId, format, startsAt })`](./pricing.service.js) trả về giá từng loại ghế theo [giao diện dùng chung](../../../../../docs/ai/interfaces.md).

- Truyền `startsAt` dạng `Date` hoặc chuỗi ISO 8601 có `Z` hay độ lệch múi giờ. Theo giờ `Asia/Ho_Chi_Minh`, thứ Hai đến thứ Năm là ngày thường, thứ Sáu đến Chủ nhật là cuối tuần.
- Với mỗi loại ghế, hàm ưu tiên giá riêng của cụm rạp cho đúng định dạng và nhóm ngày. Nếu thiếu, hàm dùng giá mặc định (`cinema_id IS NULL`). UUID của cùng một rạp luôn khớp dù viết hoa hay thường.
- Giá phải là số nguyên dương VND. Nếu bất kỳ loại ghế nào thiếu giá hoặc có giá không hợp lệ, hàm ném `AppError` với mã `409 INVALID_STATE` để chặn mở bán.

Ví dụ, với suất 2D ngày thường tại Cinema Cầu Giấy, chỉ ghế thường có giá riêng. Kết quả là `{ standard: 75000, vip: 100000, couple: 190000 }`.

[`normalizeSearch(text)`](./normalize-search.js) chuyển chữ thường, bỏ dấu, đổi `đ` thành `d` và chuẩn hóa khoảng trắng. Dùng cùng hàm khi ghi `movies.title_search` và khi xử lý từ khóa. Ví dụ, `"  Đất   Rừng Phương Nam "` thành `"dat rung phuong nam"`.

## Dữ liệu

Chạy [`001_cinemas`](../../../migrations/001_cinemas.js) để tạo `cinemas`, sau đó `002_users` của mảng 1, rồi [`003_catalog`](../../../migrations/003_catalog.js). Thứ tự này đảm bảo khóa ngoại `showtimes.created_by` tham chiếu được tới `users`.

| Nhóm | Bảng do `003_catalog` tạo |
| --- | --- |
| Phòng và lịch chiếu | `rooms`, `seats`, `showtimes` |
| Phim và thể loại | `movies`, `genres`, `movie_genres` |
| Giá vé và bắp nước | `price_rules`, `combos` |

Trên CSDL trống, [`01_catalog.js`](../../../seeds/01_catalog.js) tạo Cinema Quận 1 và Cinema Cầu Giấy trước khi `02_users` gán nhân viên và quản lý cho từng rạp. Mỗi rạp có hai phòng 75 ghế và một phòng IMAX 114 ghế, tổng cộng 528 ghế. Mỗi ghế đôi chiếm hai ô và có một số ghế duy nhất.

Seed chỉ tạo sơ đồ cho phòng mẫu chưa có ghế. Theo [quy ước đánh số](../../../../../docs/spec/05-env-and-seed.md), số ghế là cột bắt đầu, tính từ 1. Ghế đôi bắt đầu ở H1, H3, H5, H7, H9 trong Phòng 1 và 2, hoặc J1, J3, J5, J7, J9, J11 trong phòng IMAX.

Khi chạy lại, seed giữ nguyên ID, trạng thái phòng và sơ đồ đã có, kể cả sơ đồ chưa đầy đủ. Phòng đã dùng cách đánh số ghế đôi cũ (H1, H2, H3…) sẽ không tự đổi số. Cần kiểm tra các phòng này trước khi hiển thị trên SeatMap vì các ghế có thể chồng lên nhau.

Seed cũng tạo 12 phim, 8 thể loại, 18 quy tắc giá mặc định, giá riêng 75.000 ₫ tại Cinema Cầu Giấy và 4 combo. Khi chạy lại, `price_rules` chỉ bổ sung các quy tắc còn thiếu và giữ nguyên mức giá đã chỉnh cho cả giá mặc định lẫn giá riêng của cụm rạp.

Mỗi combo mẫu mới dùng một UUID v4 cố định nên khi chạy lại, seed bỏ qua nếu trùng `id` hoặc đã có bản ghi trùng tên — không sửa, xóa hay nhân bản combo dù quản trị viên đổi tên, tắt trạng thái hay chỉnh giá, mô tả, ảnh. Nếu có một hoặc nhiều bản ghi trùng tên combo mẫu, seed giữ nguyên tất cả và không báo lỗi. Hạn chế với dữ liệu cũ: combo mẫu tạo từ bản seed trước dùng UUID ngẫu nhiên chỉ được nhận diện theo tên, nên nếu đổi tên một combo cũ như vậy rồi chạy lại seed thì combo mẫu tương ứng sẽ được chèn lại với UUID cố định mới.

Seed dùng [cấu hình Knex chung](../../../knexfile.js). PostgreSQL lưu tên cột dạng `snake_case`. Trong JavaScript, Knex trả về `roomId`, `startsAt`, `endsAt` và `blockedUntil`. Khi chạy lại, seed dùng `roomId` và `startsAt` để nhận diện suất đã có.

Nếu nhiều bản ghi cùng khớp tên một phim mẫu, seed báo lỗi và hoàn tác toàn bộ giao dịch để tránh ghi đè nhầm dữ liệu.

### Lịch chiếu mẫu

Trên CSDL trống, mỗi phòng có 4 suất phụ đề mỗi ngày lúc 10:00, 13:30, 16:45 và 20:00 theo giờ Việt Nam. Seed bỏ qua hôm nay. Trong 504 suất có 336 suất `completed` của 14 ngày trước và 168 suất từ ngày mai đến hết ngày thứ 7. Trong 168 suất đó, 166 suất `on_sale` và 2 suất `draft` lúc 20:00 ngày thứ 7 tại Phòng 1 của mỗi rạp.

Phòng 1 chiếu 2D. Phòng 2 xen kẽ 2D và 3D. Phòng IMAX luân phiên hai phim dài nhất đang chiếu. [`getShowtimeTimes`](./showtime-times.js) cộng thời lượng phim vào giờ bắt đầu để tính `endsAt`, sau đó cộng 15 phút dọn phòng để tính `blockedUntil`.

Khi chạy lại, seed đối chiếu phòng và giờ bắt đầu, giữ ID, bỏ qua phòng ngừng hoạt động và các khung giờ trùng lịch. Seed giữ suất đã hủy, bổ sung ngày còn thiếu và không xóa lịch cũ. Suất nháp mẫu chuyển sang mở bán khi còn 1–6 ngày tới ngày chiếu. Suất mẫu đang bán hoặc đã bắt đầu trong 14 ngày trước chuyển thành `completed`. Vì lịch cũ được giữ lại, tổng số suất có thể vượt 504 khi chạy vào ngày khác.

## Endpoint dự kiến

Task 2.1 chưa cung cấp HTTP endpoint. Theo [hợp đồng API](../../../../../docs/spec/03-api-contract.md), các nhóm đường dẫn sau dùng tiền tố `/api/v1`.

| Chức năng | Đường dẫn chính |
| --- | --- |
| Phim và tìm kiếm | `/genres`, `/movies`, `/movies/:id`, `/search/suggestions` |
| Rạp và sơ đồ ghế | `/cinemas`, `/cinemas/:cinemaId/rooms`, `/rooms/:id`, `PUT /rooms/:id/seats` |
| Suất chiếu và giá | `/showtimes`, `PATCH /showtimes/:id/status`, `/price-rules`, `/combos` |

Trang chia sẻ phim `GET /share/movies/:id` nằm ngoài tiền tố này. Booking phụ trách `GET /api/v1/showtimes/:id/seats` để trả trạng thái ghế theo suất.

## Kiểm thử

Chạy các lệnh từ `services/api` sau khi cài các gói của workspace. Unit test dùng dữ liệu giả cho lớp truy vấn giá và không cần PostgreSQL.

```sh
npm exec -- vitest run tests/unit/pricing.test.js tests/unit/normalize-search.test.js tests/unit/showtime-times.test.js
```

Test tích hợp cần PostgreSQL 17 có `pg_trgm`, `btree_gist` và đủ các migration từ `001_cinemas` đến `003_catalog`, gồm `002_users` của mảng 1. Đặt `NODE_ENV=test` và `TEST_DATABASE_URL` trỏ đến CSDL riêng `cinema_core_test`. Tài khoản test cần quyền tạo schema. Dùng cùng giá trị `DB_SCHEMA` khi migrate và chạy test.

```sh
npm run migrate -- --env test
npm exec -- vitest run tests/integration/cinemas-migration.test.js tests/integration/catalog-migration.test.js tests/integration/catalog-seed.test.js
```

Test migration tạo schema riêng trong giao dịch để kiểm tra các bảng và chỉ mục. Test seed dùng bảng tạm và chạy lặp lại để đối chiếu ID, liên kết và lịch chiếu. Sau mỗi test, giao dịch được hoàn tác.

Để nạp riêng dữ liệu mẫu vào CSDL phát triển đã migrate, chạy `npm exec -- knex seed:run --specific=01_catalog.js`. Xem [quy định về môi trường và seed](../../../../../docs/spec/05-env-and-seed.md).
