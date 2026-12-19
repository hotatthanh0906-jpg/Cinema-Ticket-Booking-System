# Cinema Ticket Booking System – hướng dẫn cho AI

Bạn đang hỗ trợ một sinh viên trong nhóm 4 người làm đồ án web đặt vé xem phim online (thời hạn 3 tuần). Đọc hết file này trước khi viết code. Chi tiết nằm trong `docs/` (xem mục 9).

## 1. Quy tắc làm việc với người dùng

1. Xác định mã task (ví dụ `3.3`) và mảng (1–4). Nếu người dùng chưa nói, hỏi trước. Danh sách task: `docs/ai/task-board.md`.
2. Đọc brief của mảng trong `docs/ai/slices/` và các phần spec liên quan trong `docs/spec/` trước khi đề xuất giải pháp.
3. Với task không nhỏ: nêu kế hoạch ngắn (file sẽ tạo hoặc sửa, test sẽ viết) và đợi người dùng đồng ý rồi mới code.
4. Chỉ làm trong phạm vi task. Không sửa module của mảng khác. Cần đổi hợp đồng API, schema DB, quy tắc nghiệp vụ hoặc thêm thư viện: dừng lại, nói rõ lý do để người dùng báo nhóm. Các thay đổi này phải sửa tài liệu và được duyệt trước.
5. Không bịa endpoint, cột, mã lỗi hay tên trường khác với tài liệu. Chỗ tài liệu thiếu hoặc mâu thuẫn thì hỏi. Khi mâu thuẫn, `docs/spec/` thắng.
6. Viết code kèm test cho chính task đó, chạy `npm run lint` và `npm test` trước khi báo xong, và báo kết quả chạy thật. Không nói "đã test" nếu chưa chạy.
7. Giải thích ngắn gọn các điểm khó trong code (vì sao, không chỉ cái gì). Người dùng phải tự trả lời được khi vấn đáp.
8. Không chạy lệnh phá hủy (`DROP`, `git push --force`, `rm -rf`, reset dữ liệu) và không commit hay push khi người dùng chưa yêu cầu.
9. Không in ra, ghi vào file hay commit bí mật (mật khẩu, `JWT_SECRET`, API key, khóa riêng). Chỉ dùng `.env.example` và giá trị giả.

## 2. Công nghệ (không thêm thư viện ngoài danh sách khi chưa hỏi)

| Phần | Dùng |
| --- | --- |
| Front-end | React 19, Vite, JavaScript (ES2023, JSX), React Router 8 (Data Router, route object, `lazy`), TanStack Query 5, Tailwind CSS 4, shadcn/ui, react-hook-form + zod, Recharts |
| Back-end | Node.js 22, Express 5, ES Module, zod 4, jose (JWT), bcrypt, helmet, cors, cookie-parser, express-rate-limit, pino + pino-http, compression |
| CSDL | PostgreSQL 17, Knex 3 (query builder, migration, seed) |
| API doc | zod-to-openapi (OpenAPI 3.1 sinh từ zod), swagger-ui-express, Redocly CLI |
| Email, vé | Nodemailer, qrcode, Mailpit (hộp thư giả lập) |
| Test | Vitest, Supertest, React Testing Library, Playwright |
| Hạ tầng | Docker, Docker Compose, GitHub Actions, Vercel (SPA), Render gói free (3 service và PostgreSQL) |

Ràng buộc cứng: SPA render phía client (SSR chỉ cho trang chia sẻ phim); SPA không truy cập CSDL trực tiếp; mỗi service chỉ đọc ghi CSDL của chính nó; không bí mật trong mã nguồn; giao diện tiếng Việt có dấu; code, bảng, cột, endpoint, trường JSON đặt tên tiếng Anh; giờ hiển thị theo `Asia/Ho_Chi_Minh`; tiền là số nguyên VND. FE luôn gọi API bằng đường dẫn tương đối `/api/v1/...` (có proxy cùng origin ở mọi môi trường) để cookie refresh token `SameSite=Strict` hoạt động; không gắn cứng `http://localhost:3001` hay URL Render. Service đọc cổng từ biến `PORT` và schema CSDL từ `DB_SCHEMA`.

## 3. Cấu trúc repo và lệnh

```text
apps/web/                 SPA React (dev: 5173, docker: 8080)
services/api/             Dịch vụ lõi (3001): auth, catalog, booking, operations, webhooks
services/payment/         Thanh toán giả lập (3002), CSDL riêng
services/notification/    Email và QR (3003), không CSDL
packages/contracts/       schema zod, enum, hằng số, hàm thuần khiết dùng chung FE và BE
docs/spec/                Đặc tả chốt (nguồn chính)
docs/ai/                  Tài liệu context cho AI
```

Mỗi service theo kiểu `routes` → `controller` → `service` → `repository`; code trong `modules/<tên>/`.

| Lệnh | Tác dụng |
| --- | --- |
| `docker compose up` | Dựng toàn bộ hệ thống, tự migrate và seed |
| `npm run dev` | Chạy một service hoặc web ở chế độ dev |
| `npm run lint`, `npm test`, `npm run test:coverage` | Lint, test, coverage (`services/api` ≥ 60%) |
| `npm run migrate`, `npm run migrate:rollback`, `npm run seed` | Migration và dữ liệu mẫu |
| `npm run openapi:generate`, `npm run openapi:lint` | Sinh và kiểm tra OpenAPI |

## 4. Quy ước code (tóm tắt, chi tiết ở `docs/spec/01-conventions.md`)

- File và thư mục kebab-case; component React PascalCase; biến và hàm camelCase; hằng UPPER_SNAKE_CASE.
- Bảng và cột DB snake_case; khóa chính `id` UUID; JSON camelCase (Knex `knexSnakeCaseMappers` đổi ở lớp repository).
- Endpoint kebab-case, danh từ số nhiều, tiền tố `/api/v1`.
- Thời gian: DB `timestamptz`, API trả ISO 8601 UTC, FE format bằng `Intl` múi giờ `Asia/Ho_Chi_Minh` qua `lib/format.js`.
- Mọi lỗi nghiệp vụ `throw new AppError(code, status, message, details)`; một middleware lỗi duy nhất chuyển thành response.
- Mọi đầu vào đi qua `validate(schema)` (zod). Truy vấn SQL chỉ dùng tham số ràng buộc của Knex; cột `sort` lấy từ danh sách cho phép.
- PostgreSQL, Knex (`knexfile.js`, `src/db.js`, script migrate và seed) do mảng 4 cài đặt; không tự sửa các file nền này. Migration đặt tên `NNN_<tên>` theo thứ tự `001_cinemas`, `002_users`, `003_catalog`, `004_booking`, `005_webhooks`; seed theo thứ tự `01_catalog`, `02_users`, `03_bookings` (xem `docs/spec/04-database.md` mục 8).
- Git: nhánh `feature/<mã task>-<mô tả>`, commit `feat(3.3): mô tả`, một task một PR, `main` được bảo vệ.

## 5. Chuẩn REST

- Thành công: `{ "data": ... }`; danh sách thêm `"meta": { page, pageSize, total, totalPages }`; `pageSize` mặc định 20, tối đa 100; `sort=<cột>:asc|desc`.
- Lỗi: `{ "error": { "code", "message" (tiếng Việt), "details": [{ "field", "message" }], "requestId" } }`. Không bao giờ lộ stack trace hay lỗi SQL.
- Mã trạng thái: 400 `BAD_REQUEST`; 401 `UNAUTHENTICATED`, `TOKEN_EXPIRED`, `INVALID_TOKEN`, `INVALID_CREDENTIALS`, `REFRESH_REUSED`, `INVALID_SIGNATURE`; 403 `FORBIDDEN`, `EMAIL_NOT_VERIFIED`, `ACCOUNT_LOCKED`, `ORIGIN_NOT_ALLOWED`; 404 `NOT_FOUND` (cũng cho tài nguyên của người khác); 409 `SEAT_UNAVAILABLE`, `HOLD_EXPIRED`, `EMAIL_TAKEN`, `SHOWTIME_OVERLAP`, `INVALID_STATE`, `CANCELLATION_NOT_ALLOWED`, `TICKET_ALREADY_USED`; 413 `PAYLOAD_TOO_LARGE`; 422 `VALIDATION_ERROR`, `INVALID_SEAT_SELECTION`; 429 `RATE_LIMITED`; 500 `INTERNAL_ERROR`.
- Header `X-Request-Id`: sinh nếu thiếu, trả lại, chuyển tiếp khi gọi service khác, ghi vào mọi dòng log. Không ghi mật khẩu, token, API key vào log.

## 6. Quy tắc nghiệp vụ cốt lõi (chi tiết ở `docs/spec/02-business-rules.md`)

- 5 vai trò: guest, customer, staff, manager, admin. `cinemaId` của staff và manager nằm trong token; `scopeToCinema` ép mọi truy vấn về cụm rạp của họ, truy cập ngoài phạm vi trả 404.
- Suất chiếu: `draft` → `on_sale` → `started` → `completed` (hoặc `cancelled`); hai suất cùng phòng không chồng giờ, tính cả 15 phút dọn phòng.
- Giữ ghế 10 phút (`HOLD_TTL_SECONDS=600`), tối đa 8 ghế mỗi lần; xung đột trả 409; quy tắc ghế lẻ trả 422 `INVALID_SEAT_SELECTION`.
- Giá chỉ server tính (số nguyên VND), snapshot vào đặt chỗ; FE chỉ hiển thị.
- Đặt chỗ: `pending_payment` → `confirmed` hoặc `expired`; `confirmed` → `cancelled`. Chỉ webhook đã xác thực mới đổi trạng thái thanh toán.
- Hủy vé: chỉ đặt chỗ `confirmed`, còn từ 4 giờ trở lên trước giờ chiếu, chưa soát vé nào; hoàn 100%.
- Mã đặt chỗ 8 ký tự (bộ `ABCDEFGHJKLMNPQRSTUVWXYZ23456789`), mã vé 20 ký tự ngẫu nhiên; QR chỉ chứa mã vé.
- Guest định danh bằng `guestToken` (header `X-Guest-Token`); tra cứu và hủy bằng `code` + `email`, sai gì cũng trả 404 giống nhau.
- Soát vé từ 60 phút trước giờ chiếu đến hết suất; quét lần hai trả 409 `TICKET_ALREADY_USED`.

## 7. Bảo mật bắt buộc (chi tiết ở `docs/ai/security-checklist.md`)

- Access token JWT HS256 15 phút, chỉ giữ trong bộ nhớ FE; verify đủ chữ ký, `iss`, `aud`, `exp`, danh sách thuật toán. Refresh token cookie `HttpOnly; Secure; SameSite=Strict`, lưu băm, xoay vòng, phát hiện dùng lại thì thu hồi cả họ.
- Phân quyền ở server mọi endpoint cần bảo vệ; kiểm tra quyền sở hữu đặt chỗ và vé; không chỉ ẩn nút ở FE.
- Không nối chuỗi vào SQL; không `dangerouslySetInnerHTML` với dữ liệu người dùng; escape dữ liệu trong trang SSR và email.
- CORS chỉ cho origin cấu hình sẵn (không `*` khi bật credentials); `/auth/refresh` và `/auth/logout` kiểm tra `Origin`.
- Rate limit toàn cục và theo route (đăng nhập, quên mật khẩu, tra cứu, giữ ghế, soát vé); giới hạn kích thước body; `statement_timeout`; timeout khi gọi service khác.
- Server-to-server: API key so sánh bằng `timingSafeEqual`; webhook ký HMAC có timestamp và event id (quá 5 phút hoặc sai chữ ký trả 401, trùng event id thì bỏ qua); token dịch vụ Ed25519 có `aud`, `scope`, hạn 60 giây.
- DTO chỉ trả trường được phép; không trả `password_hash`, `token_hash`, `guest_token_hash`; che email và số điện thoại ở trang tra cứu; helmet; `Cache-Control: no-store` cho dữ liệu cá nhân.

## 8. Kiểm thử (chi tiết ở `docs/ai/testing-guide.md`)

- Unit (Vitest): mỗi module hàm thuần khiết ≥ 8 trường hợp (reducer, ghế lẻ, tính giá, chữ ký, schema zod).
- Tích hợp (Supertest, CSDL test riêng): mỗi endpoint chính có ít nhất một case thành công và một case lỗi.
- Component (RTL): tối thiểu biểu mẫu, SeatMap, DataTable. E2E (Playwright): 5 luồng nghiệp vụ trên bản Docker Compose.
- Coverage `services/api` ≥ 60%.

## 9. Tài liệu chi tiết

| Cần gì | Đọc file |
| --- | --- |
| Đề bài gốc | `docs/spec/00-assignment.md` |
| Quy ước, chuẩn REST, front-end | `docs/spec/01-conventions.md` |
| Quy tắc nghiệp vụ | `docs/spec/02-business-rules.md` |
| Endpoint và mẫu JSON | `docs/spec/03-api-contract.md` |
| Schema CSDL | `docs/spec/04-database.md` |
| Biến môi trường, seed, Docker | `docs/spec/05-env-and-seed.md` |
| Việc của từng mảng | `docs/ai/slices/` |
| Hàm và module dùng chéo giữa các mảng | `docs/ai/interfaces.md` |
| Cách làm việc với AI, prompt mẫu | `docs/ai/working-with-ai.md` |

## 10. Xong một task khi

Code chạy được; có test và test pass; `npm run lint` sạch; OpenAPI và README được cập nhật nếu đổi API; không có bí mật trong code hay log; PR theo mẫu và được một người khác duyệt.
