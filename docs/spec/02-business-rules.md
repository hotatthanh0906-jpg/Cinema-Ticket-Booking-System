# Quy tắc nghiệp vụ

Đây là các quy tắc mà code backend và giao diện phải cùng tuân theo. Con số nào cần chỉnh thì đổi một chỗ trong `packages/shared` (hằng số) để FE và BE luôn khớp.

## 1. Vai trò và phạm vi quyền

`cinemaId` của staff và manager nằm trong access token. Middleware `scopeToCinema` ép mọi truy vấn của hai vai trò này về đúng cụm rạp của họ; truy cập ngoài phạm vi trả 404.

| Chức năng | Khách (guest) | Customer | Staff | Manager | Admin |
| :-- | :-- | :-- | :-- | :-- | :-- |
| Xem phim, lịch chiếu, sơ đồ ghế | Có | Có | Có | Có | Có |
| Giữ ghế, đặt vé, thanh toán | Có | Có | Không | Không | Không |
| Tra cứu và hủy vé bằng mã | Có | Có | Không | Không | Không |
| Hồ sơ, lịch sử đặt vé của mình | Không | Có | Không | Không | Không |
| Soát vé, danh sách khán giả | Không | Không | Rạp mình | Rạp mình | Có |
| Tạo, sửa suất chiếu, mở bán | Không | Không | Không | Rạp mình | Có |
| Xem đặt chỗ, hủy hộ khách | Không | Không | Không | Rạp mình | Có |
| Báo cáo thống kê | Không | Không | Không | Rạp mình | Có |
| CRUD cụm rạp, phòng, phim, thể loại, giá, combo | Không | Không | Không | Không | Có |
| Quản lý người dùng | Không | Không | Không | Không | Có |

## 2. Tài khoản và phiên đăng nhập

- Email không phân biệt hoa thường và là duy nhất. Mật khẩu khi tạo mới từ 8 ký tự trở lên, có cả chữ và số, tối đa 72 byte UTF-8, băm bằng bcrypt (cost 12).
- Khi đăng nhập, mật khẩu phải là chuỗi không rỗng và tối đa 72 byte UTF-8. Mật khẩu được giữ nguyên nội dung; không cắt ngắn, trim hoặc đổi hoa/thường.
- Số điện thoại khi đăng ký là tùy chọn; nếu cung cấp thì nhận dạng `0…` hoặc `+84…` và chuẩn hóa sang `+84…`. Quy tắc chi tiết và xử lý giá trị trống xem `03-api-contract.md`, mục 2.
- Đăng ký xong tài khoản ở trạng thái `pending_verification`; chỉ đăng nhập được sau khi xác thực email. Token xác thực email có hạn 24 giờ, token đặt lại mật khẩu có hạn 1 giờ, dùng một lần, lưu dạng băm.
- Xác thực email thành công cập nhật thời điểm dùng token và thời điểm xác thực email trong cùng transaction, chỉ chuyển `pending_verification` sang `active`; không mở khóa tài khoản đang `locked`. Quy tắc lỗi và xử lý token hết hạn, đã dùng xem `03-api-contract.md`, mục 2, phần Xác thực email.
- Gửi lại email xác thực chỉ dành cho tài khoản `pending_verification` chưa xác thực; mỗi lần tạo token mới hạn 24 giờ và giữ nguyên hiệu lực token cũ còn hạn, chưa dùng. Các nhánh nghiệp vụ với email hợp lệ đều trả 204, không tiết lộ tài khoản có tồn tại hay không; lỗi gửi email không làm hỏng giao dịch lưu token. Chi tiết xem `03-api-contract.md`, mục 2, phần Gửi lại email xác thực.
- Sai mật khẩu 5 lần liên tiếp thì khóa 15 phút (`ACCOUNT_LOCKED`). Phản hồi khi sai email hay sai mật khẩu giống hệt nhau (`INVALID_CREDENTIALS`).
- Access token sống 15 phút. Refresh token sống 7 ngày, xoay vòng mỗi lần dùng; đổi mật khẩu, đặt lại mật khẩu, đăng xuất và khóa tài khoản đều thu hồi refresh token.
- Staff và manager do admin tạo, gắn với một cụm rạp.
- Quản trị tài khoản: user chưa xác thực có thể chuyển giữa
  `pending_verification` và `locked`; user đã xác thực chuyển giữa `active` và
  `locked`. Admin không được kích hoạt user chưa xác thực hoặc đưa user đã xác
  thực về pending. Xác thực email khi đang locked không tự mở khóa tài khoản.
- Admin được xóa user chưa có dữ liệu nghiệp vụ tham chiếu; không tự xóa hoặc
  làm mất admin active cuối cùng. User có booking/hold/suất đã tạo/vé đã soát
  được giữ lại và dùng thao tác khóa. Chi tiết DELETE/DTO ở 03-api-contract.md.

## 3. Suất chiếu

- Vòng đời: `draft` → `on_sale` → `started` → `completed`. Ngoài ra `draft` hoặc `on_sale` có thể chuyển sang `cancelled`. Không có đường quay lại.
- `endsAt` = `startsAt` + thời lượng phim. Hai suất cùng phòng không được chồng giờ, tính cả 15 phút dọn phòng sau mỗi suất (lỗi `SHOWTIME_OVERLAP`). CSDL có ràng buộc `EXCLUDE` làm chốt chặn cuối.
- Chỉ mở bán (`on_sale`) khi phòng chiếu đang hoạt động (`active`), đã có đủ quy tắc giá cho định dạng của suất đó, và `startsAt` còn ở tương lai.
- `started` và `completed` do hệ thống chuyển theo thời gian: một job chạy mỗi phút, và trạng thái hiệu lực còn được tính lại khi đọc để không phụ thuộc job.
- Chỉ sửa được suất chiếu khi còn `draft`. Tạo suất mới, sửa suất `draft` (kể cả giữ nguyên phòng hiện tại) và mở bán suất `draft` đều yêu cầu phòng chiếu đích ở trạng thái `active`; nếu phòng đích `inactive` thì từ chối với 409 `INVALID_STATE` (sau khi kiểm tra tồn tại và phạm vi rạp trả 404 `NOT_FOUND`). Vẫn cho phép chuyển suất `draft` từ phòng `inactive` sang phòng `active`, hủy (`cancelled`) hoặc xóa suất `draft` khi phòng `inactive`; phòng chuyển `inactive` không ảnh hưởng các suất đã `on_sale` hay luồng đặt vé hiện có. Hủy suất đã có vé thì hủy toàn bộ vé và hoàn tiền (làm ở mức cơ bản, không bắt buộc).
- Ngừng bán khi suất bắt đầu (`startsAt`).

## 4. Sơ đồ ghế và quy tắc chọn ghế

- Ghế có loại `standard`, `vip`, `couple`. Ghế đôi là một ghế duy nhất rộng 2 ô (`colSpan = 2`), có giá riêng và được tính là 1 ghế khi đếm giới hạn.
- Mỗi lần giữ tối đa **8 ghế** và tối thiểu 1 ghế.
- **Quy tắc ghế lẻ:** sau khi áp dụng lựa chọn mới, trong cùng một hàng không được xuất hiện khoảng trống đúng 1 ghế trống nằm giữa hai ghế không trống, hoặc giữa lối đi/tường và một ghế không trống, nếu khoảng trống đó do lựa chọn mới tạo ra. “Không trống” gồm đã bán, đang giữ và vừa chọn. Khoảng trống 1 ghế đã có sẵn từ trước thì không tính lỗi. Vi phạm trả 422 `INVALID_SEAT_SELECTION`.
- Ví dụ trong hàng 10 ghế, ghế 1 đến 2 và 5 đến 10 đã không trống: chọn ghế 3 để lại ghế 4 lẻ nên bị từ chối; chọn ghế 3 và 4 thì hợp lệ.
- Ngoại lệ: ghế đôi (`colSpan = 2`) bán nguyên cặp nên không bị coi là ghế lẻ. Một ghế đôi còn trống nằm giữa hai ghế không trống, hoặc giữa tường hay lối đi và một ghế không trống, vẫn hợp lệ. Quy tắc ghế lẻ chỉ áp dụng cho khoảng trống đúng 1 ghế đơn (`colSpan = 1`).
- Ví dụ: hàng H của Phòng 1 có 5 ghế đôi (H1, H3, H5, H7, H9); nếu H1 đã bán, chọn H5 để trống H3 vẫn hợp lệ.
- Hàm kiểm tra quy tắc là hàm thuần khiết đặt trong `packages/shared` để FE tô cảnh báo ngay và BE kiểm tra lại. BE luôn là nơi quyết định cuối cùng.

## 5. Giữ ghế

- Thời hạn giữ **10 phút** (`HOLD_TTL_SECONDS = 600`), tính từ lúc tạo.
- Một người (customer theo `userId`, guest theo `guestToken`) chỉ có một lần giữ còn hiệu lực cho mỗi suất chiếu; giữ mới thay thế giữ cũ của chính người đó.
- Ghế đang được người khác giữ hoặc đã bán thì trả 409 `SEAT_UNAVAILABLE`, kèm danh sách ghế xung đột trong `details`.
- Ghế hết hạn giữ coi như trống ngay khi đọc (không đợi job dọn); job chạy mỗi phút xóa các dòng giữ ghế hết hạn.
- Cách làm chống đặt trùng: trong một transaction, xóa các dòng giữ ghế đã hết hạn của những ghế cần giữ, rồi chèn dòng giữ ghế mới; ràng buộc `UNIQUE (showtime_id, seat_id)` sẽ làm một trong hai request đồng thời bị lỗi, bắt lỗi này và trả 409.
- Chống giữ ghế ảo: giới hạn tần suất giữ ghế theo IP và theo người dùng; mỗi người một giữ hiệu lực mỗi suất; không cho tạo giữ khi suất đã bắt đầu.
- FE đếm ngược theo `expiresAt` do server trả (so với `serverTime`), không tự cộng 10 phút. Hết giờ FE báo và quay về trang chọn ghế.

## 6. Giá

- Giá một ghế = giá trong bảng giá theo (cụm rạp hoặc mặc định, định dạng, loại ghế, loại ngày). Loại ngày: `weekday` là thứ Hai đến thứ Năm, `weekend` là thứ Sáu đến Chủ nhật (giờ Việt Nam).
- Quy tắc cụm rạp cụ thể được ưu tiên hơn quy tắc mặc định (`cinema_id` rỗng).
- Tổng tiền = tổng giá ghế + tổng (giá combo × số lượng). Tất cả là số nguyên VND, **chỉ server tính**; FE chỉ hiển thị số server trả về.
- Giá của từng ghế và combo được lưu chụp lại (snapshot) trong đặt chỗ lúc tạo, đổi bảng giá sau đó không ảnh hưởng đơn cũ.

## 7. Đặt chỗ, thanh toán, vé

| Trạng thái đặt chỗ | Ý nghĩa |
| :-- | :-- |
| `pending_payment` | Đã tạo từ lần giữ ghế, đang chờ thanh toán, hết hạn cùng lần giữ |
| `confirmed` | Đã thanh toán thành công, vé đã được tạo |
| `expired` | Quá hạn mà chưa thanh toán, ghế đã nhả |
| `cancelled` | Đã hủy sau khi xác nhận |

- Đặt vé theo trình tự: giữ ghế → tạo đặt chỗ (`pending_payment`) → tạo thanh toán → thanh toán giả lập thành công → Payment gửi webhook → Core chuyển `confirmed`, tạo vé, gửi email.
- Thanh toán thất bại thì đặt chỗ vẫn `pending_payment` và người dùng được thử lại cho đến khi hết hạn.
- Chỉ webhook đã xác thực mới đổi được trạng thái thanh toán. FE không bao giờ tự báo “đã thanh toán”.
- Webhook thành công nhưng đặt chỗ đã hết hạn và ghế đã bị người khác lấy: Core không xác nhận, tự gọi hoàn tiền. Nếu ghế vẫn trống thì được xác nhận bình thường.
- Mỗi ghế là một vé (`tickets`). Ràng buộc duy nhất `(showtime_id, seat_id)` cho vé chưa hủy là chốt chặn cuối chống bán trùng.
- **Mã đặt chỗ**: 8 ký tự từ bộ `ABCDEFGHJKLMNPQRSTUVWXYZ23456789` (bỏ chữ dễ nhầm), sinh bằng `crypto.randomInt`, duy nhất.
- **Mã vé** (nội dung mã QR): 20 ký tự ngẫu nhiên không đoán trước, khác mã đặt chỗ. QR chỉ chứa mã vé, không chứa thông tin cá nhân.
- Email vé gửi cho email liên hệ của đặt chỗ, gồm thông tin suất chiếu, ghế và một mã QR cho mỗi vé.

## 8. Tra cứu và hủy vé

- Khách vãng lai tra cứu bằng `code` (mã đặt chỗ) cùng `email` đã dùng khi đặt. Sai mã hay sai email đều trả 404 giống hệt nhau; giới hạn 5 lần mỗi phút theo IP.
- Kết quả tra cứu che thông tin: email dạng `n***@gmail.com`, số điện thoại chỉ còn 3 số cuối.
- **Chính sách hủy:** chỉ hủy được đặt chỗ `confirmed`, còn từ 4 giờ trở lên trước giờ chiếu, và chưa có vé nào đã soát. Hoàn 100% qua Payment. Không đủ điều kiện trả 409 `CANCELLATION_NOT_ALLOWED`. Hủy xong các vé chuyển `cancelled` và ghế trở lại trống.
- Đặt chỗ `pending_payment` thì “hủy” nghĩa là nhả ghế và chuyển `expired`.

## 9. Soát vé

- Staff, manager hoặc admin quét mã vé tại `/admin/check-in`. Chỉ soát được vé của suất thuộc cụm rạp của mình.
- Cho soát từ 60 phút trước giờ chiếu đến hết suất chiếu. Ngoài khoảng đó trả 409 `INVALID_STATE`.
- Vé hợp lệ phải ở `valid` và đặt chỗ ở `confirmed`. Quét lần hai trả 409 `TICKET_ALREADY_USED` kèm giờ đã soát. Đây là thao tác cập nhật có điều kiện một câu lệnh (`UPDATE ... WHERE status = 'valid'`) để hai máy quét cùng lúc không soát đôi.

## 10. Thống kê

- Khoảng thời gian tính theo `startsAt` của suất, theo giờ Việt Nam.
- **Doanh thu**: tổng `totalAmount` của đặt chỗ `confirmed`, trừ tiền đã hoàn; gom theo ngày, tuần hoặc tháng của giờ chiếu.
- **Số vé bán**: số vé không ở trạng thái `cancelled`.
- **Tỉ lệ lấp đầy**: số vé bán chia tổng số ghế của phòng, tính cho các suất đã `started` hoặc `completed`; khi gộp theo phim hay rạp thì lấy tổng vé bán chia tổng ghế, không lấy trung bình các tỉ lệ.
- Manager chỉ thấy số liệu cụm rạp của mình; admin thấy tất cả và lọc được theo `cinemaId`, `movieId`.
