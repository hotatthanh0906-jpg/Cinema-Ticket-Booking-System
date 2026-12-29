# Cây route front-end (React Router)

Đối chiếu [router.jsx](../../../apps/web/src/app/router.jsx) và [admin-navigation.js](../../../apps/web/src/features/admin/admin-navigation.js) tại main `1748571`, ngày 29/12/2026. SPA dùng Data Router, route object, `lazy`, `HydrateFallback` và `ErrorBoundary`. Các trang dưới đã có module nghiệp vụ thật; phần bổ sung checkout của PR #90 được ghi riêng trong [project-status](../../ai/project-status.md).

## Nhánh khách hàng và đặt vé

```mermaid
flowchart LR
  root["/ - CustomerLayout"] --> catalog["/, /movies, /movies/:movieId"]
  root --> auth["/login, /register, /verify-email"]
  root --> reset["/forgot-password, /reset-password"]
  root --> customer["RequireCustomer"]
  customer --> profile["/me, /me/bookings"]
  root --> booking["BookingLayout + BookingProvider"]
  booking --> seats["/showtimes/:showtimeId/seats"]
  booking --> checkout["/checkout: combo, liên hệ, tạo đơn"]
  root --> pay["/payment/:bookingId: thanh toán, QR"]
  root --> lookup["/lookup: tra cứu, hủy vé"]
  root -.-> missing["/*: NotFoundPage"]
```

| Đường dẫn | Guard / điều kiện | Nội dung và nguồn |
| --- | --- | --- |
| `/`, `/movies`, `/movies/:movieId` | Công khai | Trang chủ, tìm/lọc phim, chi tiết/lịch chiếu; `features/catalog/pages` |
| `/register`, `/login`, `/verify-email`, `/forgot-password`, `/reset-password` | Công khai; API kiểm tra từng đầu vào | Form auth; `features/auth` |
| `/me`, `/me/bookings` | `RequireCustomer` | Hồ sơ/đổi mật khẩu, lịch sử của customer; `features/account` |
| `/showtimes/:showtimeId/seats` | Không có route guard; API chỉ cho guest/customer mua vé | `SeatSelectionPage`, polling và giữ ghế |
| `/checkout` | Không có route guard; cần hold còn hiệu lực | `CheckoutPage`: combo, thông tin liên hệ, tạo booking; thiếu/hết hold có thông báo và lối quay lại |
| `/payment/:bookingId` | Không có route guard; backend kiểm tra chủ đơn qua user hoặc guestToken | [payment-page.jsx](../../../apps/web/src/features/operations/payment-page.jsx), thanh toán giả lập và vé QR |
| `/lookup` | Công khai; API đối chiếu code + email | [lookup-page.jsx](../../../apps/web/src/features/booking/lookup-page.jsx), thông tin đã che và hủy theo chính sách |
| `/*` | Công khai | `NotFoundPage`; lỗi tải/render dùng `RouteErrorPage` |

`BookingLayout` giữ Context giữa trang ghế và checkout. Sau khi tạo đơn, UI điều hướng sang payment; giá cuối do server quyết định. Điền sẵn tên/email/phone customer tại checkout thuộc PR #90, không phải main ở mốc đối chiếu.

## Đăng nhập và khôi phục phiên

- `AuthBootstrap` khôi phục phiên trước khi guard quyết định. Lỗi mạng có banner/thử lại, không tự coi là chưa đăng nhập.
- `RequireCustomer` tái sử dụng `RequireRole` với `roles={['customer']}`. Chưa đăng nhập chuyển `/login` kèm `state.from`; sai role hiển thị từ chối truy cập.
- `safeReturnPath` chỉ nhận đường dẫn tương đối an toàn. Khi không có đích hợp lệ, login về `/me` cho customer, `/admin/check-in` cho staff, `/admin` cho manager/admin.
- Logout, đổi hoặc reset mật khẩu thành công đưa UI về login. Access token chỉ trong bộ nhớ; cookie refresh dùng proxy cùng origin.

## Nhánh quản trị và hai lớp kiểm tra role

```mermaid
flowchart TB
  admin["/admin - AdminLayout"] --> shell["RequireRole: staff, manager, admin"]
  shell -.-> login["Chưa đăng nhập: /login + state.from"]
  shell -.-> denied["Sai role: từ chối"]
  shell --> menu["AdminShell, sidebar theo role"]
  menu --> guard["RequireRole theo ADMIN_ROUTE_ITEMS"]
  guard --> dashboard["/admin: báo cáo Recharts"]
  guard --> catalog["/admin/cinemas, movies, pricing, showtimes"]
  guard --> booking["/admin/bookings"]
  guard --> users["/admin/users"]
  guard --> checkin["/admin/check-in"]
  menu -.-> missing["/admin/*: NotFoundPage"]
```

| Đường dẫn | Role được phép sau guard layout | Module / chức năng |
| --- | --- | --- |
| `/admin` | manager, admin | `ReportsDashboardPage`: doanh thu, số vé, lấp đầy |
| `/admin/cinemas` | admin | `CinemasPage`, CRUD cụm rạp |
| `/admin/cinemas/:cinemaId/rooms` | admin | `CinemaRoomsPage`, phòng và `SeatEditor`; không là menu riêng |
| `/admin/movies` | admin | `MoviesPage`: phim/thể loại, tab `?tab=genres` |
| `/admin/pricing` | admin | `PricingPage`: giá/combo, tab `?tab=combos` |
| `/admin/showtimes` | manager, admin | `ShowtimesPage`, CRUD và đổi trạng thái suất |
| `/admin/bookings` | manager, admin | `BookingsPage`, lọc/xem/hủy hộ với `expectedStatus` (#79) |
| `/admin/users` | admin | `UsersPage`, tạo nhân sự/đổi quyền/rạp/khóa |
| `/admin/check-in` | staff, manager, admin | `CheckInPage`, nhập mã vé và danh sách khán giả |
| `/admin/*` | staff, manager, admin qua guard layout | Trang 404 quản trị |

Role lấy từ hồ sơ server qua `useAuth`, không lấy từ URL/localStorage. `ADMIN_NAV_ITEMS` lọc sidebar; `ADMIN_ROUTE_ITEMS` bảo vệ từng trang khi truy cập URL trực tiếp. `router.jsx` còn fallback `PlaceholderPage` khi một cấu hình menu mới thiếu lazy module; mọi route nghiệp vụ hiện liệt kê đã có mapping thật.

Backend kiểm tra role/scope/owner độc lập: staff/manager bị giới hạn rạp, truy cập tài nguyên ngoài phạm vi trả 404 theo contract. Việc ẩn menu hoặc guard React không thay cho bảo vệ API.
