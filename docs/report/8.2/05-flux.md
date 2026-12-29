# Luồng dữ liệu Flux và phân quyền sở hữu state

Tài liệu phân tích luồng dữ liệu một chiều theo mẫu Flux (`View -> Action -> Reducer -> State -> View`) cài đặt bằng `BookingProvider` (`Context + useReducer`) và phân bổ quyền sở hữu state trong `apps/web/src` tại nhánh nền `main` (`1748571`).

## Chu trình Flux trong BookingProvider

```mermaid
flowchart TD
  view["UI: SeatSelectionPage, CheckoutPage, useHoldCountdown"]
  provider["BookingProvider: ghế, hold, combo, contact, expireHold"]
  api["bookingApi.createHold: POST /showtimes/:showtimeId/holds"]
  staleCleanup["releaseHoldBestEffort: DELETE /holds/:holdId (không dispatch)"]
  reducer["bookingReducer: 12 BOOKING_ACTIONS"]
  state["BookingState & Selectors"]

  view -->|"Chọn ghế, đổi suất, hold, combo, liên hệ"| provider
  view -.->|"remainingMs về 0"| provider

  provider -->|"Action đồng bộ / holdRequested"| reducer
  provider -.->|"Hết hạn: holdExpired"| reducer
  provider -.->|"Tạo hold mới"| api

  api -->|"holdSucceeded"| reducer
  api -.->|"holdFailed"| reducer
  api -.->|"Phản hồi trễ (stale)"| staleCleanup

  reducer --> state
  state -->|"Re-render qua BookingContext"| view
```

Các đường dẫn API trong sơ đồ được `apiFetch` gắn tiền tố `/api/v1`. Checkout đã nối `setComboQuantity` và `updateContact` từ #65. Các hàm `releaseHold`, `nextStep`, `previousStep`, `reset` có ở Provider nhưng chưa có lời gọi từ trang nghiệp vụ tại main `1748571`; không coi mọi action là một nút UI.

Ghi chú quy ước nét vẽ: mũi tên nét liền thể hiện luồng chính một chiều; mũi tên nét đứt thể hiện các nhánh có điều kiện (khi hết giờ giữ ghế, khi cần gọi tạo hold mới thay vì tái sử dụng, khi API trả lỗi hoặc khi phản hồi đến trễ).

### Giải thích luồng Flux và xử lý lỗi, hết hạn

- **Cấu trúc lõi**: [booking-layout.jsx](../../../apps/web/src/features/booking/booking-layout.jsx) mount [booking-provider.jsx](../../../apps/web/src/features/booking/booking-provider.jsx) bao ngoài [seat-selection-page.jsx](../../../apps/web/src/features/booking/seat-selection-page.jsx) và [checkout-page.jsx](../../../apps/web/src/features/booking/checkout-page.jsx). Provider duy trì `stateRef` cập nhật đồng bộ ngay trong wrapper `dispatch` để các lời gọi liên tiếp trong cùng tick và callback bất đồng bộ luôn đọc đúng state mới nhất.
- **Tối ưu giữ ghế và chống phản hồi trễ (stale)**:
  - Nếu hold hiện tại đang `active`, cùng tập `selectedSeatIds` và `selectHoldRemainingMs > 0`, `requestHold()` tái sử dụng hold cũ mà không gọi lại `createHold`.
  - Khi cần tạo hold mới, Provider tăng `requestId`, dispatch `booking/holdRequested` rồi gọi `bookingApi.createHold` (đồng thời lưu `guestToken` vào `guestTokenStore` nếu server trả về). Trước khi dispatch `booking/holdSucceeded`, Provider chạy thử `bookingReducer(stateRef.current, successAction)`: nếu reducer trả về nguyên `stateRef.current` (do người dùng đã đổi ghế hoặc đổi suất trong lúc chờ mạng), Provider bỏ qua cập nhật state và gọi trực tiếp `releaseHoldBestEffort` (`DELETE /holds/:id`), **không** đi qua `releaseHold` và **không** dispatch `booking/holdReleased`.
  - Nhánh chủ động nhả ghế (`releaseHold`) đã cài sẵn ở `BookingProvider` (dispatch `booking/holdReleased` để đưa `hold` về `idle` ngay rồi gọi `releaseHoldBestEffort` cho `holdId` đang giữ nếu có), tách biệt hoàn toàn với nhánh dọn hold trễ (`staleCleanup`). Tại main `1748571`, **chưa có UI nào gọi `releaseHold`** (chỉ tồn tại ở tầng Provider).
  - Khi người dùng đổi tập ghế (`booking/seatsSelected`), reducer hạ `hold` về `idle` và `step` về `seats` ở client nhưng không gọi hủy hold cũ trước (tránh tạo khoảng hở tranh chấp vì server thay thế hold trong cùng transaction); Provider cũng không tự hủy hold khi unmount.
- **Xử lý lỗi giữ ghế và đồng bộ sơ đồ ghế**:
  - Khi `createHold` thất bại, Provider dispatch `booking/holdFailed` (chỉ áp dụng nếu khớp `requestId`), đưa `hold` về `idle`, gán `holdError` và trả `step` về `seats`. Tại [seat-selection-page.jsx](../../../apps/web/src/features/booking/seat-selection-page.jsx), lỗi `409` hiển thị danh sách ghế đã mất và gọi `refetch()` ngay; mã `422` và `429` hiển thị thông báo tiếng Việt tương ứng.
  - [use-seat-map.js](../../../apps/web/src/features/booking/use-seat-map.js) polling `GET /showtimes/:id/seats` mỗi 5 giây (tự dừng khi tab ẩn hoặc gặp `404`/`409`), đồng bộ `serverOffsetMs` qua `syncServerTime(payload.serverTime)` và loại bỏ ghế đã bị người khác giữ/bán bằng `selectLostSeatIds` (bỏ qua kết quả poll cũ phát đi trước lệnh giữ ghế bằng `minPollSeqForReconcileRef`).
- **Hết hạn giữ ghế**: [use-hold-countdown.js](../../../apps/web/src/features/booking/use-hold-countdown.js) đọc thời gian còn lại theo `serverOffsetMs` mỗi 1 giây và khi `visibilitychange` xảy ra. Khi `remainingMs <= 0`, hook gọi `expireHold()` đúng một lần cho `holdId` hiện tại; `booking/holdExpired` đặt `holdError.code = 'HOLD_EXPIRED'`, đưa `step` về `seats` và giữ nguyên `showtimeId` để trang checkout dẫn người dùng quay lại đúng suất chiếu.
- **Chế độ giả lập DEV (`?mock=1`)**: Ở môi trường `DEV` kèm `?mock=1`, [booking-layout.jsx](../../../apps/web/src/features/booking/booking-layout.jsx) tiêm `createMockBookingApi()` (hold giả 10 phút, `mock-guest-token`) và [seat-selection-page.jsx](../../../apps/web/src/features/booking/seat-selection-page.jsx) dùng `FULL_ROOM_SEAT_MAP` từ [seat-map.mock.js](../../../apps/web/src/features/booking/mocks/seat-map.mock.js) để thử chọn và giữ ghế độc lập không cần backend (dù các route đặt chỗ và giữ ghế phía API đã được ghép đầy đủ qua `#60` và `#71`). `SeatSelectionPage` giữ `?mock=1` khi sang `/checkout?mock=1`; checkout cũng giữ cờ khi sang payment ở DEV. Production dùng API thật, không bỏ guard hoặc giả lập đăng nhập.

### Bảng 12 action thực tế trong `BOOKING_ACTIONS`

| Action ([booking-reducer.js](../../../apps/web/src/features/booking/booking-reducer.js)) | Tác nhân kích hoạt | Chuyển đổi state chính | Trạng thái tại `1748571` (UI thật vs chỉ Provider) |
| --- | --- | --- | --- |
| `booking/showtimeChanged` | `setShowtime` khi đổi `:showtimeId` | Reset về trạng thái đầu, giữ `guestToken` | **UI thật**: đã nối `SeatSelectionPage` |
| `booking/seatsSelected` | `selectSeats` từ `SeatMap` hoặc đối chiếu poll | Khử trùng `selectedSeatIds`; nếu khác tập ghế đang giữ thì đưa `hold` về `idle`, `step` về `seats` | **UI thật**: đã nối `SeatSelectionPage` |
| `booking/holdRequested` | `requestHold` trước khi gọi `createHold` | `hold.status = 'requesting'`, gán `requestId`, xóa `holdError` | **UI thật**: đã nối `SeatSelectionPage` |
| `booking/holdSucceeded` | `createHold` thành công và khớp `requestId` | `hold.status = 'active'`, lưu `holdId`, `expiresAt`, `serverOffsetMs`, cập nhật `guestToken` | **UI thật**: đã nối `SeatSelectionPage` |
| `booking/holdFailed` | `createHold` trả lỗi (409, 422, 429, mạng) | `hold` về `idle`, gán `holdError`, `step` về `seats` | **UI thật**: đã nối `SeatSelectionPage` |
| `booking/holdReleased` | `releaseHold` chủ động nhả ghế | `hold` về `idle`, xóa `holdError`, `step` về `seats` | **Chỉ Provider**: chưa có UI trang nghiệp vụ gọi tại mốc đối chiếu |
| `booking/holdExpired` | `useHoldCountdown` khi `remainingMs <= 0` | `hold` về `idle`, `holdError.code = 'HOLD_EXPIRED'`, `step` về `seats`, giữ `showtimeId` | **UI thật**: đã nối `CheckoutPage` |
| `booking/comboQuantitySet` | `setComboQuantity(comboId, quantity)` | Cập nhật hoặc xóa mục trong bản đồ `combos` (chặn số âm hoặc không nguyên) | **UI thật**: đã nối CheckoutPage |
| `booking/contactChanged` | `updateContact(partial)` | Chỉ cập nhật 3 trường cho phép: `fullName`, `email`, `phone` | **UI thật**: đã nối CheckoutPage |
| `booking/stepAdvanced` | `nextStep` (kiểm tra `selectCanAdvance`) | Tiến bước `seats -> combos -> details` khi hold còn hạn | **Chỉ Provider**: chưa có UI trang nghiệp vụ gọi tại mốc đối chiếu |
| `booking/stepReturned` | `previousStep` | Lùi bước `details -> combos -> seats` | **Chỉ Provider**: chưa có UI trang nghiệp vụ gọi tại mốc đối chiếu |
| `booking/bookingReset` | `reset` sau khi hoàn tất hoặc hủy luồng | Reset toàn bộ state đặt vé (`showtimeId = null`), giữ `guestToken` | **Chỉ Provider**: chưa có UI trang nghiệp vụ gọi tại mốc đối chiếu |

## Phân bổ quyền sở hữu state trên front-end

```mermaid
flowchart TD
  root["Phân bổ state front-end (apps/web)"]
  url["1. URL (params, searchParams)"]
  server["2. Server Cache (TanStack Query)"]
  flux["3. Context và Reducer (Flux)"]
  mem["4. Token RAM và sessionStorage"]
  local["5. State cục bộ component"]

  root --> url
  root --> server
  root --> flux
  root --> mem
  root --> local
```

### Bảng đối chiếu quyền sở hữu state tại `1748571`

| Nơi lưu state | Dữ liệu nắm giữ | Nguồn cài đặt thực tế |
| --- | --- | --- |
| URL (`params`, `searchParams`) | `movieId`, `showtimeId`, `cinemaId`; bộ lọc phim và suất chiếu; tab quản trị (`?tab=genres`, `?tab=combos`); `page`, `pageSize`, `sort` và bộ lọc của các bảng quản trị (`DataTable`); cờ `?mock=1` ở DEV; `token` xác thực hoặc đặt lại mật khẩu | [movies-page.jsx](../../../apps/web/src/features/catalog/pages/movies-page.jsx), [showtime-section.jsx](../../../apps/web/src/features/catalog/components/showtime-section.jsx), [use-data-table.js](../../../apps/web/src/components/data-table/use-data-table.js), [admin/movies/movies-page.jsx](../../../apps/web/src/features/admin/movies/movies-page.jsx), [pricing-page.jsx](../../../apps/web/src/features/admin/pricing/pricing-page.jsx), [showtimes-page.jsx](../../../apps/web/src/features/admin/showtimes/showtimes-page.jsx) |
| Server Cache (TanStack Query) | Danh mục công khai (`['catalog', ...]`), sơ đồ ghế (`['seat-map', showtimeId]` polling 5 giây), tài khoản (`['account', 'me', version]`, `['account', 'bookings', ...]`), quản trị rạp và phòng (`['admin', 'cinemas', ...]`, `['admin', 'rooms', ...]`), quản trị danh mục phim/giá/combo/suất chiếu (`['admin', 'catalog', ...]`, tự vô hiệu hóa chéo với `['catalog']` và các lookup cụm rạp/phòng) | [catalog-queries.js](../../../apps/web/src/features/catalog/catalog-queries.js), [use-seat-map.js](../../../apps/web/src/features/booking/use-seat-map.js), [use-auth.js](../../../apps/web/src/features/auth/use-auth.js), [cinema-admin-queries.js](../../../apps/web/src/features/admin/cinemas/cinema-admin-queries.js), [movie-admin-queries.js](../../../apps/web/src/features/admin/movies/movie-admin-queries.js), [pricing-admin-queries.js](../../../apps/web/src/features/admin/pricing/pricing-admin-queries.js), [showtime-admin-queries.js](../../../apps/web/src/features/admin/showtimes/showtime-admin-queries.js) |
| Context và Reducer (Flux) | Luồng đặt vé nhiều bước (`BookingProvider`); trạng thái khôi phục phiên lúc mở ứng dụng (`AuthRecoveryContext`) | [booking-provider.jsx](../../../apps/web/src/features/booking/booking-provider.jsx), [auth-bootstrap.jsx](../../../apps/web/src/app/auth-bootstrap.jsx) |
| Token RAM và `sessionStorage` | `accessToken` và `authVersion` trong biến bộ nhớ (không dùng `localStorage`); `cinema.guestToken` trong `sessionStorage` | [lib/auth.js](../../../apps/web/src/lib/auth.js), [lib/guest-token.js](../../../apps/web/src/lib/guest-token.js), [lib/api.js](../../../apps/web/src/lib/api.js) |
| State cục bộ component | `lostNotice`, `holdActionError`, `isSeatSelectionValid` ở trang chọn ghế; `remainingMs`, `expiredHoldId` ở bộ đếm ngược; bản nháp và undo stack (`seatEditorReducer`) ở trình chỉnh ghế; trạng thái hộp thoại tạo/sửa/xóa, banner phản hồi (`feedback`) và biểu mẫu cục bộ ở các màn hình tài khoản và quản trị | [seat-selection-page.jsx](../../../apps/web/src/features/booking/seat-selection-page.jsx), [use-hold-countdown.js](../../../apps/web/src/features/booking/use-hold-countdown.js), [seat-editor.jsx](../../../apps/web/src/features/admin/cinemas/seat-editor.jsx), [account-form.jsx](../../../apps/web/src/features/auth/account-form.jsx), [showtimes-page.jsx](../../../apps/web/src/features/admin/showtimes/showtimes-page.jsx) |

### Phối hợp giữa các lớp state

- **URL dẫn xuất sang truy vấn và ngữ cảnh**: Tham số URL tạo `queryKey` cho TanStack Query (hỗ trợ chia sẻ liên kết và Back/Forward) đồng thời đồng bộ `showtimeId` và cờ `?mock=1` vào `BookingLayout` và `BookingProvider`.
- **An toàn phiên xác thực**: [lib/api.js](../../../apps/web/src/lib/api.js) gắn header có điều kiện cho mọi request (kể cả [booking-api.js](../../../apps/web/src/features/booking/booking-api.js)): chỉ gửi `Authorization` khi có `accessToken` trong RAM và chỉ gửi `X-Guest-Token` khi có `guestToken` trong `sessionStorage`. Khi gặp `401` (`UNAUTHENTICATED`, `TOKEN_EXPIRED`, `INVALID_TOKEN`) ở các request đủ điều kiện (ngoài `/api/v1/auth/*` trừ `/api/v1/auth/change-password`, không dùng body `ReadableStream`), client chỉ gọi `POST /api/v1/auth/refresh` (gom trùng request đang chạy) khi `getAccessToken() === accessToken`; nếu token trong RAM đã đổi và phiên vẫn hợp lệ (`assertCurrentSession`), client bỏ qua bước refresh lần hai và thử lại tối đa một lần với token mới. Khi `authVersion` đổi (đăng nhập, đăng xuất hoặc đồng bộ tab), [App.jsx](../../../apps/web/src/app/App.jsx) gọi `queryClient.clear()` để tránh lộ cache giữa hai phiên.
- **Ranh giới giữa Flux và state cục bộ**: `BookingProvider` chỉ lưu trạng thái nghiệp vụ xuyên tuyến giữa chọn ghế và checkout (checkout đã nối `setComboQuantity` và `updateContact`; `releaseHold`/`nextStep`/`previousStep`/`reset` hiện chỉ có ở tầng Provider); các thông báo tạm và bản nháp cục bộ không đẩy lên Context nhằm tránh re-render lan rộng.

PR #90 bổ sung đọc hồ sơ customer để điền ô liên hệ trống chưa chỉnh sửa. Form giữ thao tác nhập/xóa của người dùng khi hồ sơ refetch; không thay quyền sở hữu state hoặc giá do server quyết định. Xem [project-status](../../ai/project-status.md).
