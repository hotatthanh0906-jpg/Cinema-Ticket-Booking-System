# Sơ đồ component front-end

Tài liệu tổng hợp component trong `apps/web/src`, đối chiếu main `1748571` ngày 29/12/2026. Catalog, auth/account, booking, admin và operations đã có route thật. Điền sẵn hồ sơ customer tại checkout thuộc PR #90; xem [project-status](../../ai/project-status.md).

## Khung khởi động ứng dụng và hai layout gốc

```mermaid
flowchart LR
  main["main.jsx"] --> boot["AuthBootstrap"]
  boot --> app["App (Query, Router)"]
  app --> cust["CustomerLayout"]
  app --> admin["AdminLayout"]

  cust --> uiHead["BrandLogo, ThemeToggle"]
  cust --> accNav["AccountNavigation"]
  cust --> custOut["Outlet khách hàng"]

  admin --> adminShell["AdminShell + Sidebar"]
  admin --> adminOut["Outlet quản trị"]
```

### Giải thích khung khởi động và layout

- **Khởi động và đồng bộ phiên**: [main.jsx](../../../apps/web/src/main.jsx) khởi tạo `createBrowserRouter` và bọc [App.jsx](../../../apps/web/src/app/App.jsx) trong [auth-bootstrap.jsx](../../../apps/web/src/app/auth-bootstrap.jsx). `AuthBootstrap` gọi `initializeAuth()` trước khi mở giao diện chính và cung cấp `AuthRecoveryContext` để hiển thị banner thử lại khi lỗi mạng. Khi `authVersion` trong [lib/auth.js](../../../apps/web/src/lib/auth.js) thay đổi (đăng nhập, đăng xuất hoặc đổi phiên giữa các tab), `App` xóa sạch cache TanStack Query và reset `QueryClientProvider` theo `key={authVersion}`.
- **Hai layout gốc**: [customer-layout.jsx](../../../apps/web/src/app/layouts/customer-layout.jsx) gắn [brand-logo.jsx](../../../apps/web/src/components/brand-logo.jsx), [theme-toggle.jsx](../../../apps/web/src/components/theme-toggle.jsx) và [account-navigation.jsx](../../../apps/web/src/features/auth/account-navigation.jsx) ở thanh đầu trang. [admin-layout.jsx](../../../apps/web/src/app/layouts/admin-layout.jsx) kiểm tra quyền bằng [require-role.jsx](../../../apps/web/src/features/auth/require-role.jsx) trước khi dựng `AdminShell` và sidebar lọc theo `ADMIN_NAV_ITEMS` ([admin-navigation.js](../../../apps/web/src/features/admin/admin-navigation.js)).

## Phân hệ khách hàng: danh mục, tài khoản và đặt vé

```mermaid
flowchart LR
  custOut["Outlet khách hàng"]

  subgraph sgCat["Danh mục (catalog)"]
    home["HomePage"] --> hero["HeroCarousel"]
    home --> card["MovieCard"]
    movies["MoviesPage"] --> searchBox["MovieSearchBox"]
    movies --> card
    detail["MovieDetailPage"] --> poster["MoviePoster, AgeBadge"]
    detail --> showtimeSec["ShowtimeSection"]
  end

  subgraph sgAuth["Xác thực và tài khoản"]
    authPages["5 trang Auth"] --> authShell["AuthShell"]
    authPages --> accForm["AccountForm (RHF, zod)"]
    authPages --> resend["ResendVerificationForm"]
    reqCust["RequireCustomer"] --> profile["ProfilePage (AccountForm)"]
    reqCust --> history["BookingHistoryPage"]
  end

  subgraph sgBook["Đặt vé (booking)"]
    bookLayout["BookingLayout"] --> seatPage["SeatSelectionPage"]
    seatPage --> seatMap["SeatMap (validateSelection)"]
    bookLayout --> checkout["CheckoutPage: combo, liên hệ, tạo đơn"]
    checkout --> countdown["useHoldCountdown"]
    checkout --> pay["PaymentPage, QrTicket"]
    lookup["LookupPage: tra cứu và hủy"]
  end

  custOut --> home
  custOut --> movies
  custOut --> detail
  custOut --> authPages
  custOut --> reqCust
  custOut --> bookLayout
  custOut --> lookup
```

### Giải thích phân hệ khách hàng

- **Nhóm danh mục (`features/catalog`)**:
  - [home-page.jsx](../../../apps/web/src/features/catalog/pages/home-page.jsx) kết hợp [hero-carousel.jsx](../../../apps/web/src/features/catalog/components/hero-carousel.jsx) và kệ phim dùng [movie-card.jsx](../../../apps/web/src/features/catalog/components/movie-card.jsx).
  - [movies-page.jsx](../../../apps/web/src/features/catalog/pages/movies-page.jsx) tách riêng [movie-search-box.jsx](../../../apps/web/src/features/catalog/components/movie-search-box.jsx) để debounce 300ms và gọi `/search/suggestions`.
  - [movie-detail-page.jsx](../../../apps/web/src/features/catalog/pages/movie-detail-page.jsx) ghép [movie-poster.jsx](../../../apps/web/src/features/catalog/components/movie-poster.jsx) với [showtime-section.jsx](../../../apps/web/src/features/catalog/components/showtime-section.jsx) (nhóm suất theo cụm rạp, đồng bộ giờ Việt Nam và dẫn sang trang chọn ghế `/showtimes/:showtimeId/seats`).
- **Nhóm xác thực và tài khoản (`features/auth`, `features/account`)**:
  - Năm trang auth (`login`, `register`, `verify-email`, `forgot-password`, `reset-password`) dùng chung [auth-shell.jsx](../../../apps/web/src/features/auth/auth-shell.jsx) và [account-form.jsx](../../../apps/web/src/features/auth/account-form.jsx) (tích hợp `react-hook-form`, `zodResolver` và `applyFormError` ánh xạ lỗi `422` vào đúng trường). Trang đăng ký và xác thực dùng thêm [resend-verification-form.jsx](../../../apps/web/src/features/auth/resend-verification-form.jsx).
  - [profile-page.jsx](../../../apps/web/src/features/account/profile-page.jsx) tái sử dụng `AccountForm` cho cả cập nhật hồ sơ lẫn đổi mật khẩu; [booking-history-page.jsx](../../../apps/web/src/features/account/booking-history-page.jsx) phân trang qua `searchParams` và cho phép bật dữ liệu minh họa `?mock=1` ở môi trường DEV qua [account-api.js](../../../apps/web/src/features/account/account-api.js).
- **Nhóm đặt vé (`features/booking`)**:
  - [booking-layout.jsx](../../../apps/web/src/features/booking/booking-layout.jsx) mount [booking-provider.jsx](../../../apps/web/src/features/booking/booking-provider.jsx) bao ngoài [seat-selection-page.jsx](../../../apps/web/src/features/booking/seat-selection-page.jsx) và [checkout-page.jsx](../../../apps/web/src/features/booking/checkout-page.jsx).
  - [seat-map.jsx](../../../apps/web/src/features/booking/seat-map.jsx) hiển thị lưới ghế và kiểm tra ghế lẻ bằng `validateSelection` từ `@cinema/shared/seat-rules`, báo ngược lên trang cha qua `onSelectionChange` và `onValidationChange`.
- **Checkout và vé**: [checkout-page.jsx](../../../apps/web/src/features/booking/checkout-page.jsx) có chọn combo, form liên hệ, đối soát combo và tạo booking. [payment-page.jsx](../../../apps/web/src/features/operations/payment-page.jsx) xử lý thanh toán/QR; [lookup-page.jsx](../../../apps/web/src/features/booking/lookup-page.jsx) tra cứu/hủy. Tổng tiền ở UI là tạm tính, Core quyết định giá.

## Phân hệ quản trị và vận hành

```mermaid
flowchart LR
  adminOut["Outlet quản trị"]

  subgraph sgCinemas["Rạp và phòng (task 6.3)"]
    cinemasPage["CinemasPage"] --> cinemaDlg["CinemaFormDialog"]
    roomsPage["CinemaRoomsPage"] --> roomDlg["RoomFormDialog"]
    roomsPage --> seatEditor["SeatEditor (Toolbar, Canvas, Dialogs)"]
  end

  subgraph sgCatalog["Danh mục (task 6.4 - #67)"]
    moviesPage["MoviesPage (2 tab)"] --> mvPanels["MoviesTabPanel, GenresTabPanel"]
    mvPanels --> mvDlgs["MovieFormDialog, GenreFormDialog"]
    pricingPage["PricingPage (2 tab)"] --> prPanels["PriceRulesPanel, CombosPanel"]
    prPanels --> prDlgs["PriceRuleFormDialog, ComboFormDialog"]
    showtimesPage["ShowtimesPage"] --> stParts["ShowtimeFilters, Badges, Dialogs"]
  end

  subgraph sgOps["Vận hành và người dùng"]
    reports["ReportsDashboardPage: Recharts"]
    bookings["BookingsPage: lọc, xem, hủy hộ"]
    users["UsersPage: UsersFilters, UserForm"]
    checkIn["CheckInPage: mã vé, khán giả"]
  end

  sharedAdm["DataTable và AdminDialog dùng chung"]

  adminOut --> cinemasPage
  adminOut --> roomsPage
  adminOut --> moviesPage
  adminOut --> pricingPage
  adminOut --> showtimesPage
  adminOut --> reports
  adminOut --> bookings
  adminOut --> users
  adminOut --> checkIn

  cinemasPage --> sharedAdm
  roomsPage --> sharedAdm
  mvPanels --> sharedAdm
  prPanels --> sharedAdm
  showtimesPage --> sharedAdm
```

### Giải thích phân hệ quản trị

- **Quản trị cụm rạp, phòng và sơ đồ ghế (task 6.3)**:
  - [cinemas-page.jsx](../../../apps/web/src/features/admin/cinemas/cinemas-page.jsx) và [cinema-rooms-page.jsx](../../../apps/web/src/features/admin/cinemas/cinema-rooms-page.jsx) sử dụng bộ query/mutation tại [cinema-admin-queries.js](../../../apps/web/src/features/admin/cinemas/cinema-admin-queries.js) (đã bổ sung vô hiệu hóa chéo cache lookup cụm rạp/phòng của phân hệ giá vé và suất chiếu), hộp thoại [cinema-form-dialog.jsx](../../../apps/web/src/features/admin/cinemas/cinema-form-dialog.jsx), [room-form-dialog.jsx](../../../apps/web/src/features/admin/cinemas/room-form-dialog.jsx) và thành phần phản hồi/xác nhận trong [admin-dialog.jsx](../../../apps/web/src/features/admin/cinemas/admin-dialog.jsx).
  - [seat-editor.jsx](../../../apps/web/src/features/admin/cinemas/seat-editor.jsx) tách thành thanh công cụ ([seat-editor-toolbar.jsx](../../../apps/web/src/features/admin/cinemas/seat-editor-toolbar.jsx)), vùng vẽ lưới ([seat-editor-canvas.jsx](../../../apps/web/src/features/admin/cinemas/seat-editor-canvas.jsx)) và hộp thoại chặn rời trang ([seat-editor-dialogs.jsx](../../../apps/web/src/features/admin/cinemas/seat-editor-dialogs.jsx)), kèm kiểm tra xung đột bản ghi trước khi lưu ở `CinemaRoomsPage`.
- **Quản trị danh mục phim, giá vé, combo và suất chiếu (task 6.4 – PR `#67`)**:
  - **Phim và thể loại (`features/admin/movies`)**: [movies-page.jsx](../../../apps/web/src/features/admin/movies/movies-page.jsx) chuyển hai tab qua `?tab=genres` gồm [movies-tab-panel.jsx](../../../apps/web/src/features/admin/movies/movies-tab-panel.jsx) (kèm [movie-form-dialog.jsx](../../../apps/web/src/features/admin/movies/movie-form-dialog.jsx) và [movie-poster-thumb.jsx](../../../apps/web/src/features/admin/movies/movie-poster-thumb.jsx)) và [genres-tab-panel.jsx](../../../apps/web/src/features/admin/movies/genres-tab-panel.jsx) (kèm [genre-form-dialog.jsx](../../../apps/web/src/features/admin/movies/genre-form-dialog.jsx)), dùng chung [movie-admin-queries.js](../../../apps/web/src/features/admin/movies/movie-admin-queries.js).
  - **Giá vé và combo (`features/admin/pricing`)**: [pricing-page.jsx](../../../apps/web/src/features/admin/pricing/pricing-page.jsx) chuyển hai tab qua `?tab=combos` gồm [price-rules-panel.jsx](../../../apps/web/src/features/admin/pricing/price-rules-panel.jsx) ([price-rule-form-dialog.jsx](../../../apps/web/src/features/admin/pricing/price-rule-form-dialog.jsx)) và [combos-panel.jsx](../../../apps/web/src/features/admin/pricing/combos-panel.jsx) ([combo-form-dialog.jsx](../../../apps/web/src/features/admin/pricing/combo-form-dialog.jsx)), dùng chung [pricing-admin-queries.js](../../../apps/web/src/features/admin/pricing/pricing-admin-queries.js).
  - **Suất chiếu (`features/admin/showtimes`)**: [showtimes-page.jsx](../../../apps/web/src/features/admin/showtimes/showtimes-page.jsx) phối hợp [showtime-filters.jsx](../../../apps/web/src/features/admin/showtimes/showtime-filters.jsx), [showtime-badges.jsx](../../../apps/web/src/features/admin/showtimes/showtime-badges.jsx), [showtime-form-dialog.jsx](../../../apps/web/src/features/admin/showtimes/showtime-form-dialog.jsx), [showtime-action-dialogs.jsx](../../../apps/web/src/features/admin/showtimes/showtime-action-dialogs.jsx) cùng lớp thời gian/kiểm tra phạm vi rạp ([showtime-time.js](../../../apps/web/src/features/admin/showtimes/showtime-time.js), [showtime-validation.js](../../../apps/web/src/features/admin/showtimes/showtime-validation.js), [showtime-admin-queries.js](../../../apps/web/src/features/admin/showtimes/showtime-admin-queries.js)).
  - Toàn bộ 3 phân hệ `#67` đều tái sử dụng `DataTable`/`useDataTable` và `AdminFeedbackBanner`/`ConfirmDialog` từ [admin-dialog.jsx](../../../apps/web/src/features/admin/cinemas/admin-dialog.jsx).
- **Người dùng và vận hành**: [users-page.jsx](../../../apps/web/src/features/admin/users/users-page.jsx), [bookings-page.jsx](../../../apps/web/src/features/admin/bookings/bookings-page.jsx), [check-in-page.jsx](../../../apps/web/src/features/operations/check-in-page.jsx) và [reports-dashboard-page.jsx](../../../apps/web/src/features/operations/reports-dashboard-page.jsx) đã được gắn route thật. Hủy hộ gửi `expectedStatus` theo #79. Quyền từng màn theo `ADMIN_ROUTE_ITEMS`.

## Lớp giao diện và tiện ích dùng chung

```mermaid
flowchart LR
  features["Các phân hệ tính năng"]

  features --> uiGroup["components/ dùng chung"]
  features --> libGroup["lib/ và @cinema/shared"]

  uiGroup --> dt["DataTable và useDataTable"]
  uiGroup --> uiBase["Button, DropdownMenu"]
  uiGroup --> chrome["BrandLogo, ThemeToggle"]

  libGroup --> apiClient["apiFetch (Bearer, Guest, timeout)"]
  libGroup --> authStore["lib/auth (RAM) và auth-sync"]
  libGroup --> guestStore["lib/guest-token (sessionStorage)"]
  libGroup --> formatLib["lib/format và @cinema/shared"]
```

### Giải thích lớp dùng chung

- **Bảng dữ liệu dùng chung (`components/data-table`)**: [data-table.jsx](../../../apps/web/src/components/data-table/data-table.jsx) phối hợp [use-data-table.js](../../../apps/web/src/components/data-table/use-data-table.js), [data-table-toolbar.jsx](../../../apps/web/src/components/data-table/data-table-toolbar.jsx) và [data-table-footer.jsx](../../../apps/web/src/components/data-table/data-table-footer.jsx) để đồng bộ phân trang, sắp xếp và lọc trực tiếp với URL; hiện đã được dùng thống nhất ở cả 5 màn hình quản trị thật (cụm rạp, phòng chiếu, phim & thể loại, bảng giá & combo, suất chiếu) và sẵn sàng tái sử dụng cho các bảng vận hành còn lại.
- **Hạ tầng gọi API và định dạng (`lib/`)**: Mọi yêu cầu API đi qua `apiFetch` trong [lib/api.js](../../../apps/web/src/lib/api.js) với đường dẫn tương đối `/api/v1/...`, tự gắn `Authorization` từ [lib/auth.js](../../../apps/web/src/lib/auth.js) (đồng bộ đa tab qua [lib/auth-sync-runtime.js](../../../apps/web/src/lib/auth-sync-runtime.js)), gắn `X-Guest-Token` từ [lib/guest-token.js](../../../apps/web/src/lib/guest-token.js) và giới hạn timeout. Định dạng tiền VND và ngày giờ múi giờ Việt Nam tập trung tại [lib/format.js](../../../apps/web/src/lib/format.js).

## Điều kiện tự làm mới token khi gặp 401 trong apiFetch

```mermaid
flowchart TD
  err["requestApi nhận !response.ok"] --> tok{"401 thuộc 3 mã token?"}
  tok -->|"Không"| throwErr["Ném ApiError"]
  tok -->|"Có"| elig["canRefresh: lần 1, route hợp lệ, không stream"]
  elig -->|"Không đạt"| retryFail{"Lần thử lại và token cũ?"}
  retryFail -->|"Có"| clearTok["clearAccessToken()"] --> throwErr
  retryFail -->|"Không"| throwErr
  elig -->|"Đạt"| changed{"Token RAM đã đổi?"}
  changed -->|"Chưa đổi"| refresh["waitForRefresh(signal)"] --> retry["Gọi lại requestApi(..., false)"]
  changed -->|"Đã đổi"| retry
```

### Giải thích cơ chế làm mới token trong `apiFetch`

Theo [lib/api.js](../../../apps/web/src/lib/api.js#L212-L245), `apiFetch` **không** tự refresh cho mọi phản hồi `401`, mà chỉ thực hiện khi thỏa đồng thời các điều kiện sau:

1. **Đúng mã lỗi token**: `error.status === 401` và `error.code` thuộc một trong ba mã `UNAUTHENTICATED`, `TOKEN_EXPIRED`, `INVALID_TOKEN` (`isTokenError`). Các lỗi `401` khác như `INVALID_CREDENTIALS`, `REFRESH_REUSED` hay `INVALID_SIGNATURE` được ném ngay.
2. **Ngoại lệ nhánh `/api/v1/auth/`**: Không tự refresh nếu đường dẫn bắt đầu bằng `/api/v1/auth/`, **ngoại trừ** `/api/v1/auth/change-password`.
3. **Loại trừ body dạng stream**: Bỏ qua refresh nếu `body instanceof ReadableStream` vì dữ liệu stream không thể gửi lại an toàn.
4. **Thử lại tối đa 1 lần và dọn token khi thử lại thất bại**: Biến `allowRefresh` mặc định là `true` và được truyền thành `false` khi gọi lại `requestApi`. Nếu yêu cầu không đủ điều kiện `canRefresh` do đang ở lần thử lại (`!allowRefresh`), vẫn gặp `isTokenError` và access token trong bộ nhớ chưa đổi (`getAccessToken() === accessToken`), hàm gọi `clearAccessToken()` trước khi ném lỗi.
5. **Kiểm tra token đã đổi trước khi refresh**: Khi đủ điều kiện `canRefresh`, chỉ gọi `waitForRefresh(signal)` nếu `getAccessToken() === accessToken`. Trường hợp một request song song hoặc tab khác đã làm mới token trước đó, `apiFetch` bỏ qua bước refresh, kiểm tra lại `assertCurrentSession()` và `signal`, rồi thử lại request một lần với token mới.
