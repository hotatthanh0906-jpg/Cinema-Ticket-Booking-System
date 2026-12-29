# Commit và mở PR cho task 5.1 / 5.2

> Tài liệu bàn giao theo mốc PR và kết quả ghi bên dưới. Các số test, trạng thái deploy và ghi chú chưa tích hợp là lịch sử của mốc đó; trạng thái hiện tại xem [project-status](../../../docs/ai/project-status.md).


> Cập nhật ngày 21/12/2026: PR 5.1 #12 đã merge. Nhánh 5.2 đã đồng bộ main,
> PR #13 dùng đích `main` để chạy CI Node.js 22/PostgreSQL 17 và kiểm tra Docker.
> Cục bộ đã có 248 test web, 761 test toàn workspace và 12 tình huống browser
> smoke pass; xem `task-5.2-checklist.md` và mô tả PR #13 để biết kết quả theo SHA.
> PR #13 đã tồn tại, chỉ cập nhật commit/base; không chạy lại lệnh tạo PR.
> Các bước 1–5 và snapshot bên dưới lưu lại quy trình tạo hai PR trước đây.

## Kết quả kiểm tra GitHub ngày 20/12/2026

- `origin/main`: `2f2ee34f3f90f8f9251f0c3866607cee5910f117`.
- Main đã có CI, Vitest `^5.1.2`, migration cinemas và hàm dùng chung cho booking.
- Hai nhánh web hiện cùng ở commit `8d5989f`; UI và API mới còn trong working tree.
- Mô phỏng merge snapshot web hiện tại với main chỉ conflict `package-lock.json`.
- PR #7 merge được; PR #8 có conflict; PR #9 tooling web và #11 booking đang mở.
  Không đưa code từ các PR này vào hai task web nếu nhóm chưa thống nhất.
- Kết quả 188 test và browser smoke trước đó dùng nền cũ / Vitest 3. Cần kiểm tra
  lại sau khi đồng bộ main; không dùng kết quả cũ để khẳng định CI mới sẽ pass.

Các lệnh dưới đây chạy trong PowerShell, tại thư mục gốc repository. Chạy từng
khối. Nếu một lệnh thất bại, dừng tại đó và gửi output để xử lý trước khi tiếp tục.
Không dùng `git add .`; giữ file kế hoạch cá nhân ngoài các commit này.

## 1. Commit phần giao diện vào nhánh 5.1

Hai nhánh đang cùng HEAD nên chuyển nhánh lúc này giữ các chỉnh sửa đang có.
Chỉ stage danh sách UI; phần API vẫn nằm trong working tree.

```powershell
git switch feature/5.1-web-shell

$task51Files = @(
    'apps/web/index.html'
    'apps/web/src/styles.css'
    'apps/web/src/app/layouts/customer-layout.jsx'
    'apps/web/src/app/layouts/admin-layout.jsx'
    'apps/web/src/app/pages/placeholder-page.jsx'
    'apps/web/src/components/brand-logo.jsx'
    'apps/web/src/assets/fonts'
    'apps/web/src/assets/images'
    'apps/web/tests/router.test.jsx'
)

git add -- $task51Files
git diff --cached --stat
git diff --cached --check
```

Danh sách staged cần có dark mode, logo, font, layout và test điều hướng logo.
Không có `src/lib/api.js`, auth, Query Client, package-lock hoặc README của 5.2.

```powershell
git commit -m "feat(5.1): apply Lumia dark theme and typography"
```

## 2. Commit phần API vào nhánh 5.2

Đưa commit UI làm nền chung, rồi lưu riêng phần 5.2.

```powershell
git switch feature/5.2-api-client
git merge --ff-only feature/5.1-web-shell

git add -- apps/web docs/ai/task-board.md package-lock.json
git diff --cached --stat
git diff --cached --check
```

Danh sách staged ở bước này gồm API, auth, Query, bootstrap, test, package và tài
liệu web. File kế hoạch cá nhân ở root không được stage.

```powershell
git commit -m "feat(5.2): add API client and synchronized auth sessions"
git status --short
```

Working tree chỉ nên còn file kế hoạch cá nhân chưa track. Dừng nếu còn chỉnh sửa
nguồn khác chưa được giải thích; không stash/reset hoặc xóa chúng để bỏ qua.

## 3. Đồng bộ 5.1 với main mới

```powershell
git switch feature/5.1-web-shell
git fetch origin
git merge origin/main
```

Theo snapshot đã kiểm tra, dự kiến chỉ conflict lockfile. Xác nhận:

```powershell
git diff --name-only --diff-filter=U
```

**Chỉ chạy khối dưới nếu duy nhất `package-lock.json` bị conflict.** Trong lần
merge này, `theirs` là main mới, đã chứa bản vá Vitest. Lấy lock của main rồi sinh
lại theo các manifest đã merge để thêm dependency web, thay vì giữ Vitest cũ.

```powershell
git restore --theirs -- package-lock.json
npm.cmd install --package-lock-only --ignore-scripts
if ($LASTEXITCODE -ne 0) { throw 'Chua sinh duoc lockfile. Dung tai day.' }
git add -- package-lock.json
git diff --cached --check
git commit -m "chore(5.1): merge main and reconcile web dependencies"
```

Nếu Git báo merge thành công ngay, bỏ khối giải quyết conflict. Nếu có file
conflict khác, gửi danh sách và dừng; không chọn ours/theirs cho cả thư mục.

## 4. Kiểm tra 5.1 theo dependency mới

README của nhánh 5.1 lúc này vẫn là bản trước task API. Cập nhật phần font để
khớp giao diện đã đổi, rồi kiểm tra:

```powershell
node --input-type=module -e "import fs from 'node:fs'; const f='apps/web/README.md'; const s=fs.readFileSync(f,'utf8').replace('màu Neutral, font Geist','dark mode, tiêu đề Exo 2 và nội dung Inter').replace('Hiện có 47 test web','Hiện có 48 test web'); fs.writeFileSync(f,s);"

npm.cmd ci
if ($LASTEXITCODE -ne 0) { throw 'npm ci that bai.' }

.\node_modules\.bin\prettier.cmd --write apps/web
npm.cmd run lint
if ($LASTEXITCODE -ne 0) { throw 'Lint chua pass.' }

npm.cmd test --workspace=apps/web
if ($LASTEXITCODE -ne 0) { throw 'Test web chua pass sau khi dong bo Vitest.' }

npm.cmd run build --workspace=apps/web
if ($LASTEXITCODE -ne 0) { throw 'Build chua pass.' }

npm.cmd run format:check -- --end-of-line auto
if ($LASTEXITCODE -ne 0) { throw 'Con loi format; dung de kiem tra file duoc bao.' }

git diff --check
git add -- apps/web
git diff --cached --stat
git commit -m "style(5.1): format web shell for CI"
```

Nếu không có thay đổi format, Git báo không có gì để commit; bỏ commit style.
`--end-of-line auto` dùng cho kiểm tra tại Windows có `core.autocrlf`; CI Linux
vẫn dùng lệnh mặc định. Không format module backend để xử lý khác biệt CRLF.

Main mới có test tích hợp PostgreSQL, vì vậy `npm test` toàn repo cần CSDL test
thực sự đã được cấu hình. CI dựng PostgreSQL và chạy toàn bộ test/coverage. Kết
quả test web cục bộ không thay thế CI xanh.

## 5. Push và tạo PR 5.1 vào main

GitHub CLI hiện chưa đăng nhập. Đăng nhập một lần bằng tài khoản có quyền repo:

```powershell
gh auth login --hostname github.com --git-protocol https --web
git push -u origin feature/5.1-web-shell
```

Tạo mô tả có checklist trong file tạm, không đưa credential vào lệnh:

```powershell
$pr51BodyPath = Join-Path $env:TEMP 'cinema-pr-5.1.md'
@'
## Task
5.1 — Khung ứng dụng web và giao diện Lumia.

## Đã làm
- Vite/React Router, layout khách hàng và quản trị responsive, trang tải/lỗi/404.
- Tailwind/shadcn, dark mode, logo về trang chủ; Exo 2 và Inter cục bộ có tiếng Việt.
- Hàm định dạng VND/ngày giờ Asia/Ho_Chi_Minh và chữ số tabular.
- Test format, router và điều hướng logo; README font và tài liệu khung web.

## Cách kiểm tra
- npm run lint
- npm test --workspace=apps/web
- npm run build --workspace=apps/web
- Kiểm tra giao diện khách hàng/quản trị trên mobile và desktop.

## Checklist
- [ ] Lint, test và CI đều pass trên commit cuối.
- [x] Có test cho phần triển khai.
- [x] Có tài liệu liên quan; không đổi API hay schema DB.
- [x] Không có bí mật trong code hoặc log.
- [ ] Đính kèm ảnh desktop/mobile sau khi kiểm tra giao diện cuối.
- [ ] Người thực hiện hiểu và giải thích được code.
- [ ] Được một thành viên khác review.
'@ | Set-Content -LiteralPath $pr51BodyPath -Encoding UTF8

gh pr create --draft --base main --head feature/5.1-web-shell --title "feat(5.1): add Lumia web shell and shared formatters" --body-file $pr51BodyPath
```

Sau khi CI pass và mô tả/ảnh đã được kiểm tra, có thể mở review:

```powershell
gh pr checks feature/5.1-web-shell --watch
gh pr ready feature/5.1-web-shell
```

Giữ PR 5.1 riêng, chờ thành viên khác review và merge theo quy trình nhóm.

## 6. Đồng bộ 5.2 sau khi PR 5.1 đã merge

PR #12 đã merge và PR #13 đã mở. Đồng bộ main vào nhánh 5.2, chuyển base của
PR #13 sang `main`, rồi push commit mới để workflow CI kiểm tra đúng phần 5.2.
Các lệnh tạo PR ở phần sau chỉ dành cho trường hợp chưa có PR, không chạy lại
cho PR #13 hiện tại.

```powershell
git switch feature/5.2-api-client
git fetch origin
git merge origin/main
```

Nếu chỉ conflict lockfile, lặp quy trình ở bước 3: kiểm tra đúng một file, lấy
`--theirs` là lock của main, chạy `npm.cmd install --package-lock-only --ignore-scripts`,
kiểm tra exit code, stage lock và commit merge. Nếu main thay đổi thêm và gây
conflict nguồn, dừng để giải quyết theo diff thực tế.

```powershell
npm.cmd ci
if ($LASTEXITCODE -ne 0) { throw 'npm ci that bai.' }

.\node_modules\.bin\prettier.cmd --write apps/web
npm.cmd run lint
if ($LASTEXITCODE -ne 0) { throw 'Lint chua pass.' }

npm.cmd test --workspace=apps/web
if ($LASTEXITCODE -ne 0) { throw 'Test web chua pass sau khi dong bo Vitest.' }

npm.cmd run build --workspace=apps/web
if ($LASTEXITCODE -ne 0) { throw 'Build chua pass.' }

npm.cmd run test:browser --workspace=apps/web
if ($LASTEXITCODE -ne 0) { throw 'Browser smoke chua pass.' }

npm.cmd run format:check -- --end-of-line auto
if ($LASTEXITCODE -ne 0) { throw 'Con loi format.' }

git diff --check
git add -- apps/web
git diff --cached --stat
git commit -m "style(5.2): format API client for CI"
```

Bỏ commit style nếu không có thay đổi. Kiểm tra diff task 5.2 trước khi push:

```powershell
git diff --stat origin/main...HEAD
git log --oneline origin/main..HEAD
git push -u origin feature/5.2-api-client
```

## 7. Tạo PR 5.2

```powershell
$pr52BodyPath = Join-Path $env:TEMP 'cinema-pr-5.2.md'
@'
## Task
5.2 — Lớp API, TanStack Query và quản lý phiên front-end.

## Đã làm
- apiFetch với đường dẫn tương đối, JSON, header, ApiError và AbortSignal.
- Access token trong bộ nhớ, guest token trong sessionStorage, startup restore.
- Refresh gộp trong tab/nhiều tab, thử lại tối đa một lần và hạn chờ HTTP/khóa.
- Tuần tự thao tác cookie; loại response phiên cũ, dọn Query/Mutation Cache khi đổi phiên.
- Unit/component và browser smoke với API giả, README và checklist bàn giao.

## Cách kiểm tra
- npm run lint
- npm test --workspace=apps/web
- npm run build --workspace=apps/web
- npm run test:browser --workspace=apps/web
- Kiểm tra CI trên commit cuối sau khi đồng bộ main/Vitest.

## Giới hạn kiểm chứng
Browser smoke dùng API giả. Backend rotation/reuse/logout và cookie trên Docker/
triển khai thật còn chờ task 1.3/1.4; chưa xác nhận bằng test FE.

## Checklist
- [ ] Lint, test và CI đều pass trên commit cuối.
- [x] Có test cho code trong task.
- [x] README/checklist đã cập nhật; không đổi hợp đồng API hay schema DB.
- [x] Không lưu access token vào Web Storage; không có bí mật trong code/log.
- [ ] Người thực hiện hiểu và giải thích được code.
- [ ] Được một thành viên khác review.
'@ | Set-Content -LiteralPath $pr52BodyPath -Encoding UTF8

gh pr create --draft --base main --head feature/5.2-api-client --title "feat(5.2): add API client and synchronized auth sessions" --body-file $pr52BodyPath
gh pr checks feature/5.2-api-client --watch
```

Sau khi CI pass, cập nhật checklist theo kết quả thật và mở review:

```powershell
gh pr ready feature/5.2-api-client
```

Không force push. Không merge PR thay người review. Trạng thái mergeable chỉ đúng
tại thời điểm kiểm tra; kiểm tra lại khi main nhận thêm thay đổi.
