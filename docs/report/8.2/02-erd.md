# Sơ đồ thực thể – liên kết (ERD) cơ sở dữ liệu

Tài liệu này mô tả thiết kế cơ sở dữ liệu thực tế của hệ thống **Cinema Ticket Booking System** tại commit `1748571`, đối chiếu trực tiếp từ toàn bộ migration Knex trong `services/api/migrations/` (`001`–`008`, gồm **19 bảng**) và `services/payment/migrations/` (`001`, gồm **3 bảng**). Dịch vụ `services/notification` không sở hữu cơ sở dữ liệu.

Đối chiếu ngày 29/12/2026: không có thay đổi migration Core/Payment giữa nền sơ đồ gốc `434c1b2` và main `1748571`; cấu trúc ERD được giữ nguyên. Mốc source và PR chờ merge xem [project-status](../../ai/project-status.md).

Hệ thống sử dụng **PostgreSQL 17** theo nguyên tắc mỗi dịch vụ chỉ đọc ghi dữ liệu của riêng mình:

- **Thực tế chạy cục bộ (Docker Compose)**: khởi tạo hai database tách biệt `cinema_core` và `cinema_payment` (cùng `cinema_core_test` cho kiểm thử) trên schema `public`, với hai role riêng `core_app` và `payment_app` đặt `statement_timeout = '5s'` trong [01-init.sh](../../../infra/postgres/init/01-init.sh).
- **Mục tiêu triển khai cloud (Render gói free)**: dùng một database duy nhất tách thành hai schema `core` và `payment` theo biến `DB_SCHEMA` và role riêng trong [render-init.sql](../../../infra/postgres/render-init.sql), được cấu hình đồng nhất tại [services/api/knexfile.js](../../../services/api/knexfile.js) và [services/payment/knexfile.js](../../../services/payment/knexfile.js).

## Quy ước đọc sơ đồ và danh mục migration

Để các sơ đồ ERD gọn, vừa khổ trang A4 và không chồng nhãn, tài liệu chia toàn bộ **22 bảng** (với **27 khóa ngoại thực sự** và **4 tham chiếu logic liên CSDL**) thành **9 cụm sơ đồ** theo quy ước sau:

- **Cột thời gian chung và `NOT NULL`**: trừ `webhook_events` (chỉ có `received_at`), cả 21 bảng còn lại đều có `created_at` và `updated_at` (`timestamptz NOT NULL DEFAULT now()`, lược khỏi khung bảng cho gọn). Trong sơ đồ, cột không ghi `"NULL"` mặc định là `NOT NULL`; các cột cho phép rỗng được ghi `"NULL"`, cột tham chiếu mềm ghi `"logic"`, cột tiền nguyên ghi `"VND"`. Miền giá trị `CHECK`, giá trị `DEFAULT` và hành vi `ON DELETE CASCADE` được mô tả ở phần diễn giải ngay dưới mỗi sơ đồ.
- **Đường nối và nhãn cột**: đường liền (`--`) biểu diễn **khóa ngoại (FK) thực sự trong PostgreSQL** (`||` là bắt buộc `NOT NULL`, `|o` là cho phép `NULL`); đường nét đứt (`..`) chỉ dùng cho **tham chiếu logic liên CSDL không có FK** (`|o` hoặc `o|` biểu thị đầu tùy chọn `0..1`). Nhãn trên mỗi cạnh chỉ ghi **đúng tên cột** tham chiếu.
- **Thực thể rút gọn (stub)**: các bảng gốc (`cinemas`, `users`, `movies`, `rooms`, `showtimes`, `seats`, `combos`, `bookings`, `booking_payments`) được vẽ rút gọn ở những sơ đồ phụ thuộc để tránh dây nối chéo.

| CSDL | File migration thực tế (`1748571`) | Số bảng | Phạm vi bảng | Sơ đồ |
| --- | --- | --- | --- | --- |
| `cinema_core` | [001_cinemas.js](../../../services/api/migrations/001_cinemas.js) | 1 | `cinemas` | Mục 1 |
| `cinema_core` | [002_users.js](../../../services/api/migrations/002_users.js) | 3 | `users`, `user_tokens`, `refresh_tokens` | Mục 1 |
| `cinema_core` | [003_catalog.js](../../../services/api/migrations/003_catalog.js) | 8 | `rooms`, `seats`, `price_rules`, `combos`, `genres`, `movies`, `movie_genres`, `showtimes` | Mục 2–4 |
| `cinema_core` | [004_booking.js](../../../services/api/migrations/004_booking.js) | 6 | `bookings`, `seat_holds`, `booking_seats`, `booking_combos`, `tickets`, `booking_payments` | Mục 5–7 |
| `cinema_core` | [005_webhooks.js](../../../services/api/migrations/005_webhooks.js) | 1 | `webhook_events` | Mục 9 |
| `cinema_core` | [006_booking_confirmed_payment.js](../../../services/api/migrations/006_booking_confirmed_payment.js) | +cột | Bổ sung `bookings.confirmed_payment_id` | Mục 5, 8 |
| `cinema_core` | [007_booking_payment_initiating.js](../../../services/api/migrations/007_booking_payment_initiating.js) | ~bảng | Mở rộng `booking_payments` (`initiating`, `payment_id NULL`, `uq_booking_payments_open`) | Mục 7, 8 |
| `cinema_core` | [008_booking_refund_due.js](../../../services/api/migrations/008_booking_refund_due.js) | +cột | Bổ sung `bookings.refund_due_amount` và ràng buộc `bookings_refund_due_amount_check` | Mục 5 |
| `cinema_payment` | [001_payments.js](../../../services/payment/migrations/001_payments.js) | 3 | `payments`, `refunds`, `webhook_outbox` | Mục 8–9 |

## 1. Cụm rạp và tài khoản (cinema_core)

```mermaid
erDiagram
    direction TB

    cinemas {
        uuid id PK
        text name UK
        text address "NULL"
        text city "NULL"
        text phone "NULL"
    }

    users {
        uuid id PK
        citext email UK
        text password_hash
        text full_name
        text phone "NULL"
        text role
        uuid cinema_id FK "NULL"
        text status
        int failed_login_count
        timestamptz locked_until "NULL"
        timestamptz email_verified_at "NULL"
    }

    user_tokens {
        uuid id PK
        uuid user_id FK
        text purpose
        text token_hash UK
        timestamptz expires_at
        timestamptz used_at "NULL"
    }

    refresh_tokens {
        uuid id PK
        uuid user_id FK
        uuid family_id
        text token_hash UK
        timestamptz expires_at
        timestamptz revoked_at "NULL"
        uuid replaced_by "NULL, logic"
        text created_ip "NULL"
        text user_agent "NULL"
    }

    cinemas |o--o{ users : "cinema_id"
    users ||--o{ user_tokens : "user_id"
    users ||--o{ refresh_tokens : "user_id"
```

Nhóm bảng này được khởi tạo trong [001_cinemas.js](../../../services/api/migrations/001_cinemas.js) và [002_users.js](../../../services/api/migrations/002_users.js), gồm **4 thực thể** và **3 khóa ngoại thực sự**:

- **Phạm vi cụm rạp theo vai trò**: `users.cinema_id` cho phép `NULL` nhưng ràng buộc `users_role_cinema_check` ép điều kiện `(role IN ('staff', 'manager')) = (cinema_id IS NOT NULL)`. Giá trị mặc định gồm `role = 'customer'`, `status = 'pending_verification'`, `failed_login_count = 0`; các ràng buộc `CHECK` gồm `users_role_check` (`customer`, `staff`, `manager`, `admin`), `users_status_check` (`pending_verification`, `active`, `locked`) và `user_tokens_purpose_check` (`email_verification`, `password_reset`).
- **Xác thực và bảo mật phiên**: `users.email` dùng kiểu `citext` (`UNIQUE NOT NULL`) để không phân biệt chữ hoa – thường. Cả `user_tokens` và `refresh_tokens` chỉ lưu `token_hash` (`UNIQUE NOT NULL`) và bật `ON DELETE CASCADE` theo `user_id`.
- **Xoay vòng refresh token**: `refresh_tokens` có chỉ mục trên `(family_id)` và `(user_id)` để thu hồi nhanh cả họ token khi phát hiện dùng lại. Cột `replaced_by` lưu UUID token kế tiếp trong [refresh-token.service.js](../../../services/api/src/modules/auth/refresh-token.service.js) ở mức logic, **không tạo FK tự tham chiếu** trong CSDL.

## 2. Phòng chiếu, sơ đồ ghế, bảng giá và combo (cinema_core)

```mermaid
erDiagram
    direction TB

    cinemas {
        uuid id PK
        text name UK
    }

    combos {
        uuid id PK
        text name
        int price "VND"
        bool is_active
    }

    rooms {
        uuid id PK
        uuid cinema_id FK
        text name
        text status
    }

    price_rules {
        uuid id PK
        uuid cinema_id FK "NULL"
        text format
        text seat_type
        text day_type
        int price "VND"
    }

    seats {
        uuid id PK
        uuid room_id FK
        text row_label
        int seat_number
        text type
        int col_span
    }

    cinemas ||--o{ rooms : "cinema_id"
    cinemas |o--o{ price_rules : "cinema_id"
    rooms ||--o{ seats : "room_id"
```

Nhóm hạ tầng rạp và cấu hình giá trong [003_catalog.js](../../../services/api/migrations/003_catalog.js) gồm **4 thực thể chính** (`cinemas` là stub từ mục 1) và **3 khóa ngoại thực sự**:

- **Phòng chiếu và sơ đồ ghế**: `rooms` duy nhất theo `(cinema_id, name)`, mặc định `status = 'active'` (`active`, `inactive`). `seats` duy nhất theo `(room_id, row_label, seat_number)`, bật `ON DELETE CASCADE` khi xóa phòng, kiểm tra `type` (`standard`, `vip`, `couple`) và `col_span` (`1` hoặc `2`, mặc định `1`).
- **Quy tắc giá**: `price_rules.cinema_id` bằng `NULL` biểu thị bảng giá mặc định toàn hệ thống; ràng buộc `price_rules_unique_scope` dùng `UNIQUE NULLS NOT DISTINCT (cinema_id, format, seat_type, day_type)` để chống trùng cả khi `cinema_id IS NULL`. Cột `day_type` kiểm tra trong `weekday`, `weekend` và `price > 0` (riêng `format` và `seat_type` được kiểm tra bằng Zod ở tầng ứng dụng, không đặt `CHECK` ở DB).
- **Danh mục combo**: `combos` (kèm hai cột hiển thị tùy chọn `description`, `image_url` cho phép `NULL`, `is_active` mặc định `true` và `CHECK (price >= 0)`) đứng độc lập trong nhóm danh mục và được tham chiếu bởi `booking_combos` ở mục 6.

## 3. Phim và thể loại (cinema_core)

```mermaid
erDiagram
    direction TB

    movies {
        uuid id PK
        text title
        text title_search
        int duration_minutes
        date release_date "NULL"
        text age_rating
        text status
    }

    genres {
        uuid id PK
        text name UK
    }

    movie_genres {
        uuid movie_id PK,FK
        uuid genre_id PK,FK
    }

    movies ||--o{ movie_genres : "movie_id"
    genres ||--o{ movie_genres : "genre_id"
```

Nhóm nội dung phim trong [003_catalog.js](../../../services/api/migrations/003_catalog.js) gồm **3 thực thể** và **2 khóa ngoại thực sự**:

- **Thông tin phim và tìm kiếm không dấu**: ngoài các cột nghiệp vụ chính trên sơ đồ, `movies` còn lưu các cột hiển thị tùy chọn `original_title`, `synopsis`, `poster_url`, `trailer_url` (cho phép `NULL`); kiểm tra `duration_minutes > 0`, `age_rating` (`P`, `K`, `T13`, `T16`, `T18`) và `status` (`coming_soon`, `now_showing`, `ended`). Bảng có chỉ mục `movies_title_search_idx` (`GIN` với `gin_trgm_ops`) phục vụ autocomplete không dấu và `movies_status_release_idx (status, release_date DESC)`.
- **Liên kết nhiều – nhiều với thể loại**: `movie_genres` có khóa chính tổ hợp `(movie_id, genre_id)`, bật `ON DELETE CASCADE` theo `movie_id` và vẫn có hai cột `created_at`, `updated_at` theo hàm tiện ích chung của migration.

## 4. Lịch chiếu phim (cinema_core)

```mermaid
erDiagram
    direction TB

    movies {
        uuid id PK
        text title
    }

    rooms {
        uuid id PK
        text name
    }

    users {
        uuid id PK
        citext email UK
    }

    showtimes {
        uuid id PK
        uuid movie_id FK
        uuid room_id FK
        timestamptz starts_at
        timestamptz ends_at
        timestamptz blocked_until
        text format
        text language_mode
        text status
        uuid created_by FK "NULL"
    }

    movies ||--o{ showtimes : "movie_id"
    rooms ||--o{ showtimes : "room_id"
    users |o--o{ showtimes : "created_by"
```

Bảng `showtimes` trong [003_catalog.js](../../../services/api/migrations/003_catalog.js) kết nối `movies`, `rooms` và `users` (3 stub từ mục 1–3) qua **3 khóa ngoại thực sự**:

- **Miền trạng thái và định dạng**: `format` nhận `2D`, `3D`, `IMAX`; `language_mode` nhận `subtitled`, `dubbed`; `status` mặc định `draft` và nằm trong `draft`, `on_sale`, `started`, `completed`, `cancelled`. Cột `created_by` cho phép `NULL` để seed danh mục chạy trước seed người dùng.
- **Chống trùng lịch phòng chiếu**: ràng buộc `showtimes_no_room_overlap` (`EXCLUDE USING gist` trên `room_id` và `tstzrange(starts_at, blocked_until, '[)')` với điều kiện `WHERE status <> 'cancelled'`), trong đó `blocked_until` đã cộng 15 phút dọn phòng; khoảng nửa mở `'[)'` cho phép suất kế tiếp bắt đầu đúng mốc `blocked_until`.
- **Chỉ mục truy vấn lịch chiếu**: gồm 4 chỉ mục `(starts_at)`, `(movie_id, starts_at)`, `(room_id, starts_at)` và `(status, starts_at)`.

## 5. Giữ ghế và tạo đặt chỗ (cinema_core)

```mermaid
erDiagram
    direction TB

    users {
        uuid id PK
        citext email UK
    }

    showtimes {
        uuid id PK
        timestamptz starts_at
    }

    seats {
        uuid id PK
        text row_label
        int seat_number
    }

    bookings {
        uuid id PK
        text code UK
        uuid user_id FK "NULL"
        text guest_token_hash "NULL"
        uuid showtime_id FK
        citext contact_email
        text status
        int seat_amount "VND"
        int combo_amount "VND"
        int total_amount "VND"
        int refund_amount "VND"
        int refund_due_amount "VND"
        timestamptz expires_at
        timestamptz confirmed_at "NULL"
        timestamptz cancelled_at "NULL"
        uuid confirmed_payment_id UK "NULL, logic"
    }

    seat_holds {
        uuid id PK
        uuid hold_id
        uuid showtime_id FK
        uuid seat_id FK
        uuid user_id FK "NULL"
        text guest_token_hash "NULL"
        uuid booking_id FK "NULL"
        timestamptz expires_at
    }

    users |o--o{ bookings : "user_id"
    showtimes ||--o{ bookings : "showtime_id"
    bookings |o--o{ seat_holds : "booking_id"
    showtimes ||--o{ seat_holds : "showtime_id"
    users |o--o{ seat_holds : "user_id"
    seats ||--o{ seat_holds : "seat_id"
```

Cụm giữ ghế và đầu đơn đặt chỗ thuộc [004_booking.js](../../../services/api/migrations/004_booking.js), [006_booking_confirmed_payment.js](../../../services/api/migrations/006_booking_confirmed_payment.js) và [008_booking_refund_due.js](../../../services/api/migrations/008_booking_refund_due.js), gồm **2 thực thể chính** (`users`, `showtimes`, `seats` là stub) và **6 khóa ngoại thực sự**:

- **Giữ ghế tạm thời (`seat_holds`)**: có `UNIQUE (showtime_id, seat_id)` chặn hai phiên giữ cùng một ghế, ràng buộc `seat_holds_owner_check` (`user_id IS NOT NULL OR guest_token_hash IS NOT NULL`), cùng hai chỉ mục `(hold_id)` và `(expires_at)` để gom các ghế cùng đợt giữ và dọn ghế hết hạn. `booking_id` được gán khi người dùng chuyển từ giữ ghế sang tạo đặt chỗ.
- **Đặt chỗ khách đăng nhập và khách vãng lai (`bookings`)**: ngoài `contact_email` (`citext NOT NULL`), bảng còn lưu bắt buộc `contact_name` và `contact_phone` (`text NOT NULL`); cho phép `user_id IS NULL` đối với guest. Ràng buộc `bookings_status_check` giới hạn trong `pending_payment`, `confirmed`, `cancelled`, `expired`; các cột tiền (`seat_amount`, `combo_amount`, `total_amount`, `refund_amount` mặc định `0`) đều `NOT NULL` và `CHECK` trong `0..2147483647`. Bảng có 4 chỉ mục: `bookings_user_created_idx (user_id, created_at DESC)`, `(showtime_id, status)`, `(status, expires_at)` và `(contact_email)`.
- **Xác định giao dịch thắng (`confirmed_payment_id`) và theo dõi nợ hoàn (`refund_due_amount`)**: cột `bookings.confirmed_payment_id` (`NULL, UNIQUE`, từ `006_booking_confirmed_payment.js`) lưu mã giao dịch duy nhất đã xác nhận đơn để phát hiện khoản thanh toán thừa cần hoàn tự động; cột `bookings.refund_due_amount` (`NOT NULL DEFAULT 0`, `bookings_refund_due_amount_check`: `0 <= refund_due_amount <= total_amount`, từ `008_booking_refund_due.js`) ghi nhận số tiền phải hoàn khi hủy đơn `confirmed`, giúp `retryPendingRefunds` trong [booking.repository.js](../../../services/api/src/modules/booking/booking.repository.js) và [booking.service.js](../../../services/api/src/modules/booking/booking.service.js) thử hoàn tiền lại cho `confirmed_payment_id` nếu lời gọi hoàn tiền sau commit bị lỗi mạng/timeout.

## 6. Chi tiết ghế và combo của đặt chỗ (cinema_core)

```mermaid
erDiagram
    direction TB

    seats {
        uuid id PK
        text row_label
        int seat_number
    }

    bookings {
        uuid id PK
        text code UK
    }

    combos {
        uuid id PK
        text name
    }

    booking_seats {
        uuid id PK
        uuid booking_id FK
        uuid seat_id FK
        text seat_label
        text seat_type
        int price "VND"
    }

    booking_combos {
        uuid id PK
        uuid booking_id FK
        uuid combo_id FK
        text name
        int quantity
        int unit_price "VND"
    }

    seats ||--o{ booking_seats : "seat_id"
    bookings ||--o{ booking_seats : "booking_id"
    bookings ||--o{ booking_combos : "booking_id"
    combos ||--o{ booking_combos : "combo_id"
```

Hai bảng dòng chi tiết trong [004_booking.js](../../../services/api/migrations/004_booking.js) (`seats`, `bookings`, `combos` là stub) gồm **2 thực thể chính** và **4 khóa ngoại thực sự**:

- **Chụp lại giá và nhãn tại thời điểm đặt**: cả `booking_seats` và `booking_combos` đều bật `ON DELETE CASCADE` theo `booking_id`, lưu snapshot `seat_label`, `seat_type`, `price` (cho ghế) và `name`, `unit_price` (cho combo) để báo cáo doanh thu không bị sai lệch khi bảng giá hoặc danh mục đổi sau này.
- **Ràng buộc toàn vẹn**: `booking_seats` có `UNIQUE (booking_id, seat_id)` và `price` trong `0..2147483647`; `booking_combos` kiểm tra `quantity > 0` và `unit_price` trong `0..2147483647`.

## 7. Phát hành vé và ghi nhận thanh toán (cinema_core)

```mermaid
erDiagram
    direction TB

    showtimes {
        uuid id PK
        timestamptz starts_at
    }

    seats {
        uuid id PK
        text row_label
        int seat_number
    }

    users {
        uuid id PK
        citext email UK
    }

    bookings {
        uuid id PK
        text code UK
    }

    tickets {
        uuid id PK
        uuid booking_id FK
        uuid showtime_id FK
        uuid seat_id FK
        text ticket_code UK
        text seat_label
        int price "VND"
        text status
        timestamptz checked_in_at "NULL"
        uuid checked_in_by FK "NULL"
    }

    booking_payments {
        uuid id PK
        uuid booking_id FK
        uuid payment_id UK "NULL, logic"
        int amount "VND"
        text status
    }

    showtimes ||--o{ tickets : "showtime_id"
    seats ||--o{ tickets : "seat_id"
    users |o--o{ tickets : "checked_in_by"
    bookings ||--o{ tickets : "booking_id"
    bookings ||--o{ booking_payments : "booking_id"
```

Cụm vé và bảng ánh xạ thanh toán phía `cinema_core` trong [004_booking.js](../../../services/api/migrations/004_booking.js) và [007_booking_payment_initiating.js](../../../services/api/migrations/007_booking_payment_initiating.js) gồm **2 thực thể chính** (`showtimes`, `seats`, `users`, `bookings` là stub) và **5 khóa ngoại thực sự**:

- **Chống bán trùng ghế ở tầng vé (`tickets`)**: chỉ mục duy nhất từng phần `uq_tickets_active_seat` trên `(showtime_id, seat_id) WHERE status <> 'cancelled'` bảo đảm mỗi ghế của một suất chỉ có tối đa một vé hiệu lực, đồng thời cho phép mở bán lại sau khi hủy đơn. Cột `status` mặc định `valid` (`tickets_status_check`: `valid`, `checked_in`, `cancelled`), `price` trong `0..2147483647`; bảng có thêm chỉ mục `(booking_id)` và `(showtime_id, status)`. Cột `checked_in_by` (`NULL`) ghi nhận nhân viên soát vé.
- **Ánh xạ giao dịch thanh toán và chống khởi tạo trùng (`booking_payments`)**: `amount` trong `0..2147483647`; `booking_payments_status_check` gồm 5 trạng thái (`initiating`, `pending`, `succeeded`, `failed`, `refunded`). Theo `007_booking_payment_initiating.js`, cột `payment_id` (`UNIQUE`) được cho phép `NULL` **chỉ khi** `status IN ('initiating', 'failed')` (ràng buộc `booking_payments_payment_id_check`) để hỗ trợ giữ chỗ giao dịch 3 pha trước khi gọi HTTP sang Payment Service, đồng thời chỉ mục duy nhất từng phần `uq_booking_payments_open` trên `(booking_id) WHERE status IN ('initiating', 'pending')` chặn một đặt chỗ mở đồng thời nhiều giao dịch đang xử lý. Tham chiếu logic giữa `booking_payments.payment_id` và `payments.id` được trình bày ở mục 8.

## 8. Giao dịch thanh toán, hoàn tiền và liên kết đặt chỗ (cinema_payment – cinema_core)

```mermaid
erDiagram
    direction TB

    bookings {
        uuid id PK "core"
        text code UK
        uuid confirmed_payment_id UK "NULL, logic"
    }

    payments {
        uuid id PK "payment"
        uuid booking_id "logic"
        int amount "VND"
        text currency
        text status
        text failure_reason "NULL"
    }

    refunds {
        uuid id PK "payment"
        uuid payment_id FK
        int amount "VND"
        text status
    }

    booking_payments {
        uuid id PK "core"
        uuid booking_id FK
        uuid payment_id UK "NULL, logic"
        text status
    }

    bookings ||..o{ payments : "booking_id"
    bookings |o..o| payments : "confirmed_payment_id"
    payments ||--o{ refunds : "payment_id"
    payments |o..o| booking_payments : "payment_id"
```

Sơ đồ này thể hiện hai bảng giao dịch của `cinema_payment` trong [001_payments.js](../../../services/payment/migrations/001_payments.js) cùng hai stub `bookings`, `booking_payments` từ `cinema_core` (quan hệ FK `booking_payments.booking_id -> bookings.id` đã được vẽ riêng ở mục 7), gồm **1 khóa ngoại thực sự** và **3 tham chiếu logic liên CSDL**:

- **Nội bộ `cinema_payment`**: `payments` mặc định `currency = 'VND'`, `status = 'pending'`, có chỉ mục `idx_payments_booking_id` cùng `chk_payments_amount_positive` (`amount > 0`) và `chk_payments_status` (`pending`, `succeeded`, `failed`, `refunded`). `refunds` giữ khóa ngoại thực sự duy nhất trong `cinema_payment` là `payment_id -> payments.id` (`ON DELETE CASCADE`), kèm chỉ mục `idx_refunds_payment_id`, `chk_refunds_amount_positive` (`amount > 0`) và `chk_refunds_status` (`pending`, `succeeded`, mặc định `pending`).
- **Ba tham chiếu logic giao dịch – đặt chỗ**: `payments.booking_id` (`NOT NULL`) trỏ logic về `bookings.id` (một đặt chỗ có thể có nhiều lượt thanh toán); `bookings.confirmed_payment_id` (`NULL UNIQUE`) liên kết tùy chọn `0..1 – 0..1` tới giao dịch đã xác nhận đơn; `booking_payments.payment_id` (`NULL UNIQUE` sau migration `007`) liên kết tùy chọn `0..1 – 0..1` giữa bản ghi đồng bộ tại Core và `payments.id` (bắt buộc khác `NULL` ngay khi chuyển sang `pending`, `succeeded` hoặc `refunded`).

## 9. Hàng đợi outbox và chống trùng webhook (cinema_payment – cinema_core)

```mermaid
erDiagram
    direction LR

    webhook_outbox {
        uuid id PK "payment"
        uuid event_id UK
        text type
        jsonb payload
        int attempts
        timestamptz next_attempt_at "NULL"
        timestamptz delivered_at "NULL"
    }

    webhook_events {
        uuid event_id PK "core"
        text type
        timestamptz received_at
    }

    webhook_outbox ||..o| webhook_events : "event_id"
```

Sơ đồ cuối ghép cặp `webhook_outbox` trong [001_payments.js](../../../services/payment/migrations/001_payments.js) (`cinema_payment`) với `webhook_events` trong [005_webhooks.js](../../../services/api/migrations/005_webhooks.js) (`cinema_core`) qua **tham chiếu logic liên CSDL thứ 4**:

- **Hàng đợi gửi lại phía Payment (`webhook_outbox`)**: lưu `payload` kiểu `jsonb` (chứa `bookingId`, `paymentId`, không đặt cột FK tới `payments`), `attempts` mặc định `0`, `next_attempt_at` mặc định `now()` (cho phép `NULL`) và `delivered_at` (`NULL` khi chưa gửi thành công). Chỉ mục từng phần `idx_webhook_outbox_pending` trên `(next_attempt_at) WHERE delivered_at IS NULL` giúp worker lấy nhanh các sự kiện cần gửi lại.
- **Chống xử lý trùng phía Core (`webhook_events`)**: chỉ gồm đúng 3 cột (`event_id PK`, `type`, `received_at DEFAULT now()`), không có `id`/`created_at`/`updated_at`, dùng để bỏ qua các webhook trùng `event_id` khi Payment thử gửi lại.

### Tổng hợp 4 tham chiếu logic liên CSDL (không có FK ở mức DB)

Do hai role `core_app` và `payment_app` bị cô lập hoàn toàn quyền truy cập giữa `cinema_core` và `cinema_payment`, mọi liên kết giữa hai dịch vụ chỉ tồn tại ở mức giá trị định danh:

| Cột nguồn (CSDL) | Đích logic (CSDL) | Tính bắt buộc & bản chất đồng bộ |
| --- | --- | --- |
| `payments.booking_id` (`cinema_payment`) | `bookings.id` (`cinema_core`) | `NOT NULL` — Core truyền `bookingId` qua API khi khởi tạo giao dịch thanh toán |
| `booking_payments.payment_id` (`cinema_core`, `NULL UNIQUE`) | `payments.id` (`cinema_payment`) | Tùy chọn hai đầu — `NULL` khi đang `initiating` hoặc `failed` trước khi nhận `paymentId`; bắt buộc khác `NULL` ở `pending`/`succeeded`/`refunded` |
| `bookings.confirmed_payment_id` (`cinema_core`, `NULL UNIQUE`) | `payments.id` (`cinema_payment`) | Tùy chọn hai đầu — ghi giao dịch đã xác nhận đơn để chặn cộng hoàn tiền sai cho giao dịch thừa |
| `webhook_events.event_id` (`cinema_core`, `PK`) | `webhook_outbox.event_id` (`cinema_payment`, `UNIQUE`) | Đích tùy chọn `0..1` — đối chiếu khóa chống phát lại khi nhận webhook ký HMAC |

## 10. Ràng buộc cốt lõi và đối chiếu thực tế với đặc tả

### Tổng hợp tiện ích mở rộng, ràng buộc và chỉ mục trọng yếu

| Thành phần | Vị trí áp dụng | Mục đích kỹ thuật |
| --- | --- | --- |
| Extension `citext`, `btree_gist`, `pg_trgm` | `cinema_core` (và `citext`, `pg_trgm` ở `cinema_payment` cục bộ) | Email không phân biệt hoa – thường, chống trùng lịch phòng, tìm kiếm gần đúng |
| `users_role_cinema_check` | `users` (`002_users.js`) | Bắt buộc chỉ `staff`/`manager` mới có `cinema_id` |
| `showtimes_no_room_overlap` | `showtimes` (`003_catalog.js`) | `EXCLUDE USING gist` với khoảng nửa mở `[)` trên `(starts_at, blocked_until)` cho suất chưa hủy |
| `price_rules_unique_scope` | `price_rules` (`003_catalog.js`) | `UNIQUE NULLS NOT DISTINCT` bảo vệ tính duy nhất cho cả quy tắc giá mặc định (`cinema_id IS NULL`) |
| `movies_title_search_idx` | `movies` (`003_catalog.js`) | Chỉ mục `GIN (title_search gin_trgm_ops)` cho autocomplete không dấu |
| `seat_holds_owner_check` + `UNIQUE (showtime_id, seat_id)` | `seat_holds` (`004_booking.js`) | Mỗi ghế chỉ bị giữ bởi một phiên (user hoặc guest) tại một thời điểm |
| `uq_tickets_active_seat` | `tickets` (`004_booking.js`) | Partial unique index `(showtime_id, seat_id) WHERE status <> 'cancelled'` chống bán trùng ghế |
| `uq_booking_payments_open` + `booking_payments_payment_id_check` | `booking_payments` (`007_booking_payment_initiating.js`) | Chặn trùng giao dịch đang mở (`initiating`/`pending`) cho cùng `booking_id` và chỉ cho phép `payment_id IS NULL` ở `initiating`/`failed` |
| `bookings_refund_due_amount_check` | `bookings` (`008_booking_refund_due.js`) | Bảo đảm `0 <= refund_due_amount <= total_amount` để job `retryPendingRefunds` thử hoàn tiền lại an toàn sau hủy đơn |
| `idx_webhook_outbox_pending` | `webhook_outbox` (`001_payments.js`) | Partial index `(next_attempt_at) WHERE delivered_at IS NULL` cho worker gửi lại webhook |

### Điểm khác biệt thực tế tại `1748571` so với đặc tả `04-database.md`

So với bản thiết kế rút gọn trong [04-database.md](../../spec/04-database.md), các migration thực tế tại commit `1748571` có các chi tiết bổ sung hoặc siết chặt đáng chú ý sau:

1. **Bổ sung 3 migration `006`, `007` và `008`**: đặc tả `04-database.md` hiện mới liệt kê từ `001_cinemas` đến `005_webhooks`, trong khi mã nguồn thực tế đã có thêm `006_booking_confirmed_payment.js` (`bookings.confirmed_payment_id` chống cộng hoàn tiền sai cho giao dịch thừa), `007_booking_payment_initiating.js` (trạng thái `initiating`, `payment_id NULL` có điều kiện và `uq_booking_payments_open` chống khởi tạo giao dịch trùng) và `008_booking_refund_due.js` (`bookings.refund_due_amount` phục vụ thử lại hoàn tiền khi hủy đơn `confirmed`).
2. **Siết ràng buộc ở bảng `refunds` (`001_payments.js`)**: migration thực tế bổ sung `ON DELETE CASCADE`, `CHECK (amount > 0)` (`chk_refunds_amount_positive`) và chỉ mục `idx_refunds_payment_id` mà bản tóm tắt trong spec chưa ghi rõ.
3. **Ràng buộc giá trị tiền và `NOT NULL` tường minh ở `004_booking.js`**: toàn bộ các cột số tiền (`seat_amount`, `combo_amount`, `total_amount`, `refund_amount`, `price`, `unit_price`, `amount`) đều khai báo `NOT NULL` và `CHECK (... BETWEEN 0 AND 2147483647)`.
4. **Chi tiết kỹ thuật nhỏ đã chốt ở migration**: `movie_genres` có thêm `created_at`/`updated_at`; `showtimes_no_room_overlap` chỉ định tường minh khoảng nửa mở `'[)'`; `refresh_tokens.replaced_by` được quản lý như tham chiếu logic không có FK tự tham chiếu; `cinema_payment` cục bộ trong `01-init.sh` chỉ bật `citext` và `pg_trgm` (không bật `btree_gist`).
