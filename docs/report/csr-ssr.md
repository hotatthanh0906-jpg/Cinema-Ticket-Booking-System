# So sánh CSR và SSR trên dự án (Bước 77)

- **Ngày đo:** `2026-12-29`
- **Commit:** `1748571` (`origin/main` — nhánh `docs/report-assets`)
- **Môi trường:**
  - Hệ điều hành: Windows (PowerShell 5.1)
  - Node.js `v25.8.1`, Playwright Chromium (headless, viewport `1280×800`)
  - Stack: Docker Compose local (`http://localhost:8080`, Nginx reverse proxy → `cinema_api` `:3001` → `cinema_postgres` `:5433`)
  - Phim đo: `0d08b559-881d-4e5b-b316-7bf14dc9df4f` (`Phim E2E 1798516701112-1709`, bản ghi phim không có `posterUrl` nên `og:image` chưa xuất hiện trong HTML).
- **Trang so sánh:**
  - **CSR:** `http://localhost:8080/movies/0d08b559-881d-4e5b-b316-7bf14dc9df4f`
  - **SSR:** `http://localhost:8080/share/movies/0d08b559-881d-4e5b-b316-7bf14dc9df4f`

---

## 1. Nội dung trong HTML phản hồi đầu tiên

| Tiêu chí | CSR (`/movies/:id`) | SSR (`/share/movies/:id`) |
| --- | --- | --- |
| HTTP status | `200` | `200` |
| Kích thước HTML gốc | `539 B` | `5,396 B` |
| Có tên phim trong HTML đầu tiên | Không (`false`) | Có (`true`) |
| Có thẻ `og:title` | Không (`false`) | Có (`true`) |
| Có thẻ `og:description` | Không (`false`) | Có (`true`) |
| Có thẻ `og:image` | Không (`false`) | Không (`false` — phim mẫu chưa có `posterUrl`) |
| `<title>` sau khi tải | `Lumia — Đặt vé xem phim` | `Phim E2E 1798516701112-1709 \| Chương trình phim` |

---

## 2. Kết quả đo `TTFB`, `FCP`, `LCP` (3 lần mỗi loại)

Đo bằng Playwright `PerformanceObserver` (`paint`, `largest-contentful-paint`) và Navigation Timing API (`responseStart - requestStart`). Đơn vị: `ms`.

### CSR (`/movies/:id`)

| Lần đo | TTFB (ms) | FCP (ms) | LCP (ms) |
| --- | ---: | ---: | ---: |
| Lần 1 (cold) | `3.30` | `1,112.00` | `1,112.00` |
| Lần 2 | `2.20` | `64.00` | `132.00` |
| Lần 3 | `3.60` | `60.00` | `132.00` |
| **Trung vị (median)** | **`3.30`** | **`64.00`** | **`132.00`** |

### SSR (`/share/movies/:id`)

| Lần đo | TTFB (ms) | FCP (ms) | LCP (ms) |
| --- | ---: | ---: | ---: |
| Lần 1 (cold) | `8.90` | `80.00` | `80.00` |
| Lần 2 | `4.70` | `60.00` | `60.00` |
| Lần 3 | `6.00` | `64.00` | `64.00` |
| **Trung vị (median)** | **`6.00`** | **`64.00`** | **`64.00`** |

---

## 3. Nhận xét

- **TTFB:** CSR thấp hơn (`3.30 ms` so với `6.00 ms`) vì Nginx trả ngay file `index.html` tĩnh (`539 B`) không cần truy vấn DB; SSR phải qua Node/Express và PostgreSQL để dựng HTML (`5,396 B`).
- **FCP / LCP:** sau lần đầu, CSR vẫn cần tải và chạy bundle JS rồi gọi API mới vẽ được nội dung chính (`LCP` trung vị `132.00 ms`; lần đầu cold `1,112.00 ms`), trong khi SSR hiển thị nội dung chính ngay khi nhận HTML (`LCP` trung vị `64.00 ms`, ổn định ngay cả ở lần đầu `80.00 ms`).
- **SEO & chia sẻ mạng xã hội:** chỉ SSR có sẵn tên phim, `og:title`, `og:description` trong HTML đầu tiên, phù hợp cho trang `/share/movies/:id`. Các trang tương tác đặt vé giữ CSR để tận dụng cache TanStack Query và tách biệt với API.
