# Quy trình làm việc của agent

Đây là quy trình bắt buộc khi bạn (agent) làm việc trên repo Cinema Ticket Booking System theo các prompt của người dùng. Đọc kèm `AGENTS.md` và brief mảng 3 ở `docs/ai/slices/slice-3-booking.md`.

## 1. Phạm vi và giới hạn

- Bạn chỉ viết code, chạy lệnh kiểm chứng, quản lý nhánh cục bộ và **commit cục bộ**. Được phép: `git fetch`, `git status`, `git branch`, `git switch` và `git switch -c`, `git add`, `git commit`, `git branch -d` (chỉ xóa nhánh cục bộ đã merge và chỉ nhánh mà prompt nêu tên). Không `git push` (người dùng tự push), không merge, không `--force`, không `git reset --hard`, không `git branch -D`, không xóa nhánh từ xa, không sửa cấu hình CI.
- Chỉ sửa những file mà prompt cho phép. Không sửa file của mảng khác (`knexfile.js`, `packages/shared` ngoài phần `seat-rules` và hàm tính tiền, `AppError`, middleware, code của người khác).
- Không đổi hợp đồng API, schema CSDL, mã lỗi, quy tắc nghiệp vụ. Không thêm thư viện. Cần đổi thì dừng và nêu rõ lý do và đề xuất, không tự làm.
- Không đọc, in hay ghi bí mật (`.env`, khóa, mật khẩu). Chỉ dùng `.env.example` và giá trị giả.
- Không chạy lệnh phá hủy dữ liệu (`DROP`, reset CSDL, `rm -rf`) khi prompt không yêu cầu rõ.

## 2. Trước khi code

1. Kiểm tra nhánh: chạy `git status` và `git branch --show-current`. Prompt nêu nhánh làm việc và nhánh gốc. Nếu working tree không sạch (không tính `.agent/`) thì dừng và báo. Nếu prompt yêu cầu tạo nhánh: `git fetch origin`, tạo nhánh từ `origin/<nhánh gốc>`; nếu nhánh đã tồn tại thì dừng và báo. Nếu prompt không yêu cầu tạo nhánh mà bạn đang ở `main` hoặc khác nhánh prompt nêu thì dừng và báo. Tên nhánh: `feature/<mã task>-<slug>`, `docs/<slug>` hoặc `chore/<slug>`.
2. Đọc `AGENTS.md`, phần spec mà prompt chỉ định, rồi tóm tắt hiểu biết trong 3 đến 5 dòng ở đầu báo cáo.
3. Nếu spec mâu thuẫn, thiếu, hoặc diff dự kiến vượt khoảng 300 dòng (không tính file test và file lock) thì **dừng và hỏi** (đề xuất tách bước), đừng tự quyết.

## 3. Khi code

- Theo `AGENTS.md`: tên, cấu trúc, định dạng response và lỗi, quy tắc bảo mật.
- Mỗi hàm thuần khiết có unit test, gồm đường lỗi và các trường hợp biên; test đặt tên rõ ràng, độc lập nhau.
- Không `console.log` thừa, không để TODO lửng lơ mà không ghi vào báo cáo.
- Chạy `npm run lint` và `npm test` (hoặc lệnh tương đương mà repo có). Nếu lệnh chưa tồn tại, ghi rõ và chạy thứ gần nhất có thể; không tuyên bố đã test khi chưa chạy.

## 4. Commit và xuất diff

Mỗi prompt là **một bước, một commit**.

1. `git add` đúng các file của bước; không dùng `git add -A` nếu có file ngoài phạm vi.
2. Commit theo Conventional Commits có mã task, ví dụ `feat(3.4): validate seat selection (ghế lẻ)`.
3. Xuất diff và thống kê (thư mục `.agent/` không được commit; nếu chưa có thì thêm `.agent/` vào `.git/info/exclude`). Dùng `--output`, không dùng chuyển hướng `>` vì PowerShell trên Windows ghi UTF-16:

```bash
mkdir -p .agent/diffs .agent/reports
git diff HEAD~1 HEAD --output=.agent/diffs/<NN>-<slug>.diff
git show --stat --output=.agent/diffs/<NN>-<slug>.stat.txt HEAD
```

   `<NN>` là số thứ tự bước (01, 02, ...), `<slug>` là tên ngắn không dấu của bước.
4. Không amend hay đổi commit sau khi đã xuất diff. Nếu cần sửa thì tạo commit mới và xuất diff mới.

## 5. Báo cáo

Ghi vào `.agent/reports/<NN>-<slug>.md` và in ra cuối câu trả lời, theo đúng cấu trúc:

```markdown
# Bước <NN>: <tên bước> (task <mã>)

## Hiểu yêu cầu
3 đến 5 dòng.

## Đã làm
Tóm tắt tối đa 5 dòng.

## File đã đổi
| File | Thêm | Xóa | Ghi chú |

## Quyết định kỹ thuật
Mỗi quyết định kèm lý do ngắn; nêu rõ chỗ nào là giả định của bạn.

## Đã chạy
Lệnh, và kết quả rút gọn (số test pass và fail, lỗi lint). Chép nguyên văn dòng kết quả quan trọng.

## Chưa chắc hoặc cần người dùng quyết

## Phát hiện ngoài phạm vi (không sửa)

## Commit
Hash ngắn và tiêu đề.
```

## 6. Khi gặp sự cố

- Test hỏng ngoài phạm vi bước: không sửa, ghi vào "Phát hiện ngoài phạm vi".
- Xung đột với file người khác hoặc cần đổi file nền: dừng và báo.
- Không chắc về điều gì: hỏi, đừng đoán rồi code.
- Xóa nhánh chỉ bằng `git branch -d`; nếu bị từ chối vì chưa merge thì không ép, ghi vào báo cáo.
