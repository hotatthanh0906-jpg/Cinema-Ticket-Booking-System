# Làm việc với AI trong nhóm

Cả nhóm dùng AI để code. Điều đó không đổi trách nhiệm của mỗi người: điểm cá nhân tính theo lịch sử commit, Pull Request và phần trả lời khi vấn đáp. Giảng viên có thể hỏi bất kỳ ai về bất kỳ dòng code nào trong phần của họ, nên bạn phải hiểu những gì AI viết.

## 1. Chuẩn bị trước mỗi buổi code

1. `git pull` nhánh `main`, tạo nhánh mới theo task: `feature/<mã task>-<mô tả>`.
2. Mở `docs/ai/task-board.md`, chọn task, đổi trạng thái thành "đang làm".
3. Mở phiên AI **mới cho mỗi task** (phiên quá dài làm AI quên quy ước). Dùng prompt mở đầu ở mục 2.
4. Với công cụ không tự đọc `AGENTS.md` (ChatGPT web, Gemini...), tự đính kèm: `AGENTS.md`, brief mảng của bạn, `docs/ai/interfaces.md` và đúng phần spec cần dùng (ví dụ chỉ mục 4 của `03-api-contract.md` khi làm đặt vé).
5. Không dán `.env`, khóa, mật khẩu thật vào bất kỳ cuộc trò chuyện AI nào. Dùng giá trị giả.

## 2. Prompt mẫu

Thay phần trong `< >` bằng nội dung của bạn.

**Mở đầu phiên (luôn làm trước khi code):**

```text
Đọc AGENTS.md, docs/ai/slices/slice-<N>-<tên>.md và docs/ai/interfaces.md.
Tôi làm mảng <N>, task <mã>: <tên task>.
Hãy tóm tắt bằng lời của bạn: phạm vi task, endpoint và bảng liên quan, phụ thuộc vào mảng khác, và điều bạn chưa chắc. Chưa viết code.
```

**Lập kế hoạch rồi code một task backend:**

```text
Dựa trên tài liệu đã đọc, nêu kế hoạch cho task <mã>: danh sách file sẽ tạo hoặc sửa, schema zod, các trường hợp lỗi, test sẽ viết.
Đợi tôi đồng ý rồi mới code. Khi code, theo đúng cấu trúc routes -> controller -> service -> repository và định dạng response/lỗi trong docs/spec/01-conventions.md.
```

**Task front-end:**

```text
Làm task <mã> ở apps/web. Dùng shadcn/ui và Tailwind, mobile-first (kiểm tra 360, 768, 1280 px), có trạng thái đang tải, rỗng và lỗi, label cho ô nhập, alt cho ảnh.
Dữ liệu server qua TanStack Query, bộ lọc nằm trên URL, tiền và ngày đi qua lib/format.js. Nếu API chưa có, dùng dữ liệu giả trong src/mocks đúng theo docs/spec/03-api-contract.md.
```

**Viết test:**

```text
Viết test cho task <mã> theo docs/ai/testing-guide.md: unit cho hàm thuần khiết (>= 8 trường hợp), tích hợp cho từng endpoint (một thành công, một lỗi), và các trường hợp biên của quy tắc nghiệp vụ liên quan. Chạy test và báo kết quả thật.
```

**Rà soát trước khi mở PR:**

```text
Đọc git diff của nhánh này. Đối chiếu với docs/spec/ và docs/ai/security-checklist.md. Liệt kê: chỗ lệch hợp đồng API, thiếu kiểm tra phân quyền hoặc IDOR, thiếu validate, rò rỉ dữ liệu, thiếu test, và thứ gì không nằm trong phạm vi task. Không sửa, chỉ liệt kê.
```

**Gỡ lỗi:**

```text
Lỗi: <dán thông báo lỗi, đã xóa bí mật>. Các bước tái hiện: <...>. Đoán nguyên nhân gốc, nêu cách kiểm chứng giả thuyết trước khi sửa. Chỉ sửa phần cần thiết.
```

**Khi nghĩ rằng hợp đồng thiếu hoặc sai:**

```text
Tôi nghĩ <endpoint/bảng/quy tắc> trong docs/spec chưa đủ cho task <mã> vì <lý do>. Đừng tự đổi. Hãy soạn đề xuất sửa tài liệu (đoạn cũ, đoạn mới, mảng nào bị ảnh hưởng) để tôi đưa lên nhóm.
```

## 3. Quy trình mỗi task

1. Kế hoạch: AI nêu kế hoạch, bạn đọc và chỉnh trước khi code.
2. Code nhỏ từng bước, chạy `npm run lint` và `npm test` sau mỗi bước.
3. Tự đọc diff, hỏi AI về mọi đoạn bạn chưa hiểu.
4. Thử bằng tay: Swagger UI hoặc `curl` cho API, trình duyệt cho giao diện.
5. Commit nhỏ, đúng định dạng `feat(<mã>): mô tả`, mở PR theo mẫu, nhờ người khác review.
6. Cập nhật trạng thái trong `docs/ai/task-board.md`.

## 4. Những lỗi AI hay mắc ở dự án này

Kiểm tra kỹ các điểm sau khi đọc code AI viết:

- Quên `authorize` hoặc `scopeToCinema`, hoặc không kiểm tra quyền sở hữu đặt chỗ (IDOR). Với tài nguyên của người khác phải trả 404.
- Tính giá hoặc tổng tiền ở front-end. Giá chỉ server tính.
- Lưu access token vào `localStorage`. Token chỉ giữ trong bộ nhớ.
- `SELECT *` rồi trả thẳng ra API, làm lộ `password_hash`, `token_hash`.
- Nối chuỗi vào SQL, hoặc `ORDER BY` lấy thẳng từ query string.
- Dùng giờ máy cục bộ thay vì UTC trong API và `Asia/Ho_Chi_Minh` khi hiển thị.
- Giữ ghế không dùng transaction và ràng buộc `UNIQUE`, dẫn tới đặt trùng khi hai request đồng thời.
- Thêm thư viện ngoài danh sách, hoặc tự đổi tên trường, mã lỗi, cấu trúc response so với tài liệu.
- Viết test chỉ cho đường thành công, hoặc test gọi lại đúng logic đang test (vô nghĩa).
- `cors({ origin: '*' })` khi bật credentials; webhook không kiểm tra timestamp và event id.
- Để `console.log` in token, mật khẩu, body thanh toán.
- Sinh OpenAPI lệch với code vì không cập nhật schema zod.
- Dùng `dangerouslySetInnerHTML` hoặc không escape dữ liệu người dùng trong trang SSR và email.
- Sửa nhiều thứ ngoài phạm vi task cho "tiện", gây xung đột với người khác.

## 5. Khi AI và tài liệu mâu thuẫn

Tài liệu trong `docs/spec/` thắng. Nếu bạn cho rằng tài liệu sai, đừng để AI tự sửa code theo hướng khác. Báo nhóm, sửa tài liệu bằng PR, rồi mới sửa code.

## 6. Dùng AI để học, không chỉ để sinh code

Trước buổi vấn đáp, nhờ AI đặt câu hỏi cho bạn về phần của bạn (vì sao dùng transaction ở bước giữ ghế, refresh token xoay vòng hoạt động thế nào, vì sao HMAC có timestamp) và tự trả lời không nhìn code.
