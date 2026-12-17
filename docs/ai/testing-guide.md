# Hướng dẫn kiểm thử

CI chạy toàn bộ test trên mỗi Pull Request. Mỗi người viết test cho code của chính mình; các task 7.x trong `task-board.md` là phần rà soát chung.

## 1. Yêu cầu tối thiểu

| Loại | Công cụ | Yêu cầu |
| --- | --- | --- |
| Unit | Vitest | Hàm thuần khiết (reducer, quy tắc ghế lẻ, tính giá, xác minh chữ ký, schema zod); mỗi module ≥ 8 trường hợp |
| Tích hợp API | Vitest + Supertest, CSDL test riêng | Mỗi endpoint chính có ít nhất 1 case thành công và 1 case lỗi (400, 401, 403, 404, 409 hoặc 422) |
| Component | React Testing Library | Tối thiểu 2 trong: biểu mẫu (kiểm chứng, hiển thị lỗi từ server), SeatMap, DataTable |
| End-to-end | Playwright | 5 luồng nghiệp vụ chính, chạy trên bản `docker compose up` |
| Bảo mật | Danh sách trong `security-checklist.md` và `npm audit` | Ghi kết quả từng mục vào báo cáo |

Coverage của `services/api` tối thiểu 60%, đính kèm báo cáo coverage trong báo cáo cuối.

## 2. Test tích hợp API

- `app.js` export Express app (không `listen`) để Supertest dùng.
- Dùng CSDL riêng cho test (ví dụ `cinema_core_test`), migrate trước khi chạy, và mỗi file test tự dọn hoặc dùng transaction rollback. Không bao giờ chạy test trên CSDL dev hoặc cloud.
- Dùng factory nhỏ để tạo người dùng theo vai trò, rạp, phòng, suất chiếu thay vì dựa vào seed đầy đủ.
- Test cả phân quyền: mỗi endpoint bảo vệ có ít nhất một case sai vai trò (403) hoặc sai phạm vi rạp (404).
- Kiểm tra định dạng lỗi chuẩn: `error.code`, `error.message`, `requestId`.

Mẫu test xung đột giữ ghế (bắt buộc có):

```js
it('chỉ một trong hai request giữ cùng ghế thành công', async () => {
  const [a, b] = await Promise.all([
    request(app).post(`/api/v1/showtimes/${showtime.id}/holds`).send({ seatIds: [seat.id] }),
    request(app).post(`/api/v1/showtimes/${showtime.id}/holds`).send({ seatIds: [seat.id] }),
  ]);
  const statuses = [a.status, b.status].sort();
  expect(statuses).toEqual([201, 409]);
});
```

Các test nghiệp vụ nên có: ghế lẻ bị từ chối; giữ ghế hết hạn thì ghế trống lại; webhook trùng `event_id` không tạo thêm vé; hủy sát giờ trả 409; soát vé lần hai trả 409; staff rạp A không soát được vé rạp B.

## 3. Test component

- Render component bằng dữ liệu giả, thao tác như người dùng (`userEvent`), kiểm tra theo vai trò và nhãn (`getByRole`, `getByLabelText`), không kiểm tra chi tiết cài đặt.
- Biểu mẫu: lỗi hiển thị cạnh đúng trường; lỗi 422 từ server được gán vào đúng trường theo `details[].field`.
- SeatMap: ghế `sold` và `held` không chọn được; chọn quá 8 ghế bị chặn; cảnh báo khi tạo ghế lẻ.
- DataTable: đổi trang, sắp xếp, lọc cập nhật đúng.

## 4. End-to-end (Playwright)

Năm luồng, tương ứng 5 luồng demo của đề (mục 2.2):

1. Thiết lập hệ thống: admin đăng nhập, tạo cụm rạp, phòng và sơ đồ ghế, phim, bảng giá, suất chiếu.
2. Đăng ký tài khoản: đăng ký, xác thực email (đọc email từ Mailpit qua API `http://localhost:8025/api/v1/messages`), đăng nhập, xem lịch sử đặt vé.
3. Đặt vé (customer): tìm phim, chọn suất, chọn ghế, chọn bắp nước, thanh toán giả lập, nhận vé QR.
4. Đặt vé (guest): như trên không cần tài khoản, rồi tra cứu bằng mã đặt chỗ.
5. Vận hành suất chiếu: manager tạo suất, mở bán, khách đặt vé, staff soát vé, suất chuyển `started` rồi `completed`.

Dùng tài khoản và dữ liệu seed trong `docs/spec/05-env-and-seed.md`. Chạy trên bản Docker Compose để giống môi trường thật.

## 5. Hiệu năng (đạt được thì ghi vào báo cáo)

- API danh sách dưới 200 ms, API trạng thái ghế dưới 100 ms với dữ liệu seed. Dùng `EXPLAIN ANALYZE` để chứng minh các truy vấn chính dùng chỉ mục.
- Bundle tải ban đầu ≤ 250 KB (gzip); tách bundle theo route bằng `lazy`; ảnh poster có `loading="lazy"` và kích thước cố định.
- Lighthouse Performance của trang chủ trên desktop từ 80 điểm trở lên.
- Tùy chọn (+điểm mở rộng): đo tải bằng autocannon cho API lịch chiếu và trạng thái ghế.

## 6. Giao diện và khả năng sử dụng

- Responsive ở 360, 768, 1280 px, thiết kế mobile-first; trang quản trị dùng tốt từ máy tính bảng trở lên.
- Biểu mẫu có `label`, lỗi cạnh ô nhập; độ tương phản đạt WCAG AA; chức năng chính thao tác được bằng bàn phím; ảnh có `alt`.
- Định dạng thống nhất bằng `Intl`: `95.000 ₫`, `20/12/2026`, `19:30` theo `Asia/Ho_Chi_Minh`.
- Mọi thao tác có phản hồi tức thì (đang tải, thành công, lỗi) và xác nhận trước thao tác không hoàn tác được.
