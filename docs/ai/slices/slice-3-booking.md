# Mảng 3 – Chọn ghế và đặt vé (40 giờ)

Người phụ trách: **HQK** (nhóm xác nhận ngày 29/12/2026). Trạng thái task: xem [task-board](../task-board.md); trạng thái source/PR: xem [project-status](../project-status.md).

## Mục tiêu

Luồng quan trọng nhất của hệ thống: xem sơ đồ ghế, giữ ghế, tạo đặt chỗ, thanh toán, nhận vé; guest và customer đều dùng được; tra cứu và hủy vé. Đây là mảng khó nhất về logic đồng thời và chiếm nhiều điểm chức năng nhất.

## Task

BE: 3.1, 3.2, 3.3, 3.4, 3.5, 3.6. FE: 5.4, 5.5b, 5.6, 6.5b. Test và báo cáo: 7.4, 8.3, 8.4. Chi tiết và tuần dự kiến: `docs/ai/task-board.md`.

## Đọc trước

- `docs/spec/02-business-rules.md`: mục 4 (ghế lẻ), 5 (giữ ghế), 6 (giá), 7 (đặt chỗ, thanh toán, vé), 8 (tra cứu, hủy).
- `docs/spec/03-api-contract.md`: mục 4 (chọn ghế và đặt vé), mục 6 (mẫu JSON), mục 7 (Payment, webhook).
- `docs/spec/04-database.md`: nhóm bảng Giữ ghế, đặt chỗ, vé; mục 5 (truy vấn trạng thái ghế).
- `docs/ai/security-checklist.md`: mục 3 (IDOR), 6 (chống giữ ghế ảo), 8 (che dữ liệu).
- `docs/ai/testing-guide.md`: mục 2 (test xung đột giữ ghế).
- `docs/ai/interfaces.md`: các dòng chủ sở hữu "Mảng 3".

## Bạn sở hữu

- Endpoint: `/showtimes/:id/seats`, `/showtimes/:id/holds`, `/holds/:holdId`, `/bookings` (tạo, xem, danh sách quản trị, hủy hộ), `/bookings/:id/payments` và `.../simulate` (phía Core), `/guest/bookings/*`, `/me/bookings/*`.
- Bảng: `seat_holds`, `bookings`, `booking_seats`, `booking_combos`, `tickets`, `booking_payments`.
- Hàm dùng chéo: `booking.service` (`confirmPayment`, `markPaymentFailed`, `markRefunded`), `packages/shared/seatRules`.
- Front-end: `SeatMap`, `BookingProvider`, trang chọn ghế, trang `/checkout`, guest checkout, trang tra cứu, trang quản lý đặt chỗ của admin và manager.
- Migration `004_booking` và seed `seeds/03_bookings.js` (đặt chỗ quá khứ để báo cáo có số liệu, đặt chỗ cho vài suất sắp chiếu). Seed này chạy cuối cùng vì cần suất chiếu, ghế và người dùng đã có.

## Phụ thuộc

- Cần từ mảng 2: schema và seed suất chiếu, phòng, ghế (2 ngày đầu); `getPriceMap`, `getShowtimeForSale` (tuần 1–2). Chưa có thì dùng stub trả dữ liệu cố định.
- Cần từ mảng 1: middleware và `lib/api.js`, `lib/format.js`.
- Cần từ mảng 4: `payment-client`, `notification-client`, webhook handler gọi vào `booking.service`. Chưa có thì stub: `createPayment` trả `paymentId` giả, và có endpoint `simulate` gọi thẳng `confirmPayment` trong môi trường dev.
- Cấp cho mảng 4: `confirmPayment` và hai hàm còn lại (tuần 2); dữ liệu vé và đặt chỗ cho check-in và báo cáo; trang vé cần dữ liệu `tickets` từ `GET /bookings/:id`.

## Thứ tự gợi ý

1. Tuần 1: 3.1, 3.2 (trả sơ đồ ghế), 3.4 (hàm thuần khiết kèm unit test), 5.4 (SeatMap dùng dữ liệu giả).
2. Tuần 2: 3.3 (giữ ghế, quan trọng nhất, làm sớm), 3.5 (tạo đặt chỗ), 5.5b (BookingProvider, form, đếm ngược). Giữa tuần: ghép với FE thật.
3. Tuần 3: 3.6, 5.6, 6.5b, E2E (7.4), số liệu hiệu năng (8.3), README và demo (8.4).

## Tiêu chí hoàn thành

- Hai request đồng thời giữ cùng ghế: đúng một request thành công, request kia nhận 409 `SEAT_UNAVAILABLE`. Có test chứng minh.
- Giữ ghế hết hạn sau 10 phút thì ghế trống lại; FE đếm ngược theo `expiresAt` từ server và quay về chọn ghế khi hết giờ.
- Quy tắc ghế lẻ và tối đa 8 ghế được kiểm tra ở cả FE (cảnh báo) và BE (422).
- Giá do server tính, đặt chỗ lưu snapshot giá; FE chỉ hiển thị.
- Luồng đầy đủ chạy được cho cả customer và guest: chọn ghế, bắp nước, thông tin, thanh toán giả lập, nhận vé QR, tra cứu bằng mã.
- Webhook trùng `event_id` không tạo thêm vé; ràng buộc duy nhất của `tickets` ngăn bán trùng ghế.
- Hủy vé đúng chính sách (còn từ 4 giờ trở lên, chưa soát vé), hoàn tiền qua Payment, ghế trả lại.
- Customer chỉ thấy đặt chỗ của mình, guest chỉ thấy đặt chỗ của mình qua `X-Guest-Token` hoặc `code` + `email`; trang tra cứu che dữ liệu.
- OpenAPI và README module booking được cập nhật.

## Test cần viết

- Unit: quy tắc ghế lẻ (nhiều trường hợp biên: sát tường, sát lối đi, ghế đôi, khoảng trống đã có sẵn), `calculateTotals`, reducer của `BookingProvider`, sinh mã đặt chỗ và mã vé; mỗi module ≥ 8 case.
- Tích hợp: giữ ghế (thành công, 409, 422, hết hạn), tạo đặt chỗ (hold hết hạn thì 409 `HOLD_EXPIRED`), xác nhận thanh toán và tạo vé, webhook trùng, hủy (đủ điều kiện và không đủ), tra cứu guest (sai mã và sai email cùng trả 404), IDOR giữa hai customer.
- Test đồng thời cho giữ ghế (xem `testing-guide.md`).
- Component: SeatMap (ghế đã bán, đã giữ không chọn được; chọn quá 8 ghế bị chặn; cảnh báo ghế lẻ).
- E2E (7.4): 5 luồng nghiệp vụ.

## Lỗi dễ mắc

- Giữ ghế bằng "kiểm tra rồi chèn" không trong transaction, dẫn tới đặt trùng. Dùng transaction và ràng buộc `UNIQUE (showtime_id, seat_id)`, bắt lỗi trùng để trả 409.
- Quên xóa các dòng giữ ghế đã hết hạn của ghế cần giữ trước khi chèn.
- Tin vào số tiền hoặc giá FE gửi lên.
- Không phân biệt `held` của người khác với `heldByMe`.
- Để `confirmPayment` không idempotent, nhận webhook hai lần tạo hai bộ vé.
- Đếm ngược ở FE bằng giờ máy thay vì `serverTime` và `expiresAt`.
- Trả lộ email, số điện thoại đầy đủ ở trang tra cứu.

## Prompt khởi động mẫu

```text
Đọc AGENTS.md, docs/ai/slices/slice-3-booking.md và docs/ai/interfaces.md.
Tôi làm mảng 3, task 3.3: giữ ghế có thời hạn, xung đột 409, giải phóng ghế hết hạn.
Tóm tắt phạm vi và nêu kế hoạch (file, transaction, ràng buộc DB, các case lỗi, test đồng thời). Chưa viết code.
```
