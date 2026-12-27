# Cây route front-end (React Router)

Tài liệu mô tả cấu trúc định tuyến của ứng dụng SPA trong [router.jsx](../../../apps/web/src/app/router.jsx) tại nhánh nền `main` (`434c1b2`), đối chiếu với mục tiêu nghiệp vụ tại [01-conventions.md](../../spec/01-conventions.md). Ứng dụng dùng React Router Data Router (`createBrowserRouter`), tải từng trang bằng `lazy` kèm `HydrateFallback` (`RouteLoading`) và `ErrorBoundary` ([route-error-page.jsx](../../../apps/web/src/app/pages/route-error-page.jsx)).

## Cây route khách hàng: danh mục, đặt vé và placeholder

```mermaid
flowchart LR
  cust["/ - CustomerLayout"]

  subgraph sgCat["Danh mục (công khai)"]
    cHome["/ - Trang chủ"]
    cMovies["/movies - Danh sách phim"]
    cDetail["/movies/:movieId - Chi tiết"]
  end

  subgraph sgBook["Đặt vé (BookingLayout, không guard)"]
    bLayout["BookingLayout"]
    bSeats["/showtimes/:showtimeId/seats"]
    bCheckout["/checkout - Tạm (không guard)"]
    bLayout --> bSeats
    bLayout --> bCheckout
  end

  subgraph sgPub["Placeholder và 404 (công khai)"]
    pPay["/payment/:bookingId - Placeholder"]
    pLookup["/lookup - Placeholder"]
    c404["/* - Trang 404"]
  end

  cust --> cHome
  cust --> cMovies
  cust --> cDetail
  cust --> bLayout
  cust --> pPay
  cust --> pLookup
  cust --> c404
```

### Giải thích nhánh danh mục, đặt vé và placeholder

- **Khung gốc và xử lý lỗi**: Nhánh `/` dùng [customer-layout.jsx](../../../apps/web/src/app/layouts/customer-layout.jsx) làm layout chung (header với điều hướng `/movies`, `/lookup`, đổi giao diện, trạng thái tài khoản và `Outlet`). Lỗi không bắt được khi tải hoặc render route rơi vào [route-error-page.jsx](../../../apps/web/src/app/pages/route-error-page.jsx); đường dẫn không khớp rơi vào [not-found-page.jsx](../../../apps/web/src/app/pages/not-found-page.jsx).
- **Tham số động đã cài trang thật**:
  - `/movies/:movieId` ([movie-detail-page.jsx](../../../apps/web/src/features/catalog/pages/movie-detail-page.jsx)) kiểm tra định dạng UUID trước khi gọi API và dẫn sang `/showtimes/:showtimeId/seats` từ [showtime-section.jsx](../../../apps/web/src/features/catalog/components/showtime-section.jsx).
  - `/showtimes/:showtimeId/seats` ([seat-selection-page.jsx](../../../apps/web/src/features/booking/seat-selection-page.jsx)) nằm trong [booking-layout.jsx](../../../apps/web/src/features/booking/booking-layout.jsx) để dùng chung `BookingProvider` với `/checkout`, giữ ghế thành công thì điều hướng sang `/checkout`.
- **Phân biệt quyền truy cập thực tế và mục tiêu nghiệp vụ**:
  - `/checkout` ([checkout-page.jsx](../../../apps/web/src/features/booking/checkout-page.jsx)) ở bản `434c1b2` **không có route guard**; nếu người dùng chưa giữ ghế hoặc hold đã hết hạn, trang hiển thị thông báo kèm nút quay lại chọn ghế. Bản hiện tại chỉ có đồng hồ đếm ngược giữ ghế; giao diện chọn bắp nước, form thông tin liên hệ và tạo đơn thuộc PR `#65` (chưa nằm trên nền `434c1b2`).
  - `/payment/:bookingId` và `/lookup` hiện trỏ tới [placeholder-page.jsx](../../../apps/web/src/app/pages/placeholder-page.jsx) (khai báo trong `CUSTOMER_PAGES` của [router.jsx](../../../apps/web/src/app/router.jsx)) và **đều công khai, chưa có guard**. Theo mục tiêu nghiệp vụ, `/payment/:bookingId` dành cho chủ đặt chỗ (qua tài khoản hoặc `guestToken`), còn `/lookup` dành cho mọi người tra cứu và hủy vé bằng mã đặt chỗ + email.
  - Phía backend tại [routes/index.js](../../../services/api/src/routes/index.js) và [create-server-app.js](../../../services/api/src/create-server-app.js) đã nối đủ 11 endpoint đặt chỗ, thanh toán, lịch sử, tra cứu và hủy vé trong [booking.routes.js](../../../services/api/src/modules/booking/booking.routes.js) sau khi ghép PR `#60` (task 3.5) và PR `#71` (task 3.6); phần còn chờ ở nhánh khách hàng chỉ còn giao diện front-end cho `/checkout` đầy đủ (`#65`), `/payment/:bookingId` (task 5.5a) và `/lookup` (task 5.6).

## Route tài khoản, RequireCustomer và chuyển hướng đăng nhập

```mermaid
flowchart LR
  subgraph sgAuth["Tài khoản công khai (5 trang)"]
    aLogin["/login - Đăng nhập"]
    aReg["/register - Đăng ký"]
    aVerify["/verify-email - Xác thực"]
    aForgot["/forgot-password - Quên MK"]
    aReset["/reset-password - Đặt lại MK"]
  end

  gCust["Guard RequireCustomer"]

  aLogin -->|"Thành công"| retSafe["safeReturnPath(state.from)"]
  retSafe -->|"Hợp lệ"| useFrom["Quay lại state.from"]
  retSafe -.->|"Fallback"| fbCust["customer: /me"]
  retSafe -.->|"Fallback"| fbStaff["staff: /admin/check-in"]
  retSafe -.->|"Fallback"| fbAdmin["manager, admin: /admin"]

  gCust -->|"customer"| accMe["/me - Hồ sơ cá nhân"]
  gCust -->|"customer"| accBook["/me/bookings - Lịch sử vé"]
  gCust -.->|"Chưa ĐN"| toLogin["Chuyển /login + state.from"]
  gCust -.->|"Sai role"| custDenied["Màn hình từ chối"]
```

### Giải thích guard tài khoản và điều hướng đăng nhập

- **Guard `RequireCustomer`**: [require-customer.jsx](../../../apps/web/src/features/auth/require-customer.jsx) tái sử dụng [require-role.jsx](../../../apps/web/src/features/auth/require-role.jsx) với `roles={['customer']}`. Khách chưa đăng nhập bị chuyển bằng `<Navigate to="/login" replace state={{ from }} />` giữ nguyên `pathname`, `search` và `hash`; tài khoản khác vai trò thấy màn hình từ chối truy cập.
- **Đích sau đăng nhập theo vai trò và `state.from` an toàn**: Tại [login-page.jsx](../../../apps/web/src/features/auth/login-page.jsx), đích mặc định (fallback) được chọn theo vai trò trả về từ server: `/me` cho `customer`, `/admin/check-in` cho `staff`, `/admin` cho `manager` và `admin`. Hàm `safeReturnPath(state?.from, fallback)` trong [form-utils.js](../../../apps/web/src/features/auth/form-utils.js) chỉ chấp nhận đường dẫn tương đối cùng origin (chặn URL ngoài, `//`, `\`, `/login`, `/register`); nếu không hợp lệ hoặc không có `state.from` thì dùng fallback theo vai trò.
- **Chuyển về `/login`**: Đăng xuất ([account-navigation.jsx](../../../apps/web/src/features/auth/account-navigation.jsx)), đổi mật khẩu ([profile-page.jsx](../../../apps/web/src/features/account/profile-page.jsx)) và đặt lại mật khẩu ([reset-password-page.jsx](../../../apps/web/src/features/auth/reset-password-page.jsx)) đều điều hướng về `/login`.

## Cơ chế bảo vệ hai lớp nhánh quản trị

```mermaid
flowchart LR
  adminRoot["/admin - AdminLayout"] --> shellGuard["Lớp 1: RequireRole shell"]

  shellGuard -.->|"Chưa ĐN"| toLogin["/login + state.from"]
  shellGuard -.->|"Sai role"| denied["Từ chối truy cập"]
  shellGuard -.->|"Lỗi tải"| retryUi["Thông báo + Thử lại"]
  shellGuard -->|"Đạt"| shell["AdminShell + Sidebar"]

  shell --> routeGuard["Lớp 2: RequireRole route"]
  shell --> admin404["/admin/* - Trang 404"]
```

### Giải thích bảo vệ hai lớp

1. **Lớp vỏ (`AdminLayout`)**: [admin-layout.jsx](../../../apps/web/src/app/layouts/admin-layout.jsx) bọc toàn bộ `AdminShell` trong `RequireRole` với `ADMIN_ROLES` (`staff`, `manager`, `admin`) từ [admin-navigation.js](../../../apps/web/src/features/admin/admin-navigation.js). Nhờ đó cả sidebar lẫn trang 404 `/admin/*` đều bị chặn trước khi hiển thị với `guest` và `customer`.
2. **Lớp từng route**: [router.jsx](../../../apps/web/src/app/router.jsx) duyệt `ADMIN_ROUTE_ITEMS` và bọc từng trang bằng `<RequireRole roles={roles} />`. Vai trò luôn lấy từ `GET /api/v1/users/me` qua [use-auth.js](../../../apps/web/src/features/auth/use-auth.js), không đọc từ URL hay `localStorage`.

## Cây route nhánh quản trị theo trạng thái triển khai

```mermaid
flowchart LR
  routeGuard["RequireRole từng route"]

  gReal63["Trang thật: Rạp & Phòng (6.3)"]
  gReal64["Trang thật: Danh mục (6.4 - #67)"]
  gOps["Placeholder vận hành & báo cáo"]

  routeGuard --> gReal63
  routeGuard --> gReal64
  routeGuard --> gOps

  gReal63 --> rCinemas["/admin/cinemas (admin)"]
  gReal63 --> rRooms["/admin/cinemas/:cinemaId/rooms (admin)"]

  gReal64 --> rMovies["/admin/movies (admin)"]
  gReal64 --> rPricing["/admin/pricing (admin)"]
  gReal64 --> rShowtimes["/admin/showtimes (manager, admin)"]

  gOps --> pDash["/admin (manager, admin)"]
  gOps --> pBookings["/admin/bookings (manager, admin)"]
  gOps --> pUsers["/admin/users (admin)"]
  gOps --> pCheckin["/admin/check-in (staff, manager, admin)"]
```

### Giải thích nhánh quản trị

- **Route động ẩn khỏi sidebar**: `/admin/cinemas/:cinemaId/rooms` không nằm trong `ADMIN_NAV_ITEMS` (menu trái) nhưng nằm trong `ADMIN_ROUTE_ITEMS` với guard `['admin']`, đi vào từ [cinemas-page.jsx](../../../apps/web/src/features/admin/cinemas/cinemas-page.jsx) sang [cinema-rooms-page.jsx](../../../apps/web/src/features/admin/cinemas/cinema-rooms-page.jsx).
- **Nhóm quản trị danh mục đã nối từ `#67` (task 6.4)**: `ADMIN_ROUTE_LAZY` trong [router.jsx](../../../apps/web/src/app/router.jsx) đã gắn trang thật cho `/admin/movies` ([movies-page.jsx](../../../apps/web/src/features/admin/movies/movies-page.jsx), hỗ trợ tab `?tab=genres`), `/admin/pricing` ([pricing-page.jsx](../../../apps/web/src/features/admin/pricing/pricing-page.jsx), hỗ trợ tab `?tab=combos`) và `/admin/showtimes` ([showtimes-page.jsx](../../../apps/web/src/features/admin/showtimes/showtimes-page.jsx), tự khóa bộ lọc và form về cụm rạp của `manager` qua `resolveShowtimeAccess`).
- **Lọc menu theo vai trò**: `AdminShell` lọc `ADMIN_NAV_ITEMS` theo `user.role`, đồng thời guard lớp route chặn trực tiếp việc gõ URL ngoài quyền.

### Đối chiếu quyền truy cập thực tế và mục tiêu nghiệp vụ

#### Nhánh khách hàng (`/`)

| Đường dẫn | Quyền truy cập thực tế (`434c1b2`) | Mục tiêu nghiệp vụ (đích) | Trạng thái tại `434c1b2` | Ghi chú |
| --- | --- | --- | --- | --- |
| `/`, `/movies`, `/movies/:movieId` | Công khai (không guard) | Mọi người | Trang thật | Task 5.3 đã hoàn thiện |
| `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password` | Công khai (không guard) | Mọi người | Trang thật | Task 5.7; login dùng `safeReturnPath` + fallback theo role |
| `/me`, `/me/bookings` | `RequireCustomer` (`customer`) | `customer` | Trang thật | BE `GET /me/bookings` đã nối qua `#71`; vẫn hỗ trợ `?mock=1` ở DEV |
| `/showtimes/:showtimeId/seats` | Công khai (`BookingLayout`, không guard) | Mọi người | Trang thật | BE đặt chỗ & thanh toán giả lập đã nối qua `#60`; vẫn hỗ trợ `?mock=1` ở DEV |
| `/checkout` | Công khai (`BookingLayout`, không guard; báo thông báo nếu không có hold) | Mọi người (đang giữ ghế) | Trang tạm (chỉ đếm ngược) | Bản đầy đủ (combo, thông tin liên hệ) chờ `#65` |
| `/payment/:bookingId` | Công khai (không guard) | Chủ đặt chỗ (tài khoản hoặc `guestToken`) | Placeholder | BE `POST/GET /api/v1/bookings...` và `payments...` đã nối qua `#60`; FE chờ task 5.5a |
| `/lookup` | Công khai (không guard) | Mọi người (tra cứu & hủy bằng mã + email) | Placeholder | BE `POST /guest/bookings/lookup` & `cancel` đã nối qua `#71` (task 3.6); FE chờ task 5.6 |
| `/*` | Công khai (không guard) | Mọi người | Trang 404 | `NotFoundPage` cho nhánh `/` |

#### Nhánh quản trị (`/admin`, khớp `ADMIN_ROUTE_ITEMS` trong `admin-navigation.js`)

| Đường dẫn | Quyền truy cập thực tế (`434c1b2`) | Mục tiêu nghiệp vụ (đích) | Trạng thái tại `434c1b2` | Ghi chú |
| --- | --- | --- | --- | --- |
| `/admin` (index) | Shell (`ADMIN_ROLES`) + Route (`manager`, `admin`) | `manager`, `admin` | Placeholder | Tổng quan; dashboard Recharts thuộc task 6.6 |
| `/admin/cinemas` | Shell (`ADMIN_ROLES`) + Route (`admin`) | `admin` | Trang thật | Task 6.3 kèm `DataTable` và form CRUD |
| `/admin/movies` | Shell (`ADMIN_ROLES`) + Route (`admin`) | `admin` | Trang thật | Task 6.4 (`#67`): CRUD phim và thể loại (tab `?tab=genres`) |
| `/admin/pricing` | Shell (`ADMIN_ROLES`) + Route (`admin`) | `admin` | Trang thật | Task 6.4 (`#67`): CRUD bảng giá và combo (tab `?tab=combos`) |
| `/admin/showtimes` | Shell (`ADMIN_ROLES`) + Route (`manager`, `admin`) | `manager`, `admin` | Trang thật | Task 6.4 (`#67`): CRUD & đổi trạng thái suất chiếu (khóa phạm vi rạp cho `manager`) |
| `/admin/bookings` | Shell (`ADMIN_ROLES`) + Route (`manager`, `admin`) | `manager`, `admin` | Placeholder | BE `GET /bookings` & `POST /bookings/:id/cancel` đã nối qua `#71`; FE thuộc task 6.5b |
| `/admin/users` | Shell (`ADMIN_ROLES`) + Route (`admin`) | `admin` | Placeholder | Quản lý người dùng thuộc task 6.5a |
| `/admin/check-in` | Shell (`ADMIN_ROLES`) + Route (`staff`, `manager`, `admin`) | `staff`, `manager`, `admin` | Placeholder | Soát vé thuộc task 6.5c; đích fallback của `staff` |
| `/admin/cinemas/:cinemaId/rooms` | Shell (`ADMIN_ROLES`) + Route (`admin`) | `admin` | Trang thật | Ẩn khỏi sidebar (`ADMIN_ROUTE_ITEMS`); task 6.3 kèm `SeatEditor` |
| `/admin/*` | Shell (`ADMIN_ROLES`: `staff`, `manager`, `admin`) | Nhân sự quản trị | Trang 404 | Bị chặn ở lớp vỏ trước khi hiển thị với `guest`/`customer` |
