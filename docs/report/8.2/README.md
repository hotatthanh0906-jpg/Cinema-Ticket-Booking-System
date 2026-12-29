# Bộ sơ đồ thiết kế hệ thống (Task 8.2 – Mảng 2)

Mục lục sơ đồ Mermaid của **Cinema Ticket Booking System** đối chiếu theo mã nguồn nhánh `main` tại commit `1748571` (đối chiếu ngày 29/12/2026) và đặc tả tại [docs/spec/](../../spec/README.md).

## Thứ tự đọc đề xuất

Đọc lần lượt từ bức tranh kiến trúc tổng thể đến dữ liệu, điều hướng giao diện, cấu trúc component và luồng trạng thái phía client:

| Thứ tự | Tài liệu | Nội dung chính |
| --- | --- | --- |
| 1 | [01-architecture.md](./01-architecture.md) | Kiến trúc hướng dịch vụ (SOA), ranh giới triển khai Docker Compose và cloud, cô lập CSDL, phân tách CSR/SSR, đấu nối thực tế và các đánh đổi thiết kế |
| 2 | [02-erd.md](./02-erd.md) | Sơ đồ thực thể liên kết (ERD) của Core DB và Payment DB, khóa ngoại, ràng buộc toàn vẹn và chỉ mục chính |
| 3 | [03-routes.md](./03-routes.md) | Cây định tuyến React Router (nhánh khách hàng, đặt vé, quản trị), cơ chế tải trễ (`lazy`) và phân quyền route guard |
| 4 | [04-components.md](./04-components.md) | Sơ đồ phân rã component giao diện dùng chung (`DataTable`, `SeatMap`, layout) và các tính năng nghiệp vụ |
| 5 | [05-flux.md](./05-flux.md) | Luồng dữ liệu một chiều theo mẫu Flux (`BookingProvider`, Context + `useReducer`) kết hợp đồng bộ dữ liệu server |

## Quy ước đọc sơ đồ

- **Nét liền (`-->`)** biểu diễn luồng chính, quan hệ trực tiếp hoặc kết nối đang hoạt động tại `1748571`.
- **Nét đứt (`-.->`)** mang nghĩa riêng theo từng tài liệu:
  - `01-architecture.md`: các kết nối runtime hiện tại dùng nét liền; việc chưa khởi động showtime job ghi rõ trong bảng.
  - `02-erd.md`: liên kết logic xuyên cơ sở dữ liệu (không có khóa ngoại vật lý giữa Core DB và Payment DB).
  - `03-routes.md`: chuyển hướng (redirect) và nhánh xử lý lỗi.
  - `05-flux.md`: luồng có điều kiện.
- Các liên kết trong từng tài liệu trỏ thẳng tới file cấu hình và mã nguồn thực tế trong repository để kiểm chứng.

## Gợi ý xem và xuất SVG khổ A4

- Khi xuất sang báo cáo A4 (PDF/Word), ưu tiên định dạng **SVG** để giữ sắc nét chữ và nét vẽ khi thu nhỏ.
- Các sơ đồ đã được rút gọn nhãn để phù hợp khung trang; với sơ đồ nhiều nhánh khi xem trên A4 dọc, có thể mở tệp SVG độc lập để phóng to hoặc chuyển trang chứa sơ đồ sang khổ A4 ngang để dễ đọc hơn.
