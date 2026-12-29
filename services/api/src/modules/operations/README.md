# Module Operations — soát vé (check-in), danh sách khán giả và báo cáo (task 3.7, 3.8)

## Chức năng

- Soát vé theo `ticketCode` trong cửa sổ từ 60 phút trước giờ chiếu đến hết suất (`check-in.service.js`).
- Chống quét trùng (`409 TICKET_ALREADY_USED`), kiểm tra trạng thái đặt chỗ/suất chiếu và phạm vi cụm rạp (`scopeToCinema` — ngoài phạm vi trả `404`).
- Liệt kê khán giả của suất chiếu có che thông tin cá nhân (`maskContactName`, `maskEmail`, `maskPhone`).
- Thống kê doanh thu, số vé bán và tỉ lệ lấp đầy (`reports.*`) theo phạm vi cụm rạp của `manager` hoặc toàn hệ thống với `admin`.

## Endpoint (tiền tố `/api/v1`)

| Method | Path | Quyền / Rate limit | Ghi chú |
| --- | --- | --- | --- |
| `POST` | `/check-ins` | `staff`, `manager`, `admin` (`scopeToCinema`) + `60 req/phút` theo user/IP | Soát vé; quét lần hai trả `409 TICKET_ALREADY_USED` |
| `GET` | `/showtimes/:id/attendees` | `staff`, `manager`, `admin` (`scopeToCinema`) | Danh sách khán giả (che tên, email, SĐT) |
| `GET` | `/reports/revenue` | `manager` (rạp mình), `admin` | Báo cáo doanh thu |
| `GET` | `/reports/tickets` | `manager` (rạp mình), `admin` | Báo cáo số vé bán |
| `GET` | `/reports/occupancy` | `manager` (rạp mình), `admin` | Báo cáo tỉ lệ lấp đầy |

## Bảng dữ liệu

- Đọc/cập nhật các bảng có sẵn (không tạo migration riêng cho `operations`): `tickets`, `bookings`, `booking_seats`, `showtimes`, `rooms`, `seats`, `movies`, `cinemas`.

## Cách kiểm thử

```bash
npm test --workspace=services/api -- check-in reports
```
