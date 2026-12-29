# Cinema Ticket Booking System

Nền tảng đặt vé xem phim trực tuyến cho chuỗi rạp chiếu phim tại Việt Nam.

## Cấu trúc monorepo

- `apps/web`: Front-end SPA (React 19, Vite, Tailwind CSS 4, shadcn/ui, React Router 8, TanStack Query 5, react-hook-form, zod 4)
- `services/api`: Core API (Node.js 22, Express 5, PostgreSQL 17, Knex 3, OpenAPI 3.1)
- `services/payment`: Dịch vụ thanh toán giả lập & HMAC webhook (CSDL riêng `cinema_payment`)
- `services/notification`: Dịch vụ gửi email xác thực & vé điện tử QR (Nodemailer, qrcode, Mailpit)
- `packages/shared`: Schema zod 4, hằng số, hàm thuần khiết dùng chung FE/BE
- [Auth — task 1.2: API, phụ thuộc và trạng thái tích hợp](services/api/src/modules/auth/README.md)

## Cài đặt và chạy cục bộ

1. Sao chép biến môi trường mẫu:
   ```bash
   cp .env.example .env
   ```
   (Điền các khóa bí mật giả dùng cho cục bộ trong `.env`; không commit `.env`.)

2. Dựng toàn bộ hệ thống bằng Docker Compose:
   ```bash
   docker compose up --build -d
   ```
   - SPA: `http://localhost:8080`
   - Core API health: `http://localhost:3001/health`
   - Payment health: `http://localhost:3002/health`
   - Notification health: `http://localhost:3003/health`
   - Mailpit UI: `http://localhost:8025`

3. Hoặc chỉ bật hạ tầng (`postgres`, `mailpit`) để chạy từng service bằng `npm run dev:*`:
   ```bash
   docker compose up -d postgres mailpit
   npm install
   npm run migrate
   npm run seed
   npm run dev:api
   npm run dev:payment
   npm run dev:notification
   npm run dev:web
   ```

4. Kiểm tra mã nguồn & test:
   ```bash
   npm run lint
   npm test
   npm run db:test:reset
   ```

## Quy ước Git & PR

- Nhánh: `feature/<mã-task>-<mô tả>` hoặc `chore/<mã-task>-<mô tả>`
- Commit: `<type>(<mã-task>): <mô tả ngắn>`
- Pull Request: Không đẩy trực tiếp vào `main`; cần ít nhất 1 người review và CI xanh trước khi merge.

## Triển khai Cloud (Vercel + Render gói Free)

- **SPA (Vercel):** `apps/web/vercel.json` chuyển tiếp `/api/*` và `/share/*` sang Core API trên Render để cookie refresh token `SameSite=Strict` hoạt động cùng origin (`VITE_API_BASE_URL=/api/v1`).
- **PostgreSQL (Render Free):** 1 database dùng chung với 2 schema `core` và `payment`, khởi tạo 1 lần bằng [infra/postgres/render-init.sql](infra/postgres/render-init.sql).
  - Ngày hết hạn Render Postgres (30 ngày): 20/1/2027.
- **3 Web Service Docker (Render):** `api`, `payment`, `notification` (đọc `PORT` do Render cấp, health check `/health`, tự chạy `migrate` khi khởi động).
- **URL bản triển khai:**
  - SPA (Vercel): `https://cinema-ticket-booking-system-five.vercel.app`
  - Core API Swagger UI: `https://cinema-api-8hz9.onrender.com/docs`
  - Health checks:
    - Core API: `https://cinema-api-8hz9.onrender.com/health`
    - Payment service: `https://cinema-payment-n4ww.onrender.com/health`
    - Notification service: `https://cinema-notification-lp2k.onrender.com/health`
- **Làm nóng trước khi demo:** Service gói Free tự ngủ sau 15 phút không có request; mở 3 URL `/health` trên trước khi demo khoảng 1 phút để cả 3 service thức dậy. Không dùng cron ping giữ thức định kỳ để tránh hết hạn mức 750 giờ/tháng.

## Tài liệu module

- [Khung ứng dụng web: chạy, cấu trúc, tích hợp trang và kiểm thử](apps/web/README.md)
- [Trạng thái dự án, các PR đang chờ và bằng chứng bàn giao](docs/ai/project-status.md)
- [Phân công và bảng task](docs/ai/task-board.md)
- [Khung báo cáo, user story và use case](docs/report/README.md)
