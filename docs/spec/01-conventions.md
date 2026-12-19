# Quy ước chung

Quy ước này áp dụng cho cả bốn mảng. Muốn đổi điều gì thì góp ý bằng comment và cả nhóm chốt trước hết ngày 2 của tuần 1; sau đó chỉ đổi khi cả nhóm đồng ý.

## 1. Cấu trúc repo

```text
cinema/
├─ apps/web/                  # SPA React (Vite), cổng 5173
├─ services/api/              # Dịch vụ lõi (Express 5), cổng 3001
├─ services/payment/          # Dịch vụ thanh toán giả lập, cổng 3002
├─ services/notification/     # Dịch vụ thông báo (email, QR), cổng 3003
├─ packages/contracts/        # schema zod, enum, hằng số dùng chung FE và BE
├─ docker-compose.yml
├─ .env.example
└─ .github/workflows/ci.yml
```

Mỗi service theo kiểu MVC trong SOA: `routes` → `controller` → `service` → `repository`. Bên trong `services/api`:

```text
src/
├─ app.js              # tạo Express app (export để Supertest dùng)
├─ server.js           # listen, tắt êm
├─ config/             # đọc và kiểm chứng biến môi trường bằng zod
├─ middlewares/        # authenticate, authorize, scopeToCinema, validate, rateLimit, errorHandler
├─ modules/            # auth, users, catalog, booking, operations, webhooks
│  └─ <module>/        # routes.js, controller.js, service.js, repository.js, schema.js
└─ utils/
migrations/  seeds/  tests/  README.md  Dockerfile
```

Core có CSDL riêng (`cinema_core`), Payment có CSDL riêng (`cinema_payment`), Notification không có CSDL. Không service nào truy cập CSDL của service khác.

Ngôn ngữ lập trình: JavaScript (ES2023, ES Module). Muốn dùng TypeScript thì cả nhóm phải đồng ý trước hết ngày 2.

## 2. Git và Pull Request

- Nhánh `main` được bảo vệ: chỉ merge qua Pull Request, CI xanh, có ít nhất 1 người khác duyệt. Không commit thẳng lên `main`.
- Tên nhánh: `feature/<mã task>-<mô tả ngắn>` hoặc `fix/<mã task>-<mô tả ngắn>`. Ví dụ `feature/3.3-seat-hold`.
- Tên commit theo Conventional Commits kèm mã task: `feat(3.3): giữ ghế có thời hạn`. Loại commit: `feat`, `fix`, `test`, `docs`, `refactor`, `chore`, `ci`.
- Một task là một Pull Request, càng nhỏ càng tốt. Merge bằng squash rồi xóa nhánh. Rebase lên `main` trước khi mở PR.
- Không commit `.env`, khóa ký, `node_modules`, `dist`. Chỉ commit `.env.example`.
- Task xong (Definition of Done) khi: code chạy được, có test, CI xanh, PR được duyệt, OpenAPI và README được cập nhật nếu đổi API, không có bí mật trong code hay log.

Mẫu mô tả Pull Request:

```markdown
## Task
Mã task và tên task, ví dụ: 3.3 – Giữ ghế có thời hạn

## Đã làm
- ...

## Checklist
- [ ] Chạy test cục bộ và CI xanh
- [ ] Đã cập nhật OpenAPI và README nếu đổi API
- [ ] Không có bí mật trong code hoặc log
- [ ] Có ảnh chụp màn hình nếu đổi giao diện
```

## 3. Quy ước đặt tên và dữ liệu

| Hạng mục | Quy ước | Ví dụ |
| :-- | :-- | :-- |
| Ngôn ngữ | Code, bảng, cột, endpoint, trường JSON bằng tiếng Anh; giao diện tiếng Việt có dấu | `showtimes`, nút “Đặt vé” |
| File, thư mục | kebab-case; component React dùng PascalCase | `seat-map.jsx` chứa `SeatMap` |
| Biến, hàm | camelCase; hằng số UPPER\_SNAKE\_CASE; hook bắt đầu bằng `use` | `holdTtlSeconds`, `MAX_SEATS` |
| Bảng, cột CSDL | snake\_case, tên bảng số nhiều; khóa chính `id` kiểu UUID (`gen_random_uuid()`); khóa ngoại `<bảng đơn>_id` | `booking_combos.booking_id` |
| Trường JSON | camelCase; Knex dùng `knexSnakeCaseMappers` để đổi qua lại ở lớp repository | `startsAt` ↔ `starts_at` |
| Endpoint | Bắt đầu bằng `/api/v1`, kebab-case, danh từ số nhiều | `/api/v1/price-rules` |
| Enum | Cột kiểu `text` kèm `CHECK`, giá trị snake\_case; định dạng phim giữ nguyên `2D`, `3D`, `IMAX` | `pending_payment` |
| Thời gian | CSDL dùng `timestamptz`; API trả ISO 8601 UTC; FE hiển thị bằng `Intl` múi giờ `Asia/Ho_Chi_Minh`; tham số `date=YYYY-MM-DD` hiểu theo giờ Việt Nam | `2026-12-20T12:30:00Z` |
| Tiền | Số nguyên đơn vị VND, không có số lẻ; FE hiển thị `95.000 ₫` | `price: 95000` |

## 4. Chuẩn REST dùng chung

Mọi service trả JSON theo ba dạng sau.

Một tài nguyên:

```json
{ "data": { "id": "b6f3...", "title": "..." } }
```

Danh sách có phân trang:

```json
{ "data": [ { "id": "..." } ], "meta": { "page": 1, "pageSize": 20, "total": 135, "totalPages": 7 } }
```

Lỗi (thông điệp tiếng Việt, không bao giờ chứa stack trace hay lỗi CSDL):

```json
{ "error": { "code": "VALIDATION_ERROR", "message": "Dữ liệu không hợp lệ", "details": [ { "field": "email", "message": "Email không đúng định dạng" } ], "requestId": "7b0c1d2e-..." } }
```

Phân trang và sắp xếp: `page` từ 1 (mặc định 1); `pageSize` mặc định 20, tối đa 100; `sort=<cột>:asc` hoặc `sort=<cột>:desc` với cột nằm trong danh sách cho phép của từng endpoint. Bộ lọc dùng query param trùng tên trường.

| Mã | Dùng khi | Mã lỗi (`error.code`) |
| :-- | :-- | :-- |
| 200 | Thành công |  |
| 201 | Tạo mới thành công (kèm header `Location`) |  |
| 204 | Thành công, không có nội dung (xóa, đăng xuất) |  |
| 400 | JSON sai cú pháp | `BAD_REQUEST` |
| 401 | Chưa xác thực hoặc xác thực sai | `UNAUTHENTICATED`, `TOKEN_EXPIRED`, `INVALID_TOKEN`, `INVALID_CREDENTIALS`, `REFRESH_REUSED`, `INVALID_SIGNATURE` |
| 403 | Không đủ quyền | `FORBIDDEN`, `EMAIL_NOT_VERIFIED`, `ACCOUNT_LOCKED`, `ORIGIN_NOT_ALLOWED` |
| 404 | Không tìm thấy; cũng dùng cho tài nguyên của người khác để chống IDOR | `NOT_FOUND` |
| 409 | Xung đột trạng thái hoặc dữ liệu | `SEAT_UNAVAILABLE`, `HOLD_EXPIRED`, `EMAIL_TAKEN`, `SHOWTIME_OVERLAP`, `INVALID_STATE`, `CANCELLATION_NOT_ALLOWED`, `TICKET_ALREADY_USED` |
| 413 | Body quá lớn | `PAYLOAD_TOO_LARGE` |
| 422 | Sai dữ liệu đầu vào (zod) hoặc vi phạm quy tắc chọn ghế | `VALIDATION_ERROR`, `INVALID_SEAT_SELECTION` |
| 429 | Vượt giới hạn tần suất (kèm `Retry-After`) | `RATE_LIMITED` |
| 500 | Lỗi không lường trước | `INTERNAL_ERROR` |

Cách cài đặt: lỗi nghiệp vụ `throw new AppError(code, status, message, details)`, một middleware lỗi duy nhất chuyển thành response ở trên.

Header `X-Request-Id`: sinh mới nếu request không có, trả lại trong response, chuyển tiếp khi gọi service khác và ghi vào mọi dòng log (pino-http, log JSON). Không ghi mật khẩu, token, API key, chữ ký vào log.

## 5. Kiểm chứng dữ liệu và OpenAPI

- Mọi body, query, params đi qua middleware `validate(schema)` dùng zod. Schema dùng chung FE và BE đặt trong `packages/contracts`; schema riêng của một module đặt trong `modules/<tên>/schema.js`.
- Đặc tả OpenAPI 3.1 sinh từ schema zod bằng zod-to-openapi: `npm run openapi:generate` tạo `openapi.json`; `npm run openapi:lint` chạy Redocly CLI. CI kiểm tra file đã được sinh lại và không lỗi.
- Mỗi PR đổi API phải đổi OpenAPI trong cùng PR. Swagger UI nằm ở `/docs`.

## 6. Front-end

Cấu trúc `apps/web/src`:

```text
app/            # router, providers (QueryClient, Auth, Booking), layout
features/       # auth, catalog, booking, admin, operations (mỗi mảng một vài feature)
components/ui/  # shadcn/ui đã sao chép vào
lib/            # api client, format (VND, ngày, giờ), auth token
mocks/          # dữ liệu giả đúng theo hợp đồng API khi BE chưa xong
```

| Loại state | Nơi lưu | Ví dụ |
| :-- | :-- | :-- |
| Dữ liệu server | TanStack Query (query key rõ ràng) | `['movies', filters]`, `['seats', showtimeId]` |
| State trên URL | `searchParams` | bộ lọc, trang, ngày chọn |
| Luồng đặt vé nhiều bước | Context + `useReducer` (mẫu Flux: action → reducer → state) | `BookingProvider` giữ suất chiếu, ghế, combo, thông tin liên hệ |
| State cục bộ của component | `useState` | đóng/mở hộp thoại |
| Access token | Biến trong bộ nhớ của module `lib/auth` | không dùng `localStorage` |

- Dùng React Router Data Router, định nghĩa route dạng object, trang tải bằng `lazy`, route lồng nhau cho layout.
- Biểu mẫu dùng react-hook-form với zod resolver; lỗi 422 từ server được gán vào từng trường theo `error.details[].field`.
- Mọi định dạng tiền, ngày, giờ đi qua `lib/format.js`, không tự định dạng rải rác.
- Mọi trang có trạng thái đang tải, rỗng, lỗi; `label` cho ô nhập, `alt` cho ảnh, thao tác chính dùng được bằng bàn phím; thiết kế mobile-first, kiểm tra ở 360, 768, 1280 px.

Danh sách route:

| Đường dẫn | Trang | Ai vào được |
| :-- | :-- | :-- |
| `/` | Trang chủ: phim đang chiếu | Mọi người |
| `/movies` | Danh sách phim, tìm kiếm, bộ lọc | Mọi người |
| `/movies/:movieId` | Chi tiết phim và lịch chiếu | Mọi người |
| `/showtimes/:showtimeId/seats` | Chọn ghế | Mọi người |
| `/checkout` | Chọn bắp nước, nhập thông tin | Mọi người (đang giữ ghế) |
| `/payment/:bookingId` | Thanh toán giả lập và vé QR | Chủ đặt chỗ |
| `/lookup` | Tra cứu và hủy vé bằng mã | Mọi người |
| `/login`, `/register`, `/verify-email`, `/forgot-password`, `/reset-password` | Tài khoản | Mọi người |
| `/me`, `/me/bookings` | Hồ sơ, lịch sử đặt vé | Customer |
| `/admin` | Dashboard báo cáo | Manager, admin |
| `/admin/cinemas`, `/admin/cinemas/:cinemaId/rooms` | Cụm rạp, phòng, sơ đồ ghế | Admin |
| `/admin/movies`, `/admin/pricing` | Phim, thể loại, bảng giá, combo | Admin |
| `/admin/showtimes` | Suất chiếu | Manager, admin |
| `/admin/bookings` | Đặt chỗ | Manager, admin |
| `/admin/users` | Người dùng | Admin |
| `/admin/check-in` | Soát vé | Staff, manager, admin |

### Địa chỉ API ở front-end

FE luôn gọi API bằng đường dẫn tương đối `/api/v1/...` (và `/share/...` cho trang chia sẻ phim), không bao giờ gắn cứng `http://localhost:3001` hay URL của Render. Ở mọi môi trường có một proxy cùng origin (Vite khi dev, nginx trong Docker Compose, Vercel rewrites trên cloud) để cookie refresh token `SameSite=Strict` hoạt động. Chi tiết ở tab Môi trường và dữ liệu mẫu, mục 7.1.
