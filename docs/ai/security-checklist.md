# Danh sách bảo mật

Đề bài yêu cầu mỗi vấn đề dưới đây có biện pháp xử lý trong code, được kiểm thử và ghi kết quả vào báo cáo (15% điểm cùng phần test). File này nói cách cài đặt và cách kiểm thử cho từng mục. Mảng 1 điều phối mục 7.5 (chạy toàn bộ danh sách và ghi kết quả), nhưng mỗi mảng tự chịu trách nhiệm cho code của mình.

Mẫu code chỉ để minh họa, đặt tên theo biến môi trường trong `docs/spec/05-env-and-seed.md`.

## 1. JWT (mảng 1)

- Access token hạn 15 phút, chỉ giữ trong bộ nhớ FE. Khóa `JWT_SECRET` từ biến môi trường, tối thiểu 32 byte; thiếu hoặc ngắn hơn thì service không khởi động.
- Verify đầy đủ:

```js
import { jwtVerify } from 'jose';

const { payload } = await jwtVerify(token, secretKey, {
  issuer: env.JWT_ISSUER,
  audience: env.JWT_AUDIENCE,
  algorithms: ['HS256'],
});
```

- Kiểm thử: sửa payload rồi giữ chữ ký cũ; token hết hạn; token `alg: none`; token ký bằng khóa khác. Tất cả phải trả 401.

## 2. Refresh token (mảng 1)

- Token là chuỗi ngẫu nhiên (`crypto.randomBytes(32)`), CSDL chỉ lưu băm SHA-256, không lưu token gốc.
- Cookie:

```js
res.cookie('refresh_token', token, {
  httpOnly: true,
  secure: env.COOKIE_SECURE,
  sameSite: 'strict',
  path: '/api/v1/auth',
  maxAge: 7 * 24 * 3600 * 1000,
});
```

- Xoay vòng: mỗi lần `/auth/refresh`, đánh dấu token cũ là đã dùng (`revoked_at`, `replaced_by`) và cấp token mới cùng `family_id`.
- Phát hiện dùng lại: nếu nhận token đã bị thu hồi, thu hồi mọi token cùng `family_id` rồi trả 401 `REFRESH_REUSED`.
- Logout thu hồi họ refresh token hiện tại; đổi mật khẩu, đặt lại mật khẩu và khóa tài khoản thu hồi toàn bộ refresh token của người dùng (theo API contract).
- Kiểm thử: dùng lại refresh token cũ thì 401 và phiên mới nhất của cùng họ cũng bị đăng xuất.

## 3. Phân quyền và IDOR (mọi mảng)

- Mọi route cần bảo vệ đi qua `authenticate` rồi `authorize(...)`; staff và manager thêm `scopeToCinema`. Kiểm tra ở server, không dựa vào việc FE ẩn nút.
- Truy vấn của staff và manager luôn có điều kiện `cinema_id` ở lớp repository.
- Đặt chỗ, vé, lịch sử: so khớp `user_id` hoặc `guest_token_hash` với người gọi. Không khớp thì trả 404, không trả 403 (không để lộ sự tồn tại).
- Kiểm thử: customer gọi API quản trị (403); manager rạp A sửa suất, xem đặt chỗ, xem báo cáo của rạp B (404); đổi `id` đặt chỗ trên URL sang của người khác (404).

## 4. Injection và XSS (mọi mảng)

- Chỉ dùng tham số ràng buộc của Knex: `where({ id })`, `whereRaw('title_search ILIKE ?', [pattern])`. Không bao giờ ghép chuỗi vào SQL.
- Cột sắp xếp lấy từ danh sách cho phép:

```js
const SORTABLE = new Set(['releaseDate', 'title']);
const column = SORTABLE.has(sortField) ? SORT_COLUMN_MAP[sortField] : 'release_date';
```

- Mọi đầu vào đi qua zod. React tự escape; không dùng `dangerouslySetInnerHTML` với dữ liệu người dùng. Trang SSR và email dùng hàm escape HTML cho mọi giá trị chèn vào.
- Kiểm thử: nhập `' OR 1=1 --` vào `q` và `sort`; nhập `<script>alert(1)</script>` vào tên phim, họ tên người đặt rồi xem trang SSR, email, giao diện.

## 5. CSRF và CORS (mảng 1)

- API dùng header `Authorization` nên không bị CSRF. Hai endpoint dùng cookie (`/auth/refresh`, `/auth/logout`) kiểm tra header `Origin` nằm trong `ALLOWED_ORIGINS`, sai thì 403 `ORIGIN_NOT_ALLOWED`.
- CORS chỉ cho origin trong danh sách; không dùng `*` khi bật `credentials: true`.
- Cookie refresh dùng `SameSite=Strict`, nên SPA và API phải cùng site: FE gọi `/api/v1/...` qua proxy cùng origin (Vite, nginx, Vercel rewrites). `ALLOWED_ORIGINS` chứa URL của SPA vì header `Origin` là của SPA.
- Kiểm thử: gửi request từ origin lạ thì bị từ chối; form ở trang khác gọi `/auth/refresh` thì 403.

## 6. Từ chối dịch vụ (mọi mảng)

- `express-rate-limit` toàn cục và theo route: đăng nhập, quên mật khẩu, tra cứu guest, giữ ghế, soát vé. Trả 429 kèm `Retry-After`.
- `express.json({ limit: '100kb' })`; quá lớn thì 413. `pageSize` tối đa 100.
- `statement_timeout` cho role CSDL của ứng dụng; timeout cho mọi lời gọi giữa các service.
- Chống giữ ghế ảo: mỗi người một lần giữ hiệu lực mỗi suất, rate limit theo IP và người dùng, giữ có hạn 10 phút.
- Kiểm thử: gửi liên tục request đăng nhập (429); body quá lớn (413).

## 7. Bảo mật server-to-server (mảng 4)

- API key so sánh bằng `crypto.timingSafeEqual` (nhớ kiểm tra độ dài hai buffer bằng nhau trước).
- Webhook: ký trên body thô, nên route webhook dùng bộ đọc body thô:

```js
// Core: nhận raw body cho route webhook
app.post('/internal/webhooks/payment', express.raw({ type: 'application/json' }), handler);

function verifySignature({ secret, timestamp, rawBody, signature }) {
  const expected = crypto.createHmac('sha256', secret).update(`${timestamp}.${rawBody}`).digest('hex');
  const a = Buffer.from(expected, 'hex');
  const b = Buffer.from(signature.replace(/^sha256=/, ''), 'hex');
  return a.length === b.length && crypto.timingSafeEqual(a, b);
}
```

- Từ chối 401 nếu chữ ký sai hoặc `|now - timestamp| > 300` giây. Lưu `event_id` vào `webhook_events`; nhận lại cùng `event_id` thì trả 200 và bỏ qua.
- Token dịch vụ Ed25519: Core ký, Payment và Notification chỉ giữ khóa công khai; kiểm tra chữ ký, `iss`, `aud`, `exp`, `scope`.
- Kiểm thử: webhook sai chữ ký (401); webhook cũ hơn 5 phút (401); gửi lại cùng event id không tạo thêm vé; token dịch vụ sai `aud` (401).

## 8. Dữ liệu từ server đến client (mọi mảng)

- DTO chỉ chọn trường được phép. Không trả `password_hash`, `token_hash`, `guest_token_hash`, thông tin nội bộ.
- Lỗi 500 chỉ trả `INTERNAL_ERROR` và `requestId`, chi tiết ghi vào log.
- Trang tra cứu guest che dữ liệu: email dạng `n***@gmail.com`, số điện thoại chỉ còn 3 số cuối.
- `helmet()` (CSP, HSTS, nosniff); `Cache-Control: no-store` cho dữ liệu cá nhân và trạng thái ghế; chạy HTTPS khi triển khai.
- Kiểm thử: response không chứa `password_hash`, `token_hash`; cố ý gây lỗi 500 và xem nội dung trả về.

## 9. Bí mật cấu hình và thư viện (mảng 4 điều phối)

- Mọi bí mật qua biến môi trường, chỉ commit `.env.example`; kiểm chứng biến bằng zod khi khởi động.
- Không ghi mật khẩu, token, API key vào log (cấu hình `redact` của pino).
- `npm audit --audit-level=high` chạy trong CI.
- Kiểm thử: tìm chuỗi bí mật trong lịch sử Git (`git log -p`) và trong thư mục `dist` của SPA; xem log khi đăng nhập.

## 10. Ghi kết quả vào báo cáo

Mỗi mục trên có một dòng kết quả: biện pháp đã cài, cách kiểm thử, kết quả (đạt hoặc không), bằng chứng (tên test hoặc ảnh chụp). Báo cáo cũng cần so sánh các kỹ thuật bảo mật server-to-server (API key, HMAC, token dịch vụ): ưu, nhược, vì sao dùng cả ba cho các luồng khác nhau.
