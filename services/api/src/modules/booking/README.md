# Module Booking — chọn ghế, giữ ghế, đặt chỗ, thanh toán, tra cứu và hủy vé (task 3.1–3.6)

## Chức năng

- Trạng thái sơ đồ ghế theo suất chiếu (`seat-status.*`).
- Giữ và nhả ghế có thời hạn 10 phút (`HOLD_TTL_SECONDS=600`), tối đa 8 ghế/lần, kiểm tra quy tắc ghế lẻ (`seat-hold.*`).
- Tạo đặt chỗ cho `guest` và `customer` với mã 8 ký tự (`booking-codes.js`), snapshot giá vé và combo do server tính (số nguyên VND), che email/SĐT khi tra cứu (`masking.js`).
- Khởi tạo/mô phỏng thanh toán 3 pha qua `paymentClient` (không gọi HTTP trong transaction, không tự retry `createPayment`); xử lý webhook xác nhận, phát hành mã vé 20 ký tự, hoàn tiền và job hết hạn (`booking-expiry-job.js`).
- Tra cứu/hủy vé cho khách vãng lai (`code` + `email`), lịch sử/hủy vé cho `customer`, danh sách và hủy hộ cho `manager` (theo `cinemaScope`) / `admin`.

## Endpoint (tiền tố `/api/v1`)

| Method | Path | Quyền / Rate limit | Ghi chú |
| --- | --- | --- | --- |
| `GET` | `/showtimes/:id/seats` | Công khai (tùy chọn JWT / `X-Guest-Token`) | Trả sơ đồ ghế kèm trạng thái (`available`, `held`, `heldByMe`, `sold`) |
| `POST` | `/showtimes/:showtimeId/holds` | Guest / Customer | Giữ ghế có hạn; cấp `guestToken` cho khách mới |
| `DELETE` | `/holds/:holdId` | Guest / Customer (chủ hold) | Nhả giữ ghế |
| `POST` | `/bookings` | Guest / Customer + rate limit | Tạo đơn `pending_payment` (idempotent theo `holdId`) |
| `GET` | `/bookings/:id` | Chủ đơn, `manager` đúng rạp, `admin` | Chi tiết đặt chỗ kèm `tickets` khi `confirmed` |
| `POST` | `/bookings/:id/payments` | Guest / Customer (chủ đơn) + rate limit | Khởi tạo giao dịch thanh toán (tái dùng `pending`) |
| `POST` | `/bookings/:id/payments/:paymentId/simulate` | Guest / Customer (chủ đơn) | Mô phỏng kết quả (`success` \| `failed`) |
| `POST` | `/guest/bookings/lookup` | Công khai + rate limit 5 req/phút/IP | Tra cứu bằng `code` + `email` (sai đều trả `404`) |
| `POST` | `/guest/bookings/cancel` | Công khai + rate limit 5 req/phút/IP | Hủy đặt chỗ theo chính sách (`>= 4h`, chưa soát vé) |
| `GET` | `/me/bookings` | `customer` | Lịch sử đặt vé có phân trang |
| `GET` | `/me/bookings/:id` | `customer` (chủ đơn) | Chi tiết đặt vé của mình |
| `POST` | `/me/bookings/:id/cancel` | `customer` (chủ đơn) | Hủy đặt vé của mình |
| `GET` | `/bookings` | `manager` (rạp mình) / `admin` | Danh sách quản trị (lọc, phân trang, sắp xếp) |
| `POST` | `/bookings/:id/cancel` | `manager` (rạp mình) / `admin` | Hủy hộ khách theo chính sách (`Cache-Control: no-store`) |

## Bảng dữ liệu (`migrations/004_booking.js`, `006`, `007`, `008`)

- `seat_holds`: lượt giữ ghế tạm thời theo `(showtime_id, seat_id)`, gắn `user_id` hoặc `guest_token_hash`, `booking_id` và `expires_at`.
- `bookings`: đơn đặt chỗ (`code` duy nhất, `status`, snapshot tiền, `refund_amount`, `refund_due_amount`, `confirmed_payment_id`, mốc `expires_at`/`confirmed_at`/`cancelled_at`).
- `booking_seats`: snapshot từng ghế đã đặt (`seat_label`, `seat_type`, `price`).
- `booking_combos`: snapshot combo đã đặt (`name`, `quantity`, `unit_price`).
- `tickets`: vé điện tử (`ticket_code` duy nhất, `status`: `valid` \| `checked_in` \| `cancelled`, `checked_in_at`, `checked_in_by` nullable).
- `booking_payments`: lịch sử giao dịch thanh toán gắn `booking_id` (`initiating` \| `pending` \| `succeeded` \| `failed` \| `refunded`).

## Cách kiểm thử

Chạy với `NODE_ENV=test` và `TEST_DATABASE_URL` trỏ tới CSDL test riêng (`cinema_core_test`):

```bash
npm test --workspace=services/api -- booking-codes booking-schema seat-changes seat-layout
npm test --workspace=services/api -- seat-status seat-hold seat-wiring
npm test --workspace=services/api -- booking-migration booking-repository booking-create booking-payments booking-confirm booking-cancel booking-expiry-job booking.routes
```
