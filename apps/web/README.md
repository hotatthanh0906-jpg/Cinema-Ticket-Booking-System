# Lumia Web

Khung ứng dụng front-end (5.1) và lớp gọi API, quản lý phiên (5.2), thuộc mảng 1.

## Công nghệ

- React 19, Vite, React Router 8.
- TanStack Query 5 quản lý dữ liệu server và cache.
- Tailwind CSS 4, shadcn/ui: Radix Nova, dark mode mặc định.
- Exo 2 Bold/ExtraBold cho tiêu đề; Inter Regular/Medium/SemiBold cho nội dung.
  Font WOFF2 cục bộ có subset tiếng Việt và giấy phép tại `src/assets/fonts/`.
- Vitest, React Testing Library, jsdom.
- Mã dùng chung lấy từ `@cinema/shared`.

## Chạy ứng dụng

Chạy các lệnh từ thư mục gốc repository:

```powershell
npm.cmd ci
npm.cmd run dev:web
```

Mở địa chỉ `Local` mà Vite in ra, mặc định là http://localhost:5173.

### Chế độ dữ liệu giả cho danh mục phim (chỉ dùng khi dev)

Khi backend catalog chưa chạy cục bộ, có thể bật bộ giả lập cô lập cho trang chủ,
danh sách phim, gợi ý tìm kiếm và lịch chiếu bằng biến môi trường:

```powershell
$env:VITE_CATALOG_MOCK='1'; npm.cmd run dev:web
```

- Chỉ hoạt động khi `import.meta.env.DEV && import.meta.env.VITE_CATALOG_MOCK === '1'`;
  không bao giờ tự kích hoạt ở bản build production.
- Dùng trực tiếp fixture và bộ lọc thuần khiết tại `src/mocks/catalog/` và
  `src/features/catalog/`, luôn trả lịch chiếu theo múi giờ `Asia/Ho_Chi_Minh` và
  loại bỏ suất đã qua hoặc chưa mở bán.
- Bỏ biến `VITE_CATALOG_MOCK` (hoặc đặt khác `1`) để gọi thẳng Core API qua `apiFetch`.

## Cấu trúc chính

| Đường dẫn trong `apps/web` | Vai trò |
| --- | --- |
| `src/main.jsx` | Khởi tạo browser router và render ứng dụng |
| `src/app/App.jsx` | QueryClientProvider, RouterProvider và dọn cache khi đổi phiên |
| `src/app/auth-bootstrap.jsx` | Khôi phục phiên khi khởi động, thông báo lỗi và thử lại |
| `src/app/router.jsx` | Khai báo route object và tải trang bằng lazy |
| `src/app/layouts/` | Layout khách hàng và quản trị |
| `src/app/pages/` | Trang 404, trang lỗi và fallback cho route chưa có module |
| `src/components/ui/` | Component shadcn/ui |
| `src/components/brand-logo.jsx` | Logo Lumia dẫn về trang chủ, dùng ở cả hai layout |
| `src/lib/format.js` | Định dạng tiền, ngày và giờ |
| `src/lib/api.js` | HTTP, lỗi, tự refresh và thử lại tối đa một lần |
| `src/lib/auth.js`, `guest-token.js` | Access token trong bộ nhớ; guest token trong sessionStorage |
| `src/lib/auth-sync-*.js`, `auth-refresh-*.js` | Điều phối cookie và refresh giữa các tab |
| `src/lib/query-client.js` | Query Client dùng chung và factory cho test |
| `src/styles.css` | Tailwind, font và biến giao diện |

Alias `@/` trỏ tới `src/`.

Giao diện dùng nền tối, nội dung chính `#E5E7EB`, thông tin phụ `#9CA3AF`.
Các heading tự dùng Exo 2 đậm; tên phim không dùng thẻ heading có thể thêm
`font-heading font-bold` hoặc `font-heading font-extrabold`. Menu/nội dung kế thừa
Inter. `font-variant-numeric: tabular-nums` được kế thừa từ body để căn đều chữ số
ở giờ chiếu, giá vé, số ghế; không đổi múi giờ hay cách format dữ liệu.

## Token màu dùng chung

Thanh đầu trang khách hàng và quản trị có nút icon mở dropdown chọn Sáng/Tối.
Menu hiển thị lựa chọn hiện tại và hỗ trợ bàn phím, Escape, trả focus về nút.
Logo tự đổi giữa `lumia_logo_dark.png` và `lumia_logo_light.png` theo mode,
kể cả khi đổi mode mà không remount layout. `lib/theme.js` giữ thao tác cập nhật
class, màu trình duyệt và subscription dùng chung cho logo/nút.
Lựa chọn giữ nguyên khi điều hướng trong SPA; tải lại trang sẽ trở về nền tối.
Nút không lưu tùy chọn vào Web Storage hay thay đổi phiên đăng nhập.

`src/styles.css` khai báo giá trị ở `:root` và `.dark`; khối `@theme inline`
ánh xạ chúng thành class Tailwind. Dùng token theo ngữ nghĩa để SeatMap và các
trang nghiệp vụ tự nhận màu của theme khi đổi giao diện:

| Mục đích | Biến CSS | Class Tailwind |
| --- | --- | --- |
| Nền trang và chữ chính | `--background`, `--foreground` | `bg-background text-foreground` |
| Bề mặt thẻ/nội dung | `--card`, `--card-foreground` | `bg-card text-card-foreground` |
| Thành phần chính/đang chọn | `--primary`, `--primary-foreground` | `bg-primary text-primary-foreground` |
| Thành phần phụ | `--secondary`, `--secondary-foreground` | `bg-secondary text-secondary-foreground` |
| Nền dịu, nội dung giảm nhấn mạnh | `--muted`, `--muted-foreground` | `bg-muted text-muted-foreground` |
| Hover hoặc tương tác bổ sung | `--accent`, `--accent-foreground` | `bg-accent text-accent-foreground` |
| Thông báo lỗi | `--destructive` | `text-destructive border-destructive` |
| Viền, ô nhập, focus | `--border`, `--input`, `--ring` | `border-border`, `border-input`, `focus-visible:ring-ring` |

Ví dụ phần tử đang chọn dùng `bg-primary text-primary-foreground`, thông tin
phụ dùng `text-muted-foreground`; giữ màu nền và chữ theo đúng cặp trong bảng.
Với CSS thuần, dùng `background-color: var(--primary)` và
`color: var(--primary-foreground)` tương ứng. Mảng 3 ánh xạ các trạng thái ghế
`available`, `held`, `heldByMe`, `sold` sang cách hiển thị của SeatMap trong PR
component; token chung ở đây là điểm dùng lại cho cả theme sáng và tối.

## Tích hợp trang nghiệp vụ

Các route chính đã dùng trang nghiệp vụ thật: danh mục phim, tài khoản/hồ sơ,
chọn ghế/checkout, thanh toán/vé QR, tra cứu/hủy, quản trị, soát vé và dashboard.
Xem [cây route](../../docs/report/8.2/03-routes.md) và
[trạng thái source/PR](../../docs/ai/project-status.md).

Khi triển khai trang thật, thay `lazy` của route tương ứng bằng module
trang nghiệp vụ. Module được tải bằng `lazy` xuất component như sau:

```jsx
export function Component() {
  return <h1>Nội dung trang</h1>;
}
```

Giữ đường dẫn theo `docs/spec/01-conventions.md` và sử dụng layout sẵn có.

Ứng dụng có khôi phục phiên, `useAuth`, guard customer và hai lớp guard quản trị
theo role. Trang đặt vé kiểm tra giữ ghế; API kiểm tra quyền sở hữu, role và
phạm vi rạp. Guard giao diện hỗ trợ điều hướng, còn phân quyền server luôn bắt buộc.

## Gọi API và quản lý dữ liệu server

`apiFetch` nhận đường dẫn bắt đầu bằng `/`, **không gồm** tiền tố `/api/v1`.
Client tự thêm tiền tố và luôn gọi đường dẫn tương đối qua proxy cùng origin.

```js
import { apiFetch } from '@/lib/api';

const { data, meta } = await apiFetch('/movies?page=1');

await apiFetch('/auth/register', {
  method: 'POST',
  json: { email, password, fullName },
});
```

- Trả nguyên envelope `{ data, meta? }`; response `204` trả `null`.
- Tự thêm `Accept`, `Authorization` từ bộ nhớ và `X-Guest-Token` nếu đã lưu.
- Dùng `json` để tự serialize body và đặt `Content-Type`. Không truyền đồng thời
  `json` và `body`; `GET`/`HEAD` không nhận `json`.
- Luôn dùng `credentials: 'include'`, không theo redirect. Mỗi lần HTTP có hạn
  chờ 15 giây, tính cả thời gian đọc body. Việc chờ khóa cookie cũng có hạn 15 giây.
- Lỗi server là `ApiError` với `status`, `code`, `message`, `details`, `requestId`.
  Mỗi phần tử `details` giữ `field`, `message` và `seatId` nếu là chuỗi để giao
  diện đánh dấu ghế lỗi ở response 409/422; các trường lạ hoặc sai kiểu bị loại.
  Lỗi mạng/timeout có `status: 0`, `code: null`; không tự đặt mã lỗi server mới.
- `AbortError` báo request bị hủy hoặc phiên đã thay đổi; bỏ qua kết quả này,
  không hiển thị thông báo lỗi nghiệp vụ cho người dùng.

Ví dụ dùng TanStack Query trong component:

```js
const query = useQuery({
  queryKey: ['movies', page],
  queryFn: ({ signal }) => apiFetch(`/movies?page=${page}`, { signal }),
});
```

Query Client mặc định không tự retry query/mutation. Lớp API tự refresh và thử lại
request tối đa **một lần** khi nhận `401` với `UNAUTHENTICATED`, `TOKEN_EXPIRED`
hoặc `INVALID_TOKEN`. Các endpoint `/auth/*` không tự refresh, trừ `change-password`.
Body dạng `ReadableStream` không được tự phát lại.

Truyền `signal` từ Query hoặc `AbortController` để hủy request. Hủy một request
đang chờ refresh không hủy refresh dùng chung của các request khác.

## Phiên đăng nhập

- `AuthBootstrap` gọi `initializeAuth()` trước khi render ứng dụng. `401` chuyển
  sang trạng thái khách; lỗi mạng/đồng bộ hiển thị thông báo và nút thử lại,
  đồng thời vẫn cho mở khung ứng dụng công khai.
- `apiFetch('/auth/login', { method: 'POST', json })` tự lưu access token thành
  phiên mới khi response hợp lệ. Nơi gọi dùng `data.user` để cập nhật giao diện;
  không cần gọi thêm `setAccessToken` cho cùng response.
- Đăng xuất, đổi mật khẩu và đặt lại mật khẩu thành công xóa token trong bộ nhớ.
  Đổi phiên xóa Query Cache, Mutation Cache và remount provider để bỏ dữ liệu cũ.
  Cache clear không hoàn tác mutation mà server đã thực hiện.
- `refreshAccessToken()` trả chuỗi access token và cập nhật bộ nhớ trong cùng
  phiên, giữ cache. Nếu gọi trực tiếp `apiFetch('/auth/refresh', { method: 'POST' })`,
  client vẫn gộp refresh và trả `{ data: { accessToken } }`.
- Refresh bị từ chối với `401` xóa token; lỗi mạng/timeout giữ token hiện có và
  cho phép thử lại. Response của phiên cũ không được ghi đè phiên mới.
- Access token không lưu vào Web Storage. Guest token dùng khóa `cinema.guestToken`
  trong `sessionStorage`; nơi giữ ghế nhận token từ server và gọi `setGuestToken`.

Lớp API giữ nguyên envelope: lớp nghiệp vụ như `bookingApi` của mảng 3 bóc
`.data` (và giữ `.meta` khi cần phân trang), thay vì thêm tiền tố hoặc bóc thêm
lần nữa ở `apiFetch`. Response 204 trả `null`.

Guest token tồn tại trong phiên tab, độc lập access token: đăng nhập, đăng xuất
và refresh không tự xóa token khách, để giữ danh tính của các hold/đặt chỗ guest.
`clearGuestToken()` dành cho luồng chủ động kết thúc hoặc thay danh tính guest;
không gọi ngay sau khi tạo booking vì các thao tác guest tiếp theo vẫn cần token.
Hiện client có thể gửi cả `Authorization` và `X-Guest-Token`. Theo điểm phối hợp
với mảng 3, server ưu tiên actor user khi Bearer được xác thực; header guest không
chuyển quyền sở hữu booking guest sang user. Đây là yêu cầu tích hợp phía server,
không phải cơ chế phân quyền ở FE hay luồng tự chuyển booking khi đăng nhập.

Giữa các tab cùng origin, Web Locks tuần tự hóa refresh và các thao tác thay đổi
cookie; BroadcastChannel chia sẻ kết quả refresh. `localStorage` chỉ lưu hai UUID
`sessionId`, `refreshId` tại khóa `cinema.auth.sync`, không lưu token hay người dùng.
Đổi phiên ở tab khác xóa token/cache cũ trong tab hiện tại.

Đồng bộ nhiều tab cần HTTPS/localhost và trình duyệt hỗ trợ Web Locks,
BroadcastChannel, `crypto.randomUUID`. Khi thiếu tính năng, vẫn gộp request trong
cùng tab, nhưng không bảo đảm gộp giữa các tab. Khi storage bị chặn hoặc ghi thất
bại, trả lỗi tiếng Việt đã chuẩn hóa; không bỏ qua đồng bộ rồi tiếp tục dùng phiên
cũ một cách âm thầm. Không bật đồng thời nhiều tab đăng nhập trong chế độ fallback.

Các module đồng bộ chỉ mở channel khi cần; Vite HMR đóng runtime cũ. Test tự đóng
runtime để không giữ listener/channel sau khi kết thúc.

## Định dạng dùng chung

Import từ `@/lib/format.js`:

- `formatVnd(value)`: nhận số nguyên VND trong phạm vi số nguyên an toàn.
- `formatDate(value)`: ngày theo định dạng Việt Nam.
- `formatTime(value)`: giờ và phút theo hệ 24 giờ.
- `formatDateTime(value)`: kết hợp ngày và giờ.

Các hàm ngày giờ nhận chuỗi thời gian hoặc đối tượng Date.
Dữ liệu API phải dùng ISO 8601 có múi giờ, ưu tiên UTC.
Kết quả hiển thị theo `Asia/Ho_Chi_Minh`, không sửa Date đầu vào.
Đầu vào không hợp lệ trả về `—`.

## Kiểm tra

Chạy từ thư mục gốc repository:

```powershell
npm.cmd run lint
npm.cmd test --workspace=apps/web
npm.cmd run build --workspace=apps/web
npm.cmd run test:browser --workspace=apps/web
```

Test web kiểm tra định dạng, router, bootstrap, HTTP, refresh, hủy request,
timeout, cache, đồng bộ phiên và smoke test component từ PR #9. Setup chung import
`@testing-library/jest-dom/vitest` để dùng `toBeInTheDocument`, `toHaveTextContent`
và chạy `cleanup()` sau mỗi test.

Browser smoke test mở các tab Edge/Chromium thật bằng profile tạm, dựng Vite và
API giả riêng, rồi dọn chúng sau khi chạy. Script không thêm thư viện, không đọc
`.env`, không kết nối CSDL. Nếu không tìm được Edge/Chromium, đặt `CHROME_PATH`
tới executable của trình duyệt.

Môi trường test giữ AbortController/AbortSignal của Node để tương thích
với native Request khi dùng jsdom trên Node mới. Vitest 5 lấy môi trường có sẵn
qua `vitest/runtime`; storage trong test dùng cùng realm với lớp Storage của jsdom.
Cấu hình này chỉ áp dụng cho test.

CLI cục bộ chạy Node `v26.7.0`. Workflow CI dùng Node 22 qua `actions/setup-node`;
Node `v22.24.0` đã được xác nhận ở nền 5.1. Kết quả lint, test với Vitest 5.1.2,
build, browser smoke và CI theo từng commit của lớp API được ghi trong PR #13
và [checklist bàn giao](docs/task-5.2-checklist.md).

PR 5.1 (#12) đã merge. Nhánh 5.2 đã đồng bộ `main`, giữ cấu hình test có một
khối `test`, môi trường jsdom tùy chỉnh và matcher jest-dom. PR #13 dùng đích
`main` để CI kiểm tra toàn bộ workspace trước khi merge.

Browser smoke kiểm tra dark mode, font, logo và tràn ngang ở 360×800, 768×800,
1280×800 cho cả layout khách hàng và quản trị; ảnh chụp lưu tại `test-results/`
(đã gitignore). Người thực hiện tiếp tục kiểm tra giao diện và thao tác bàn phím.
Kiểm thử nghiệp vụ với backend và E2E trên Docker Compose sẽ thực hiện khi tích hợp
task 1.3/1.4. Browser smoke dùng API giả chỉ xác minh hành vi FE và API trình duyệt,
không chứng minh backend đã xoay vòng hoặc phát hiện dùng lại refresh token.

Xem [checklist bàn giao 5.2](docs/task-5.2-checklist.md) để kiểm tra cuối trước commit.

Tham khảo API trình duyệt: [Web Locks](https://developer.mozilla.org/en-US/docs/Web/API/Web_Locks_API),
[BroadcastChannel](https://developer.mozilla.org/en-US/docs/Web/API/BroadcastChannel),
[storage event](https://developer.mozilla.org/en-US/docs/Web/API/Window/storage_event).

## Bảng dữ liệu dùng chung (`DataTable`)

Import `DataTable` và `useDataTable` từ `@/components/data-table`.

- `useDataTable({ sortKeys, filterKeys, defaultSort, filters })`: đồng bộ `page`,
  `pageSize`, `sort` và các bộ lọc được phép lên URL, giữ nguyên tham số URL không
  liên quan và `#hash` qua mọi thao tác, tự đặt lại về trang 1 khi đổi lọc, sắp xếp
  hoặc số dòng mỗi trang, và giữ tham chiếu `query` ổn định với cấu hình inline.
  - `filterKeys`: danh sách khóa lọc tự do (ví dụ `q` cho tìm kiếm).
  - `filters`: dùng chung cấu trúc `[{ key, label, options: [{ value, label }] }]`
    với `DataTable`; các khóa trong `filters` được tự động gộp vào danh sách lọc và
    chỉ chấp nhận các `value` không rỗng đã khai báo (chuẩn hóa sang chuỗi), bỏ qua
    giá trị lạ từ URL hoặc `setFilter` trước khi gửi API.
  - Trả về `{ query, setPage, setPageSize, setSort, setFilter, reset }`; `setPage`
    hỗ trợ tùy chọn `{ replace: true }` để thay thế mục lịch sử hiện tại.
- `DataTable`: hiển thị bảng dữ liệu, thanh tìm kiếm/lọc, phân trang và các trạng
  thái đang tải, rỗng, lỗi (kèm `onRetry`). Ô mặc định hiển thị `—` cho giá trị
  rỗng và `Có`/`Không` cho giá trị `boolean` (cột có `render` tùy biến giữ nguyên).
  Khi `loading` hoặc `error`, ẩn phạm vi kết quả và vô hiệu hóa điều khiển phân
  trang (gồm chọn số dòng mỗi trang); ở trạng thái rỗng vẫn hiển thị nút trang
  trước/sau bị vô hiệu hóa. Khi dữ liệu tải thành công và `meta` mới khớp trang hiện
  tại nhưng vượt quá `meta.totalPages` (`totalPages === 0` quy về trang 1), tự động
  chuyển về trang hợp lệ cuối bằng điều hướng `replace`.

```jsx
import { useQuery } from '@tanstack/react-query';
import { DataTable, useDataTable } from '@/components/data-table';
import { apiFetch } from '@/lib/api';

const COLUMNS = [
  { key: 'title', label: 'Tên phim', sortable: true },
  { key: 'status', label: 'Trạng thái' },
  {
    key: 'durationMinutes',
    label: 'Thời lượng',
    render: (row) => `${row.durationMinutes} phút`,
  },
];

const FILTERS = [
  {
    key: 'status',
    label: 'Trạng thái',
    options: [
      { value: 'now_showing', label: 'Đang chiếu' },
      { value: 'coming_soon', label: 'Sắp chiếu' },
      { value: 'ended', label: 'Đã kết thúc' },
    ],
  },
];

export function MoviesTable() {
  const table = useDataTable({
    sortKeys: ['title'],
    filterKeys: ['q'],
    filters: FILTERS,
    defaultSort: 'title:asc',
  });

  const { data, isPending, error, refetch } = useQuery({
    queryKey: ['admin-movies', table.query],
    queryFn: ({ signal }) => {
      const params = new URLSearchParams(
        Object.entries(table.query).map(([key, value]) => [key, String(value)]),
      );
      return apiFetch(`/movies?${params}`, { signal });
    },
  });

  return (
    <DataTable
      title="Danh sách phim"
      columns={COLUMNS}
      data={data?.data ?? []}
      meta={data?.meta}
      table={table}
      searchKey="q"
      searchPlaceholder="Tìm theo tên phim…"
      filters={FILTERS}
      loading={isPending}
      error={error}
      onRetry={refetch}
    />
  );
}
```
