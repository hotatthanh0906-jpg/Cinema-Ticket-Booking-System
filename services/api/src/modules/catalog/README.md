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

## Phạm vi API

Task 2.2 triển khai router cho cụm rạp, phòng và sơ đồ ghế. Task 2.3 bổ sung phim và thể loại. Task 2.5 bổ sung quy tắc giá và combo. Theo [hợp đồng API](../../../../../docs/spec/03-api-contract.md), các nhóm đường dẫn sau dùng tiền tố `/api/v1`.

| Chức năng | Đường dẫn chính |
| --- | --- |
| Phim và tìm kiếm | `/genres`, `/movies`, `/movies/:id`, `/search/suggestions` |
| Rạp và sơ đồ ghế | `/cinemas`, `/cinemas/:cinemaId/rooms`, `/rooms/:id`, `PUT /rooms/:id/seats` |
| Suất chiếu và giá | `/showtimes`, `PATCH /showtimes/:id/status`, `/price-rules`, `/combos` |

Trang chia sẻ phim `GET /share/movies/:id` nằm ngoài tiền tố này. Booking phụ trách `GET /api/v1/showtimes/:id/seats` để trả trạng thái ghế theo suất.

## Cụm rạp

Các đường dẫn dưới đây dùng tiền tố `/api/v1`. Một cụm rạp trả về các trường `id`, `name`, `address`, `city` và `phone`. Dữ liệu mẫu có thể chưa có địa chỉ hoặc số điện thoại.

| Phương thức và đường dẫn | Quyền | Kết quả |
| --- | --- | --- |
| `GET /cinemas` | Công khai | 200, danh sách trong `data` và thông tin phân trang trong `meta` |
| `GET /cinemas/:id` | Công khai | 200, chi tiết một cụm rạp |
| `POST /cinemas` | Admin | 201, cụm rạp vừa tạo và header `Location` |
| `PATCH /cinemas/:id` | Admin | 200, cụm rạp sau khi cập nhật |
| `DELETE /cinemas/:id` | Admin | 204, không có nội dung |

Ví dụ, `GET /api/v1/cinemas?page=1&pageSize=20&sort=city:asc` lấy trang đầu theo thành phố. Mặc định sắp xếp theo `name:asc`, mỗi trang 20 mục, tối đa 100. Chỉ nhận `name` hoặc `city` với chiều `asc` hoặc `desc`. Nếu giá trị trùng nhau, API sắp xếp tiếp theo ID để giữ thứ tự giữa các trang.

Khi tạo, gửi `name`, `address`, `city` và có thể thêm `phone` dạng chuỗi. Khi sửa, cần gửi ít nhất một trong bốn trường này. Không gửi `id` trong body.

- Dữ liệu sai trả `422 VALIDATION_ERROR`. Cụm rạp không tồn tại trả `404 NOT_FOUND`.
- Thao tác ghi cần đăng nhập và quyền admin. Thiếu xác thực trả 401, sai vai trò trả 403.
- Tên trùng hoặc xóa rạp còn liên kết trả `409 INVALID_STATE`. PostgreSQL kiểm tra `cinemas.name` và khóa ngoại từ `rooms`, `users`, `price_rules` ngay trong câu lệnh ghi. API giữ nguyên dữ liệu liên kết.

## Phòng chiếu

| Phương thức và đường dẫn | Quyền | Kết quả |
| --- | --- | --- |
| `GET /cinemas/:cinemaId/rooms` | Manager của rạp, admin | 200, danh sách phòng phân trang |
| `POST /cinemas/:cinemaId/rooms` | Admin | 201, phòng vừa tạo và header `Location` |
| `GET /rooms/:id` | Manager của rạp, admin | 200, phòng và toàn bộ ghế |
| `PATCH /rooms/:id` | Admin | 200, phòng sau cập nhật |
| `DELETE /rooms/:id` | Admin | 204, xóa phòng và sơ đồ ghế khi chưa có suất chiếu |
| `PUT /rooms/:id/seats` | Admin | 200, phòng và sơ đồ ghế đã lưu |

Phòng gồm `id`, `cinemaId`, `name` và `status`. Danh sách cho phép sắp xếp theo `name` hoặc `status`, mặc định `name:asc`. Rạp chưa có phòng trả danh sách rỗng. Manager truy cập rạp khác nhận `404 NOT_FOUND` giống như khi tài nguyên không tồn tại.

Khi tạo, truyền tên phòng trong `name`. Trạng thái mặc định là `active`. Khi sửa, gửi tên hoặc trạng thái (`active`, `inactive`) hoặc cả hai. Không thể đổi rạp của phòng qua PATCH. Trùng tên trong cùng một rạp hoặc xóa phòng đã có suất chiếu, kể cả suất nháp hay đã hủy, trả `409 INVALID_STATE`.

Chi tiết phòng trả thêm `seats` theo hàng và số ghế tăng dần. Mỗi ghế có `id`, `row`, `number`, `type`, `colSpan`. Ghế đôi chiếm 2 ô. Trạng thái giữ ghế và giá theo suất thuộc API `GET /showtimes/:id/seats` của Booking.

### Thay sơ đồ ghế

Gửi toàn bộ sơ đồ tới `PUT /api/v1/rooms/:id/seats`. Ví dụ sau thay sơ đồ bằng hai ghế.

```json
{
  "seats": [
    { "row": "A", "number": 1, "type": "standard", "colSpan": 1 },
    { "row": "H", "number": 1, "type": "couple", "colSpan": 2 }
  ]
}
```

Không gửi `id`, giá hay trạng thái giữ ghế. Hàng được chuẩn hóa thành chữ hoa. `number` là cột bắt đầu, tính từ 1. Ví dụ, ghế đôi H1 chiếm cột 1 và 2 nên ghế liền kề bên phải là H3. Có thể để trống cột làm lối đi. Sơ đồ rỗng, ghế chồng cột trong cùng hàng hoặc sai độ rộng trả `422 VALIDATION_ERROR`.

Server giữ nguyên ID ở cùng hàng và số ghế, thêm vị trí mới và xóa vị trí bị bỏ khỏi danh sách. Đổi hàng hoặc số là xóa vị trí cũ và thêm vị trí mới. Các yêu cầu cùng phòng chạy lần lượt trong giao dịch. Nếu có lỗi, PostgreSQL hoàn tác toàn bộ thay đổi.

API trả `409 INVALID_STATE` trong hai trường hợp sau.

- Phòng có suất `on_sale` hoặc có vé `valid`, `checked_in` ở bất kỳ suất nào.
- Sơ đồ xóa hoặc đổi loại, độ rộng của ghế vẫn được `seat_holds`, `booking_seats` hoặc `tickets` tham chiếu. Vé đã hủy vẫn bảo vệ ghế liên kết nhưng cho phép sửa vị trí khác.

## Phim

Ai cũng có thể xem phim và thể loại. Các thao tác ghi cần quyền admin. Thiếu xác thực trả 401, sai quyền trả 403.

| Phương thức và đường dẫn | Quyền | Kết quả |
| --- | --- | --- |
| `GET /movies` | Công khai | 200, danh sách trong `data` và thông tin phân trang trong `meta` |
| `GET /movies/:id` | Công khai | 200, phim kèm toàn bộ thể loại |
| `POST /movies` | Admin | 201, phim mới và header `Location` |
| `PATCH /movies/:id` | Admin | 200, phim sau khi cập nhật |
| `DELETE /movies/:id` | Admin | 204, không có nội dung |

Ví dụ `GET /api/v1/movies?q=dem%20trang&status=now_showing&sort=title:asc&page=1&pageSize=20` tìm cả “Đêm Trắng”. Có thể thêm `genreId` để lọc theo một thể loại. Mỗi phim vẫn trả đủ `genres` gồm các cặp `id`, `name`. Cột `title_search` chỉ dùng nội bộ.

- `q` bỏ dấu, không phân biệt hoa thường và gộp khoảng trắng; khi truyền cần còn ít nhất 1 ký tự sau khi chuẩn hóa bằng `normalizeSearch` và từ chối ký tự NUL (`\u0000`) với `422 VALIDATION_ERROR`. Ký tự `\`, `%` và `_` được tìm theo nghĩa đen.
- Mặc định lấy mọi trạng thái. Có thể lọc `coming_soon`, `now_showing` hoặc `ended`.
- Sắp xếp theo `title` hoặc `releaseDate` với chiều `asc` hoặc `desc`. Mặc định `releaseDate:desc`, phim chưa có ngày đứng cuối. Nếu bằng nhau, xếp theo ID tăng dần để phân trang ổn định. Trang đầu có số 1, mặc định 20 phim, tối đa 100; mỗi trang lấy `total` và dữ liệu trong một câu SQL duy nhất.

Ví dụ body tạo phim với ID thể loại đã có trong CSDL

```json
{
  "title": "Đêm Trắng",
  "durationMinutes": 105,
  "ageRating": "T13",
  "status": "now_showing",
  "genreIds": ["59df75df-38f5-4841-984d-5ba3303bfc7d"]
}
```

Các trường trong ví dụ đều bắt buộc khi tạo. Tên phim có thể trùng. Với PATCH, bỏ qua trường để giữ nguyên hoặc gửi `null` để xóa `originalTitle`, `synopsis`, `releaseDate` (YYYY-MM-DD), `posterUrl` hay `trailerUrl`. Chuỗi trống và PATCH rỗng trả `422 VALIDATION_ERROR`.

### Giao dịch và khóa ngoại

- Gửi `genreIds` để thay toàn bộ danh sách. Phải có ít nhất một UUID, không trùng. ID thể loại không tồn tại trả 422 với vị trí trong `details`, ví dụ `genreIds.1`. ID phim hợp lệ nhưng không tồn tại trả `404 NOT_FOUND`.
- POST và PATCH ghi phim cùng các liên kết `movie_genres` trong một giao dịch. Nếu ghi liên kết thất bại, PostgreSQL hoàn tác cả thay đổi trên phim. PATCH khóa dòng phim bằng `FOR UPDATE` để hai lần thay thể loại đồng thời không trộn dữ liệu. `FOR KEY SHARE` ngăn xóa các thể loại vừa kiểm tra cho tới khi giao dịch kết thúc.
- Khi phim đã có bất kỳ suất chiếu nào, kể cả nháp hoặc đã hủy, đổi thời lượng hoặc xóa phim trả `409 INVALID_STATE`. Xóa phim chưa có suất chiếu tự xóa các liên kết qua khóa ngoại. Các thể loại vẫn còn.

### Gợi ý tìm kiếm phim (task 2.6)

- **Đường dẫn và quyền.** `GET /api/v1/search/suggestions` là endpoint công khai (không cần đăng nhập).
- **Kiểm tra đầu vào.** Tham số truy vấn `q` bắt buộc, bỏ khoảng trắng hai đầu, không chấp nhận tham số lạ và từ chối ký tự NUL (`\u0000`). Sau khi chuẩn hóa bằng `normalizeSearch`, `q` phải còn ít nhất 2 mã điểm Unicode (code point); sai quy tắc trả `422 VALIDATION_ERROR`.
- **Truy vấn và kết quả.** Tìm chuỗi con theo nghĩa đen (escape `\`, `%`, `_`) trên `movies.title_search` cho mọi trạng thái phim (`coming_soon`, `now_showing`, `ended`), sắp xếp theo `title_search` tăng dần rồi `id` tăng dần, giới hạn tối đa 8 kết quả. Phản hồi có dạng `{ "data": [{ "id", "title", "posterUrl" }] }` và không phân trang (không có `meta`).

## Thể loại

Mỗi thể loại trả về hai trường `id` và `name`.

| Phương thức và đường dẫn | Quyền | Kết quả |
| --- | --- | --- |
| `GET /genres` | Công khai | 200, danh sách trong `data` và thông tin phân trang trong `meta` |
| `POST /genres` | Admin | 201, thể loại mới và header `Location` |
| `PATCH /genres/:id` | Admin | 200, thể loại đã đổi tên |
| `DELETE /genres/:id` | Admin | 204, không có nội dung |

`GET /api/v1/genres?page=1&pageSize=20` lấy trang đầu theo tên tăng dần. Mặc định mỗi trang có 20 mục, tối đa 100. Trang vượt quá số trang hiện có trả danh sách rỗng và giữ tổng số thể loại.

Khi tạo hoặc đổi tên, gửi `{ "name": "Khoa học viễn tưởng" }`. Server bỏ khoảng trắng hai đầu và giữ dấu tiếng Việt. Đổi tên giữ nguyên ID và liên kết với phim trong `movie_genres`.

- UUID sai định dạng, tên trống hoặc tham số không hợp lệ trả `422 VALIDATION_ERROR`. ID không tồn tại khi sửa hoặc xóa trả `404 NOT_FOUND`.
- Tên trùng theo ràng buộc UNIQUE của `genres.name` hoặc xóa thể loại đang liên kết với phim trả `409 INVALID_STATE`. Khóa ngoại bảo vệ liên kết ngay cả khi có yêu cầu đồng thời.

## Trang chia sẻ phim (SSR)

`GET /share/movies/:id` là trang công khai nằm ngoài `/api/v1`, được render phía server để mạng xã hội đọc thẻ Open Graph và dẫn người dùng tới trang chi tiết phim trên SPA.

Mọi phản hồi của route này đều trả `text/html; charset=utf-8` cùng `Cache-Control: no-store`, `X-Content-Type-Options: nosniff` và `Content-Security-Policy` chặn script, chặn nhúng khung và chỉ cho phép tải ảnh `http`/`https`.

- Khi tìm thấy phim, trang trả `200` với thông tin phim tiếng Việt, luôn có thẻ `og:type` (`video.movie`), `og:url` trỏ tới `<WEB_BASE_URL>/share/movies/<id>` và liên kết xem chi tiết trỏ tới `<WEB_BASE_URL>/movies/<id>`.
- Trường `posterUrl` hỗ trợ URL tuyệt đối `http`/`https` và đường dẫn gốc bắt đầu bằng `/` trên `WEB_BASE_URL` để tạo `og:image` dạng tuyệt đối. Khi thiếu `posterUrl` hoặc URL không hợp lệ, trang bỏ thẻ `og:image` và hiển thị khung áp phích dự phòng. Nếu URL hợp lệ nhưng ảnh trả lỗi khi tải, trình duyệt hiển thị nền dự phòng phía sau áp phích, trang vẫn giữ thẻ `og:image` và server không gọi tải ảnh.
- Mã phim không phải UUID hoặc đường dẫn đơn mã hóa phần trăm lỗi trả `422` trước khi truy vấn CSDL. Phim không tồn tại trả `404`. Các yêu cầu `GET`/`HEAD` thiếu mã phim (`/share/movies`, `/share/movies/`) hoặc có thêm đoạn đường dẫn dư (kể cả đoạn mã hóa phần trăm lỗi) trả HTML `404` tiếng Việt với cùng bộ header bảo mật mà không truy vấn CSDL.
- Lỗi truy vấn hoặc thiếu, sai `WEB_BASE_URL` trả `500` kèm `requestId` đã escape và không lộ thông tin nội bộ.
- Hệ thống đọc origin tin cậy từ `WEB_BASE_URL` và không bao giờ dựng liên kết từ header `Host`. Ngoài `production`, `WEB_BASE_URL` mặc định là `http://localhost:8080`. Trong `production`, thiếu `WEB_BASE_URL` không làm lỗi khởi động dịch vụ nhưng route chia sẻ sẽ trả HTML `500`.

## Quy tắc giá

Mỗi quy tắc giá trả về các trường `id`, `cinemaId`, `format`, `seatType`, `dayType` và `price`. Không có endpoint xem chi tiết theo ID.

| Phương thức và đường dẫn | Quyền | Kết quả |
| --- | --- | --- |
| `GET /price-rules` | Manager (rạp mình), admin | 200, danh sách trong `data` và thông tin phân trang trong `meta` |
| `POST /price-rules` | Admin | 201, quy tắc vừa tạo và header `Location` |
| `PATCH /price-rules/:id` | Admin | 200, quy tắc sau khi cập nhật |
| `DELETE /price-rules/:id` | Admin | 204, không có nội dung |

Manager chỉ thấy quy tắc thuộc rạp của mình cùng quy tắc mặc định có `cinemaId` là `null`. Admin thấy toàn bộ. `dayType` phân loại theo giờ `Asia/Ho_Chi_Minh`, gồm `weekday` từ thứ Hai đến thứ Năm và `weekend` từ thứ Sáu đến Chủ nhật. `price` là số nguyên dương VND.

Ví dụ `GET /api/v1/price-rules?page=1&pageSize=20&sort=price:asc` lấy trang đầu theo giá tăng dần. Mặc định mỗi trang 20 mục, tối đa 100, sắp xếp theo `format`, `seatType` rồi `dayType`. Chỉ nhận `sort` theo `price`, `format`, `seatType` hoặc `dayType` với chiều `asc` hay `desc`, không có bộ lọc bổ sung. Khi trùng giá trị, API xếp tiếp theo `id` tăng dần.

Ví dụ body tạo quy tắc giá mặc định

```json
{
  "format": "2D",
  "seatType": "standard",
  "dayType": "weekday",
  "price": 75000
}
```

Khi tạo, bỏ qua `cinemaId` để mặc định là `null` cho quy tắc chung. Khi sửa, gửi ít nhất một trường, bỏ qua trường để giữ nguyên hoặc gửi `cinemaId` là `null` để chuyển về quy tắc mặc định.

- Dữ liệu không hợp lệ, body rỗng hoặc `cinemaId` không tồn tại trả `422 VALIDATION_ERROR`. ID không tồn tại trả `404 NOT_FOUND`. Thiếu xác thực trả 401, sai vai trò hoặc phạm vi rạp của Manager không hợp lệ trả 403.
- Trùng tổ hợp `(cinemaId, format, seatType, dayType)` trả `409 INVALID_STATE`.
- Sửa riêng `price` không ảnh hưởng độ phủ nên ghi trực tiếp. Khi xóa hoặc đổi tổ hợp khóa giá, hệ thống chạy trong giao dịch và chỉ khóa dòng (không khóa bảng): khóa dòng quy tắc đích bằng `FOR UPDATE`, rồi khóa theo thứ tự `id` các suất `on_sale` và `draft` trong tương lai thuộc đúng định dạng, loại ngày và phạm vi rạp cũ bằng `FOR UPDATE OF s NOWAIT`. Nhờ vậy suất của rạp khác không bị chặn, còn việc mở bán ở task 2.4 (khóa suất trước rồi mới đọc giá) và một lần xóa giá đồng thời đều được tuần tự hóa với thay đổi này. Sau khi giữ khóa, một câu truy vấn riêng kiểm tra xem suất `on_sale` nào bị thiếu giá ghế sau khi dự phòng về quy tắc mặc định. Nếu thiếu, giao dịch được hoàn tác và API trả `409 INVALID_STATE`. Khi dòng liên quan đang bị giao dịch khác giữ (`55P03`) hoặc xảy ra bế tắc (`40P01`), API cũng trả `409 INVALID_STATE` thay vì chờ lâu, và có thể thử lại. Id không tồn tại, sửa riêng giá hoặc ghi lại cùng tổ hợp khóa không khóa suất chiếu nào.

## Combo

Mỗi combo trả về các trường `id`, `name`, `description`, `price`, `imageUrl` và `isActive`. Không có endpoint xem chi tiết theo ID.

| Phương thức và đường dẫn | Quyền | Kết quả |
| --- | --- | --- |
| `GET /combos` | Công khai | 200, danh sách combo đang bán trong `data` và phân trang trong `meta` |
| `POST /combos` | Admin | 201, combo vừa tạo và header `Location` |
| `PATCH /combos/:id` | Admin | 200, combo sau khi cập nhật |
| `DELETE /combos/:id` | Admin | 204, không có nội dung |

`GET /combos` là endpoint công khai và chỉ trả các combo đang kích hoạt với `isActive` bằng `true`. Mặc định mỗi trang 20 mục, tối đa 100, sắp xếp theo `name:asc`. Chỉ nhận `sort` theo `name` hoặc `price` với chiều `asc` hay `desc`, trùng giá trị xếp tiếp theo `id`, không có bộ lọc bổ sung. `price` là số nguyên không âm VND.

Ví dụ body tạo combo mới

```json
{
  "name": "Combo 1 người",
  "description": "1 bắp lớn và 1 nước ngọt cỡ vừa.",
  "price": 79000,
  "imageUrl": "/images/combos/combo-1.jpg"
}
```

Khi tạo, bỏ qua `isActive` để mặc định là `true`. Khi sửa, bỏ qua trường để giữ nguyên kể cả `isActive`, gửi `null` để xóa `description` hoặc `imageUrl`.

- Dữ liệu sai, đường dẫn ảnh không hợp lệ hoặc PATCH rỗng trả `422 VALIDATION_ERROR`. ID không tồn tại trả `404 NOT_FOUND`. Thao tác ghi thiếu xác thực trả 401, sai vai trò trả 403.
- Xóa cứng combo đã xuất hiện trong đơn đặt chỗ trả `409 INVALID_STATE` do khóa ngoại từ `booking_combos` trong migration `004_booking` ở môi trường thực tế. Khi combo đã được bán, quản trị viên cần tắt `isActive` qua PATCH thay vì xóa.

## Tích hợp với Core

Dùng kết nối từ [db.js](../../db.js) để truy vấn đúng schema và chuyển tên trường theo cấu hình Knex chung. Ví dụ, `cinema_id` và `col_span` được trả về dưới dạng `cinemaId` và `colSpan`. Truy vấn ghế giữ hai bí danh `row_label as row` và `seat_number as number` để đáp ứng hợp đồng API.

[`createApp({ db, webBaseUrl, logger, ... })`](../../app.js) gắn sẵn [`createMovieShareRouter`](./movie-share.routes.js) tại `/share/movies` với `db` mặc định từ [db.js](../../db.js) và truyền `db` xuống [`mountRoutes`](../../routes/index.js).

[`mountRoutes`](../../routes/index.js) gắn mặc định [`createCatalogRouter`](./routes.js) dưới `/api/v1` sau lớp bảo mật chung [`createApiSecurity`](../../middlewares/security.js) (CORS, rate limit toàn cục, JSON parser 100kb), đồng thời giữ nguyên `/internal/webhooks` (raw body), `/share/movies`, `/api/v1/auth` và các route ghế/giữ ghế của Booking. Mặc định router dùng lại `AppError`, `authorize`, `scopeToCinema`, `validate` của Core và khởi tạo `createAuthenticate` với `createAuthorizationRepository(db)` cùng `loadJwtConfig()` theo cơ chế nạp trễ (lazy) ngay khi có yêu cầu cần xác thực (hoặc khi `GET /showtimes`, `GET /showtimes/:id` mang header `Authorization`). Nhờ đó `createApp({ db })`, các bài test không có biến môi trường JWT và các endpoint công khai vẫn chạy bình thường, trong khi mọi yêu cầu cần xác thực sẽ bị từ chối nếu thiếu hoặc sai cấu hình JWT. Khi cần ghi đè (ví dụ trong kiểm thử), có thể truyền `catalogRouter` hoặc `authenticate` vào `createApp` / `mountRoutes`.

Middleware `scopeToCinema` đặt `req.cinemaScope` theo rạp của Manager/Staff hoặc `null` cho Admin. Middleware `validate` đặt `params`, `body` và `query` sau khi Zod kiểm tra vào `res.locals.validated`. Controller đọc dữ liệu tại đây để dùng đúng phân trang mặc định và tên hàng ghế đã chuẩn hóa.

[Registry chung](../../docs/openapi.js) tự gọi [`registerCinemaPaths(registry)`](./cinema.openapi.js), [`registerRoomPaths(registry)`](./room.openapi.js), [`registerGenrePaths(registry)`](./genre.openapi.js), [`registerMoviePaths(registry)`](./movie.openapi.js), [`registerPriceRulePaths(registry)`](./price-rule.openapi.js), [`registerComboPaths(registry)`](./combo.openapi.js) và [`registerShowtimePaths(registry)`](./showtime.openapi.js) khi sinh OpenAPI 3.1 (gồm cả `GET /share/movies/{id}`). Catalog dùng chung cơ chế xác thực JWT `BearerAuth` của Auth trong registry này. Kiểm tra tích hợp tại [catalog-core.test.js](../../../tests/integration/catalog-core.test.js) với PostgreSQL đã chạy đủ migration, JWT và middleware thật. Từ thư mục gốc, chạy `npm --workspace=services/api test -- catalog-core catalog-openapi`.

## Kiểm thử

### Migration, seed và hàm dùng chung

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

### Cụm rạp, phòng và sơ đồ ghế

Từ `services/api`, sau khi cài các gói của workspace, chạy unit test bằng lệnh sau.

```sh
npm exec -- vitest run tests/unit/catalog-schema.test.js tests/unit/seat-layout.test.js tests/unit/seat-changes.test.js tests/unit/cinema.service.test.js tests/unit/room.service.test.js
```

Test HTTP dùng Supertest và PostgreSQL 17. CSDL riêng `cinema_core_test` cần có đủ `001_cinemas`, `002_users`, `003_catalog` và `004_booking`. Đặt `NODE_ENV=test`, `TEST_DATABASE_URL` trỏ tới CSDL này và `DB_SCHEMA` trùng với schema đã chạy migration.

[`createCatalogTestDb()`](../../../tests/helpers/catalog-test-db.js) dùng cấu hình `test` của [knexfile.js](../../../knexfile.js). Khi thiếu `TEST_DATABASE_URL`, hàm chỉ chấp nhận `DATABASE_URL` nếu tên CSDL là `cinema_core_test`. Mỗi test hoàn tác giao dịch riêng. [Ứng dụng test](../../../tests/helpers/catalog-app.js) mô phỏng xác thực, phân quyền, kiểm tra đầu vào và xử lý lỗi.

```sh
npm exec -- vitest run tests/integration/cinema.test.js tests/integration/room.test.js
```

### Phim và thể loại

Sau khi cài các gói của workspace, chạy unit test từ `services/api`.

```sh
npm exec -- vitest run tests/unit/genre-schema.test.js tests/unit/genre.service.test.js
npm exec -- vitest run tests/unit/movie-schema.test.js tests/unit/movie.service.test.js
```

Chạy test HTTP với `NODE_ENV=test`, `TEST_DATABASE_URL` trỏ tới CSDL riêng `cinema_core_test` đã migrate tới `003_catalog` và `DB_SCHEMA` trùng với schema đã migrate. Mỗi test hoàn tác giao dịch riêng. [Ứng dụng test](../../../tests/helpers/catalog-app.js) mô phỏng middleware chung, còn truy vấn dùng Knex và PostgreSQL.

```sh
npm exec -- vitest run tests/integration/genre.test.js tests/integration/movie.test.js
```

### Trang chia sẻ phim (SSR)

Chạy unit test cho [`movie-share.view.js`](./movie-share.view.js) và hợp đồng OpenAPI từ thư mục `services/api` mà không cần PostgreSQL.

```sh
npm run test -- tests/unit/movie-share.test.js
```

Test tích hợp HTTP gọi trực tiếp `createApp({ db, webBaseUrl })` với Supertest và CSDL `cinema_core_test` đã migrate tới `003_catalog`, kiểm tra các mã `200`, `404`, `422`, `500`, header bảo mật và `X-Request-Id`.

```sh
npm run test -- tests/integration/movie-share.test.js
```

### Quy tắc giá và combo

Sau khi cài các gói của workspace, chạy bộ unit test từ `services/api`.

```sh
npm exec -- vitest run tests/unit/price-rule-schema.test.js tests/unit/combo-schema.test.js tests/unit/price-rule.service.test.js tests/unit/combo.service.test.js tests/unit/pricing-combo-openapi.test.js
```

Test tích hợp chạy từ `services/api` với `NODE_ENV=test`, `TEST_DATABASE_URL` trỏ tới CSDL riêng `cinema_core_test` đã migrate tới `003_catalog` và `DB_SCHEMA` trùng với schema đã migrate. Test quy tắc giá chạy trên lược đồ `003_catalog` trong giao dịch cô lập có hoàn tác, còn test combo tạo bảng tạm `booking_combos` kèm khóa ngoại thật trong cùng giao dịch hoàn tác để kiểm tra chặn xóa cứng. Trong môi trường thực tế và với đầy đủ test phòng chiếu, việc bảo vệ tham chiếu vẫn cần migration `004_booking`. Mỗi test hoàn tác giao dịch riêng và dùng [ứng dụng test](../../../tests/helpers/catalog-app.js) mô phỏng xác thực, phân quyền.

```sh
npm exec -- vitest run tests/integration/price-rule.test.js tests/integration/combo.test.js
```

## Suất chiếu (task 2.4 và 2.6)

Lớp nghiệp vụ nằm ở [`showtime.service.js`](./showtime.service.js) và lớp truy vấn nằm ở [`showtime.repository.js`](./showtime.repository.js). Các đường dẫn HTTP đã được khai báo trong [`routes.js`](./routes.js), gắn mặc định dưới `/api/v1` qua [`mountRoutes`](../../routes/index.js) / [`createApp`](../../app.js), và mô tả OpenAPI nằm ở [`showtime.openapi.js`](./showtime.openapi.js) qua hàm `registerShowtimePaths(registry)`.

- **Đường dẫn và bộ lọc.** Module cung cấp `GET /showtimes`, `GET /showtimes/:id`, `POST /showtimes`, `PATCH /showtimes/:id`, `PATCH /showtimes/:id/status` và `DELETE /showtimes/:id`. `GET /showtimes` hỗ trợ lọc theo `movieId` (UUID), `cinemaId` (UUID), `date` (`YYYY-MM-DD` hợp lệ, năm dương), `format` (`2D`, `3D`, `IMAX`), `timeFrom` và `timeTo` (`HH:mm` nghiêm ngặt từ `00:00` đến `23:59`, có thể truyền riêng lẻ hoặc cùng nhau; `timeFrom > timeTo` trả `422 VALIDATION_ERROR`), cùng `status` (chỉ manager/admin), `page`, `pageSize` và `sort` (`startsAt:asc` hoặc `startsAt:desc`, buộc ổn định theo `id`). Mỗi trang lấy `total` và dữ liệu trong một câu SQL duy nhất. Tham số sai hoặc không khai báo trả `422 VALIDATION_ERROR`.
- **Ngữ nghĩa ngày và khung giờ.** Mọi bộ lọc thời gian áp dụng lên `starts_at` theo múi giờ `Asia/Ho_Chi_Minh`, độc lập với múi giờ của phiên PostgreSQL. `date` lọc theo khoảng nửa mở `[00:00, 00:00 ngày kế tiếp)` dạng `timestamptz` với tham số ràng buộc để tận dụng chỉ mục trên `starts_at`. `timeFrom` và `timeTo` so sánh theo phút đã cắt giây ở giờ Việt Nam nên bao gồm trọn phút cuối (kể cả giây/phần giây và mốc `23:59`).
- **Trường trả về.** Danh sách trả `id`, `movieId`, `roomId`, `cinemaId`, `startsAt`, `endsAt`, `format`, `languageMode` và `status`. Chi tiết trả thêm `movie`, `cinema`, `room` và `minPrice` (số nguyên VND, hoặc `null` nếu chưa đủ giá và suất chưa mở bán). API không trả `blockedUntil` hay `createdBy`.
- **Trạng thái hiệu lực.** [`effectiveStatus`](./showtime-status.js) tính `started` và `completed` theo giờ khi đọc, nên danh sách lọc theo trạng thái này trước khi phân trang. Job chỉ đồng bộ lại cột `status`.
- **Phân quyền.** Guest và customer chỉ thấy suất hiệu lực `on_sale`. Staff cũng chỉ thấy suất `on_sale` nhưng giới hạn trong rạp mình. Manager và admin thấy mọi trạng thái và có thể lọc theo `status`. Với staff và manager, phạm vi cụm rạp luôn được kết hợp bằng `AND` ngay cả khi client truyền `cinemaId` (truyền rạp khác trả danh sách rỗng thay vì vượt phạm vi). Manager chỉ ghi trong rạp mình, còn admin ghi được ở mọi rạp. Các yêu cầu `GET` cho phép không đăng nhập (actor `null`). Phạm vi thiếu hoặc lệch `cinemaId` trả 403. Suất hoặc phòng ngoài phạm vi, kể cả phòng đích khi tạo hoặc sửa, trả 404.
- **Ghi.** Suất mới tạo luôn ở trạng thái `draft`, và chỉ được sửa hoặc xóa khi còn `draft`. Tạo mới và sửa suất `draft` (kể cả khi giữ nguyên phòng) yêu cầu phòng chiếu đích ở trạng thái `active`; nếu phòng đích `inactive` trả `409 INVALID_STATE` (sau khi kiểm tra tồn tại và phạm vi rạp trả `404 NOT_FOUND`). Vẫn cho phép chuyển suất `draft` từ phòng `inactive` sang phòng `active`, và vẫn cho phép xóa suất `draft` trên phòng `inactive`. Giao dịch khóa phòng, rồi suất, rồi phim theo cùng thứ tự với `PUT /rooms/:id/seats`, kèm kiểm tra lại `roomId` sau khi khóa suất để tránh xung đột đồng thời. Trùng giờ trả `409 SHOWTIME_OVERLAP`, kể cả khi ràng buộc `showtimes_no_room_overlap` bắt được.
- **Đổi trạng thái.** Mở bán (`on_sale`) cần suất `draft`, phòng đang `active`, còn ở tương lai và đủ giá; giao dịch cũng khóa phòng trước suất và kiểm tra lại `roomId` để tuần tự hóa với cập nhật trạng thái phòng hoặc đổi phòng đồng thời. Hủy chỉ áp dụng cho `draft` hoặc `on_sale` còn hiệu lực và vẫn được phép khi phòng `inactive`. Phòng chuyển `inactive` không ảnh hưởng các suất đã `on_sale` hay `getShowtimeForSale`. Tạm thời hệ thống chặn hủy suất đã có vé chưa hủy (`status` khác `cancelled`, kể cả `NULL`) bằng `409 INVALID_STATE` và chưa xử lý hoàn tiền hay sửa đặt chỗ. Nếu chưa có bảng `tickets` (chưa chạy `004_booking`) thì coi như chưa có vé.
- **Booking.** [`getShowtimeForSale(showtimeId)`](./showtime.service.js) trả thông tin cơ bản kèm `room: { id, name }`, đồng thời ném `NOT_FOUND` hoặc `INVALID_STATE` nếu không còn `on_sale`. Test có thể truyền `{ repository, AppError }` làm tham số thứ hai.

### Job đồng bộ trạng thái

[`startShowtimeJob(db, logger)`](./showtime-job.js) không tự chạy khi import. Sau khi Core đã kết nối CSDL, gọi hàm này một lần ở điểm khởi động server, giữ hàm `stop` được trả về và gọi khi tắt server. Job chạy ngay rồi lặp lại mỗi 60 giây, bỏ qua lượt chồng nhau, ghi log lỗi và thử lại ở lượt sau.

### Kiểm thử suất chiếu

Chạy toàn bộ unit test và test tích hợp của task 2.4 từ `services/api` sau khi cài các gói của workspace bằng lệnh sau.

```sh
npm exec -- vitest run tests/unit/showtime tests/integration/showtime.test.js
```

Test tích hợp cần CSDL `cinema_core_test` đã migrate tới `003_catalog`, cùng `NODE_ENV=test`, `TEST_DATABASE_URL` và `DB_SCHEMA` như các mục trên. Các test suất chiếu mới không bắt buộc phải chạy `004_booking` vì chúng tự tạo bảng `tickets` tạm trong giao dịch test. Tuy nhiên, bộ test phòng đầy đủ vẫn yêu cầu `004_booking`.

### Làm rõ ba quy tắc suất chiếu

- **Hủy suất đang mở bán.** Sau khi kiểm tra vé, service kiểm tra lại trạng thái hiệu lực bằng đồng hồ hiện tại. Câu lệnh cập nhật còn có điều kiện `draft` hoặc (`on_sale` và `starts_at > clock_timestamp()`), vì `now()` trong giao dịch giữ nguyên giá trị lúc bắt đầu. Không có dòng nào được cập nhật thì trả `409 INVALID_STATE`. Suất `draft` đã quá giờ vẫn hủy được.
- **`minPrice`.** Giá thấp nhất chỉ tính theo các loại ghế thật sự có trong phòng, ví dụ phòng chỉ có ghế VIP thì lấy giá VIP. Phòng chưa có ghế dùng giá thấp nhất trong toàn bộ bảng giá. Khi mở bán, service vẫn kiểm tra đủ giá cho cả ba loại ghế và chỉ tra giá một lần. Danh sách loại ghế chỉ dùng nội bộ, không có trong phản hồi.
- **Giới hạn năm.** `startsAt` quy đổi sang UTC phải thuộc năm 0001 đến 9999. Service cũng từ chối suất có `endsAt` sang năm 10000 bằng `422 VALIDATION_ERROR` ở trường `startsAt`, trước khi kiểm tra trùng giờ hoặc ghi dữ liệu. Thời gian dọn phòng qua năm mới không bị coi là lỗi.
