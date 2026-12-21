# Cơ sở dữ liệu

Hai CSDL PostgreSQL 17: `cinema_core` (dịch vụ lõi) và `cinema_payment` (dịch vụ thanh toán). Notification không có CSDL. Mỗi service chỉ có quyền trên CSDL của chính nó. Trên máy (Docker Compose) là hai database riêng; trên Render gói free chỉ có một database, nên bản cloud dùng một database với hai schema \`core\` và \`payment\` kèm role riêng (mục 7). Schema dưới đây là bản thiết kế chốt cho migration Knex; viết dạng SQL rút gọn để dễ đọc, khi viết migration thì chuyển sang Knex. Người nhận mục 8.2 dùng tab này để vẽ ERD cho báo cáo.

Quy ước: khóa chính `id uuid default gen_random_uuid()`, các cột `created_at`, `updated_at` kiểu `timestamptz NOT NULL default now()` (không ghi lại ở từng bảng cho gọn), enum viết bằng `text` + `CHECK`.

## 1. Tiện ích mở rộng (extension)

```sql
CREATE EXTENSION IF NOT EXISTS citext;      -- email không phân biệt hoa thường
CREATE EXTENSION IF NOT EXISTS btree_gist;  -- ràng buộc EXCLUDE chống trùng lịch phòng
CREATE EXTENSION IF NOT EXISTS pg_trgm;     -- tìm kiếm gần đúng cho autocomplete
```

Tìm không dấu: lưu thêm cột `title_search` (chữ thường, đã bỏ dấu tiếng Việt, tính ở tầng ứng dụng khi ghi) rồi đánh chỉ mục `gin_trgm_ops` trên cột đó. Truy vấn cũng bỏ dấu từ khóa trước khi so khớp.

## 2. Cơ sở dữ liệu `cinema_core`

### Tài khoản

```sql
cinemas      (id, name UNIQUE NOT NULL, address, city, phone)

users        (id, email citext UNIQUE NOT NULL, password_hash NOT NULL, full_name NOT NULL, phone,
              role text NOT NULL CHECK (role IN ('customer','staff','manager','admin')) DEFAULT 'customer',
              cinema_id REFERENCES cinemas NULL,
              status text NOT NULL CHECK (status IN ('pending_verification','active','locked')) DEFAULT 'pending_verification',
              failed_login_count int NOT NULL DEFAULT 0, locked_until timestamptz, email_verified_at timestamptz,
              CHECK ((role IN ('staff','manager')) = (cinema_id IS NOT NULL)))

user_tokens  (id, user_id NOT NULL REFERENCES users ON DELETE CASCADE,
              purpose text NOT NULL CHECK (purpose IN ('email_verification','password_reset')),
              token_hash UNIQUE NOT NULL, expires_at NOT NULL, used_at)

refresh_tokens (id, user_id NOT NULL REFERENCES users ON DELETE CASCADE, family_id uuid NOT NULL,
              token_hash UNIQUE NOT NULL, expires_at NOT NULL, revoked_at, replaced_by uuid,
              created_ip, user_agent)
-- chỉ mục: refresh_tokens(family_id), refresh_tokens(user_id)
```

Trong nhóm tài khoản, các cột bắt buộc được ghi `NOT NULL` rõ như trên. `role`
mặc định `customer`, `failed_login_count` mặc định 0, `status` mặc định
`pending_verification` khi insert bỏ trường này. Truyền `status = NULL` vẫn bị
từ chối bởi `NOT NULL`. Service đăng ký công khai vẫn gán rõ `pending_verification`
theo quy tắc nghiệp vụ; default ở DB là lớp bảo vệ bổ sung, không tự xác thực email.
`phone`, `cinema_id`, `locked_until`, `email_verified_at`, `used_at`, `revoked_at`,
`replaced_by`, `created_ip`, `user_agent` cho phép NULL theo từng bảng. Mọi bảng
vẫn có `created_at`, `updated_at NOT NULL DEFAULT now()` theo quy ước đầu tài liệu.
Không suy diễn quy ước NULL của nhóm này sang các bảng thuộc mảng khác.

### Danh mục

```sql
rooms        (id, cinema_id REFERENCES cinemas, name NOT NULL,
              status text CHECK (status IN ('active','inactive')) DEFAULT 'active',
              UNIQUE (cinema_id, name))

seats        (id, room_id REFERENCES rooms ON DELETE CASCADE, row_label text NOT NULL, seat_number int NOT NULL,
              type text CHECK (type IN ('standard','vip','couple')), col_span int CHECK (col_span IN (1,2)) DEFAULT 1,
              UNIQUE (room_id, row_label, seat_number))

genres       (id, name UNIQUE)

movies       (id, title NOT NULL, title_search NOT NULL, original_title, synopsis,
              duration_minutes int CHECK (duration_minutes > 0), release_date date, poster_url, trailer_url,
              age_rating text CHECK (age_rating IN ('P','K','T13','T16','T18')),
              status text CHECK (status IN ('coming_soon','now_showing','ended')))
-- chỉ mục: GIN (title_search gin_trgm_ops), (status, release_date DESC)

movie_genres (movie_id REFERENCES movies ON DELETE CASCADE, genre_id REFERENCES genres, PRIMARY KEY (movie_id, genre_id))

showtimes    (id, movie_id REFERENCES movies, room_id REFERENCES rooms,
              starts_at timestamptz NOT NULL, ends_at timestamptz NOT NULL,
              blocked_until timestamptz NOT NULL,  -- ends_at + 15 phút dọn phòng, ứng dụng tự tính
              format text CHECK (format IN ('2D','3D','IMAX')),
              language_mode text CHECK (language_mode IN ('subtitled','dubbed')),
              status text CHECK (status IN ('draft','on_sale','started','completed','cancelled')) DEFAULT 'draft',
              created_by REFERENCES users NULL,  -- cho phép NULL để seed danh mục chạy trước seed người dùng
              EXCLUDE USING gist (room_id WITH =, tstzrange(starts_at, blocked_until) WITH &&) WHERE (status <> 'cancelled'))
-- chỉ mục: (starts_at), (movie_id, starts_at), (room_id, starts_at), (status, starts_at)

price_rules  (id, cinema_id REFERENCES cinemas NULL,  -- NULL là quy tắc mặc định cho mọi rạp
              format text, seat_type text, day_type text CHECK (day_type IN ('weekday','weekend')),
              price int CHECK (price > 0),
              UNIQUE NULLS NOT DISTINCT (cinema_id, format, seat_type, day_type))

combos       (id, name NOT NULL, description, price int CHECK (price >= 0), image_url, is_active bool DEFAULT true)
```

### Giữ ghế, đặt chỗ, vé

```sql
seat_holds   (id, hold_id uuid NOT NULL,   -- gom các ghế của cùng một lần giữ
              showtime_id REFERENCES showtimes, seat_id REFERENCES seats,
              user_id REFERENCES users NULL, guest_token_hash text NULL,
              booking_id REFERENCES bookings NULL, expires_at timestamptz NOT NULL,
              UNIQUE (showtime_id, seat_id),
              CHECK (user_id IS NOT NULL OR guest_token_hash IS NOT NULL))
-- chỉ mục: (hold_id), (expires_at)

bookings     (id, code text UNIQUE NOT NULL,
              user_id REFERENCES users NULL, guest_token_hash text NULL,
              contact_name NOT NULL, contact_email citext NOT NULL, contact_phone NOT NULL,
              showtime_id REFERENCES showtimes,
              status text CHECK (status IN ('pending_payment','confirmed','cancelled','expired')),
              seat_amount int, combo_amount int, total_amount int, refund_amount int DEFAULT 0,
              expires_at timestamptz NOT NULL, confirmed_at, cancelled_at)
-- chỉ mục: (user_id, created_at DESC), (showtime_id, status), (status, expires_at), (contact_email)

booking_seats  (id, booking_id REFERENCES bookings ON DELETE CASCADE, seat_id REFERENCES seats,
              seat_label text, seat_type text, price int,        -- giá chụp lại lúc đặt
              UNIQUE (booking_id, seat_id))

booking_combos (id, booking_id REFERENCES bookings ON DELETE CASCADE, combo_id REFERENCES combos,
              name text, quantity int CHECK (quantity > 0), unit_price int)

tickets      (id, booking_id REFERENCES bookings, showtime_id REFERENCES showtimes, seat_id REFERENCES seats,
              ticket_code text UNIQUE NOT NULL, seat_label text, price int,
              status text CHECK (status IN ('valid','checked_in','cancelled')) DEFAULT 'valid',
              checked_in_at timestamptz, checked_in_by REFERENCES users NULL)
CREATE UNIQUE INDEX uq_tickets_active_seat ON tickets (showtime_id, seat_id) WHERE status <> 'cancelled';
-- chỉ mục: (booking_id), (showtime_id, status)

booking_payments (id, booking_id REFERENCES bookings, payment_id uuid UNIQUE,  -- id do Payment service cấp
              amount int, status text CHECK (status IN ('pending','succeeded','failed','refunded')))

webhook_events (event_id uuid PRIMARY KEY, type text, received_at timestamptz DEFAULT now())  -- chống xử lý lặp
```

## 3. Cơ sở dữ liệu `cinema_payment`

```sql
payments     (id, booking_id uuid NOT NULL, amount int CHECK (amount > 0), currency text DEFAULT 'VND',
              status text CHECK (status IN ('pending','succeeded','failed','refunded')), failure_reason)
-- chỉ mục: (booking_id)

refunds      (id, payment_id REFERENCES payments, amount int, status text CHECK (status IN ('pending','succeeded')))

webhook_outbox (id, event_id uuid UNIQUE, type text, payload jsonb NOT NULL,
              attempts int DEFAULT 0, next_attempt_at timestamptz, delivered_at timestamptz)
-- chỉ mục từng phần: (next_attempt_at) WHERE delivered_at IS NULL
```

`booking_id` ở Payment chỉ là một giá trị tham chiếu, không có khóa ngoại sang CSDL của Core.

## 4. Quan hệ chính (dùng để vẽ ERD)

- `cinemas` 1–n `rooms` 1–n `seats`; `cinemas` 1–n `users` (chỉ staff, manager).
- `movies` n–n `genres` qua `movie_genres`; `movies` 1–n `showtimes`; `rooms` 1–n `showtimes`.
- `showtimes` 1–n `seat_holds`, `bookings`, `tickets`.
- `users` 1–n `bookings` (không bắt buộc, vì khách vãng lai không có tài khoản).
- `bookings` 1–n `booking_seats`, `booking_combos`, `tickets`, `booking_payments`.
- `combos` 1–n `booking_combos`; `seats` 1–n `booking_seats`, `tickets`, `seat_holds`.
- `payments` 1–n `refunds` (CSDL Payment); `booking_payments.payment_id` trỏ sang `payments.id` bằng giá trị, không bằng khóa ngoại.

## 5. Truy vấn trạng thái ghế

Ghế `sold` khi có vé chưa hủy; `held` khi có dòng giữ ghế chưa hết hạn; còn lại là `available`. Việc nhận ra ghế của chính người đang xem (`heldByMe`) làm ở tầng ứng dụng bằng cách so chủ của dòng giữ ghế.

```sql
SELECT s.id, s.row_label, s.seat_number, s.type, s.col_span,
       CASE WHEN t.id IS NOT NULL THEN 'sold'
            WHEN h.id IS NOT NULL THEN 'held'
            ELSE 'available' END AS status,
       h.user_id, h.guest_token_hash
FROM showtimes st
JOIN seats s ON s.room_id = st.room_id
LEFT JOIN tickets t     ON t.showtime_id = st.id AND t.seat_id = s.id AND t.status <> 'cancelled'
LEFT JOIN seat_holds h  ON h.showtime_id = st.id AND h.seat_id = s.id AND h.expires_at > now()
WHERE st.id = :showtimeId
ORDER BY s.row_label, s.seat_number;
```

Mục tiêu: dưới 100 ms với phòng 100 ghế; dùng `EXPLAIN ANALYZE` đưa kết quả vào báo cáo.

## 6. Hiệu năng và vận hành CSDL

- Mọi danh sách phân trang, `pageSize` tối đa 100; tránh truy vấn N+1 (lấy thể loại, ghế, combo bằng một truy vấn gộp).
- Cột dùng để lọc, sắp xếp, nối bảng đều có chỉ mục như đã liệt kê; thêm chỉ mục khi `EXPLAIN ANALYZE` cho thấy quét tuần tự trên bảng lớn.
- Knex dùng connection pool nhỏ (`min 0`, `max 5` mỗi service); đặt `statement_timeout` (mặc định 5 giây) cho role của ứng dụng.
- Migration viết thành các file nhỏ theo thứ tự ở mục 8; mỗi file có `up` và `down` chạy được. Seed viết để chạy lặp lại không lỗi (xem tab Môi trường và dữ liệu mẫu).
- Không bao giờ trả cột `password_hash`, `token_hash`, `guest_token_hash` ra API; DTO chỉ chọn trường được phép.

## 7. Bản cloud trên Render: một database, hai schema

Gói free của Render chỉ cho một database. Cả nhóm dùng một database, tách thành hai schema `core` (Core API) và `payment` (Payment), mỗi schema một role riêng; role của service này không đọc được schema của service kia, nên vẫn đúng yêu cầu “mỗi service chỉ đọc ghi CSDL của chính nó”. Extension nằm ở schema `public` dùng chung.

Chạy script sau **một lần** bằng tài khoản quản trị của Render Postgres (dùng External Database URL từ máy, bằng `psql`). Khi chạy Docker Compose trên máy, script khởi tạo của Postgres cũng tạo extension, còn database vẫn là `cinema_core` và `cinema_payment` với schema `public`.

```sql
CREATE EXTENSION IF NOT EXISTS citext;
CREATE EXTENSION IF NOT EXISTS btree_gist;
CREATE EXTENSION IF NOT EXISTS pg_trgm;

CREATE SCHEMA core;
CREATE SCHEMA payment;

CREATE ROLE core_app LOGIN PASSWORD '<sinh bằng openssl rand -hex 24>';
CREATE ROLE payment_app LOGIN PASSWORD '<sinh bằng openssl rand -hex 24>';

GRANT USAGE, CREATE ON SCHEMA core TO core_app;
GRANT USAGE, CREATE ON SCHEMA payment TO payment_app;
GRANT USAGE ON SCHEMA public TO core_app, payment_app;   -- dùng được extension, không tạo được gì ở public
REVOKE CREATE ON SCHEMA public FROM PUBLIC;

ALTER ROLE core_app SET search_path = core, public;
ALTER ROLE payment_app SET search_path = payment, public;
ALTER ROLE core_app SET statement_timeout = '5s';
ALTER ROLE payment_app SET statement_timeout = '5s';
```

Ngày đầu tiên cần chạy thử `CREATE EXTENSION` trên Render Postgres để chắc ba extension dùng được; nếu không dùng được, báo nhóm để đổi cách chống trùng lịch phòng và tìm kiếm.

Cấu hình Knex đọc schema từ biến môi trường `DB_SCHEMA` (`core` hoặc `payment` trên cloud, `public` trên máy), nên cùng một code chạy ở cả hai nơi:

```js
// knexfile.js của services/api (services/payment tương tự)
export default {
  client: 'pg',
  connection: {
    connectionString: env.DATABASE_URL,
    ssl: env.DB_SSL ? { rejectUnauthorized: false } : false,
  },
  searchPath: [env.DB_SCHEMA, 'public'],
  pool: { min: 0, max: 5 },
  migrations: { directory: './migrations', schemaName: env.DB_SCHEMA },
};
```

Bảng `knex_migrations` của mỗi service nằm trong schema của chính service đó nhờ `schemaName`. Chi tiết biến môi trường và các giới hạn của gói free nằm ở tab Môi trường và dữ liệu mẫu, mục 7.

## 8. Ai cài đặt gì: PostgreSQL, Knex, migration, seed

Mảng 4 dựng nền (PostgreSQL, Knex, script) để cả nhóm dùng; mỗi mảng tự viết migration và seed cho bảng của mình theo đúng thứ tự dưới đây. Mảng khác không tự sửa `knexfile.js` hay script chung; cần đổi thì gửi một PR nhỏ cho mảng 4 duyệt.

| Việc | Ai làm | Khi nào |
| :-- | :-- | :-- |
| PostgreSQL trong Docker Compose: script khởi tạo tạo hai database `cinema_core`, `cinema_payment`, extension và role riêng | Mảng 4 (task 0.2) | Ngày 1 đến 2 |
| Knex cho `services/api` và `services/payment`: `knexfile.js`, module kết nối `src/db.js`, `knexSnakeCaseMappers`, đọc `DATABASE_URL`, `DB_SCHEMA`, `DB_SSL`, pool, `statement_timeout` | Mảng 4 (task 0.2) | Ngày 1 đến 2 |
| Script npm `migrate`, `migrate:rollback`, `seed`; entrypoint chạy migrate rồi seed; CSDL test `cinema_core_test` và lệnh dựng lại | Mảng 4 (task 0.2, 0.3) | Ngày 1 đến 3 |
| Script SQL tạo schema và role trên Render (mục 7) | Mảng 4 (task 0.4) | Tuần 1 (bản khung), tuần 3 (database cuối) |
| Migration và seed của từng bảng | Mảng sở hữu bảng đó | Theo thứ tự bên dưới |

### Thứ tự migration

Knex chạy migration theo tên file tăng dần. Thứ tự do các khóa ngoại quyết định: `users.cinema_id` tham chiếu `cinemas`, `showtimes.created_by` tham chiếu `users`, các bảng đặt chỗ tham chiếu `showtimes`, `seats`, `users`.

| File (`services/api/migrations`) | Nội dung | Mảng |
| :-- | :-- | :-- |
| `001_cinemas` | `cinemas` | 2 |
| `002_users` | `users`, `user_tokens`, `refresh_tokens` | 1 |
| `003_catalog` | `rooms`, `seats`, `genres`, `movies`, `movie_genres`, `showtimes`, `price_rules`, `combos` | 2 |
| `004_booking` | `seat_holds`, `bookings`, `booking_seats`, `booking_combos`, `tickets`, `booking_payments` | 3 |
| `005_webhooks` | `webhook_events` | 4 |

Payment có migration riêng trong `services/payment/migrations`: `001_payments` (`payments`, `refunds`, `webhook_outbox`), mảng 4 viết.

### Thứ tự seed

Seed chạy theo tên file tăng dần. Người dùng staff và manager phải gắn với cụm rạp, nên danh mục chạy **trước** người dùng; đặt chỗ cần cả hai nên chạy cuối. Vì vậy `showtimes.created_by` để NULL trong seed danh mục.

| File (`services/api/seeds`) | Nội dung | Mảng |
| :-- | :-- | :-- |
| `01_catalog.js` | `cinemas`, `rooms`, `seats`, `genres`, `movies`, `showtimes`, `price_rules`, `combos` | 2 |
| `02_users.js` | 7 tài khoản demo; staff và manager tìm cụm rạp theo `cinemas.name` | 1 |
| `03_bookings.js` | Đặt chỗ và vé của 14 ngày trước, vài đặt chỗ cho suất sắp chiếu (số ngẫu nhiên cố định `42`) | 3 |

Mỗi seed dùng khóa tự nhiên để upsert (`cinemas.name`, `genres.name`, `movies.title`, `users.email`) nên chạy lại nhiều lần không lỗi và không tạo trùng. Seed không đụng vào bảng của mảng khác ngoài việc đọc khóa tự nhiên để lấy id.
