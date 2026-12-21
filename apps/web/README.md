# Lumia Web

Khung ứng dụng front-end của task 5.1, thuộc mảng 1.

## Công nghệ

- React 19, Vite, React Router 8.
- Tailwind CSS 4, shadcn/ui: Radix Nova, dark mode mặc định.
- Exo 2 Bold/ExtraBold cho tiêu đề; Inter Regular/Medium/SemiBold cho nội dung.
  Font WOFF2 cục bộ hỗ trợ tiếng Việt, kèm giấy phép tại `src/assets/fonts/`.
- Vitest, React Testing Library, jsdom.
- Mã dùng chung lấy từ `@cinema/shared`.

## Chạy ứng dụng

Chạy các lệnh từ thư mục gốc repository:

```powershell
npm.cmd ci
npm.cmd run dev:web
```

Mở địa chỉ `Local` mà Vite in ra, mặc định là http://localhost:5173.

## Cấu trúc chính

| Đường dẫn trong `apps/web` | Vai trò |
| --- | --- |
| `src/main.jsx` | Khởi tạo browser router và render ứng dụng |
| `src/app/App.jsx` | Nhận router và render RouterProvider |
| `src/app/router.jsx` | Khai báo route object và tải trang bằng lazy |
| `src/app/layouts/` | Layout khách hàng và quản trị |
| `src/app/pages/` | Trang tạm, trang 404 và trang lỗi |
| `src/components/ui/` | Component shadcn/ui |
| `src/components/brand-logo.jsx` | Logo Lumia dẫn về trang chủ ở cả hai layout |
| `src/lib/format.js` | Định dạng tiền, ngày và giờ |
| `src/styles.css` | Tailwind, font và biến giao diện |

Alias `@/` trỏ tới `src/`.

Giao diện dùng chữ chính `#E5E7EB`, thông tin phụ `#9CA3AF` trên nền tối.
Heading kế thừa Exo 2 đậm; tên phim có thể dùng `font-heading font-bold` hoặc
`font-heading font-extrabold`. Menu/nội dung dùng Inter. Chữ số kế thừa
`font-variant-numeric: tabular-nums` để căn đều giờ chiếu, giá vé và số ghế.

## Token màu dùng chung

Thanh đầu trang khách hàng và quản trị có nút chuyển giao diện sáng/tối tạm thời.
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

Các đường dẫn trong đặc tả đã được đăng ký và hiện hiển thị trang tạm.

Khi triển khai trang thật, thay `lazy` của route tương ứng bằng module
trang nghiệp vụ. Module được tải bằng `lazy` xuất component như sau:

```jsx
export function Component() {
  return <h1>Nội dung trang</h1>;
}
```

Giữ đường dẫn theo `docs/spec/01-conventions.md` và sử dụng layout sẵn có.

Khung hiện tại chưa có route guard, kiểm tra đăng nhập, vai trò,
quyền sở hữu đặt chỗ hoặc trạng thái giữ ghế. Các kiểm tra này cần
được bổ sung khi tích hợp tính năng tương ứng; phân quyền ở server
vẫn là bắt buộc.

Lớp gọi API, TanStack Query và quản lý token thuộc task 5.2.
Khi tích hợp API, sử dụng đường dẫn tương đối `/api/v1/...` qua
proxy cùng origin.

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
```

Test web kiểm tra định dạng, khởi động ứng dụng, điều hướng, logo về trang chủ,
layout, trang 404, xử lý lỗi và smoke test component từ PR #9. Setup chung import
`@testing-library/jest-dom/vitest` để dùng `toBeInTheDocument`, `toHaveTextContent`
và chạy `cleanup()` sau mỗi test.

Môi trường test giữ AbortController/AbortSignal của Node để tương thích
với native Request khi dùng jsdom trên Node mới. Vitest 5 lấy môi trường có sẵn
qua `vitest/runtime`; cấu hình này chỉ áp dụng cho test.

CLI cục bộ chạy Node `v26.7.0`. Workflow CI dùng Node 22 qua `actions/setup-node`;
log CI của PR #12 đã xác nhận Node `v22.24.0`. Kết quả lint, test với Vitest 5.1.2
và build theo từng commit được ghi trong mô tả PR #12.

Người thực hiện đã kiểm tra thủ công layout ở kích thước
360×800, 768×1024, 1280×800 và thao tác bàn phím.
Kiểm thử nghiệp vụ với backend và E2E sẽ thực hiện khi tích hợp.
