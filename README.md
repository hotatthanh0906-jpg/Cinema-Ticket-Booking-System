# Cinema Ticket Booking System

Nền tảng đặt vé xem phim trực tuyến cho chuỗi rạp chiếu phim tại Việt Nam.

## Cấu trúc monorepo

- `apps/web`: Front-end SPA (React 19, Vite, Tailwind CSS 4, shadcn/ui, React Router 8, TanStack Query 5, react-hook-form, zod 4)
- `services/api`: Core API (Node.js 22, Express 5, PostgreSQL 17, Knex 3, OpenAPI 3.1)
- `services/payment`: Dịch vụ thanh toán giả lập & HMAC webhook (CSDL riêng)
- `services/notification`: Dịch vụ gửi email xác thực & vé điện tử QR (Nodemailer, qrcode, Mailpit)
- `packages/contracts`: Schema zod 4 dùng chung FE/BE

## Quy ước Git & PR

- Nhánh: `feature/<mã-task>-<mô-tả>` hoặc `chore/<mã-task>-<mô-tả>`
- Commit: `<type>(<mã-task>): <mô tả ngắn>`
- Pull Request: Không đẩy trực tiếp vào `main`; cần ít nhất 1 người review và CI xanh trước khi merge.
