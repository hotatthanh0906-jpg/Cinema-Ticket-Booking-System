# Hồ sơ cá nhân — phụ thuộc task 5.7

`createUsersRouter({ service, authenticate })` mount ở `/api/v1/users`, dùng
`createAuthenticate` thật. Module theo routes → controller → service → repository.
Không tự khởi tạo service/authenticate giả ở app; khung mount route của nhóm
khởi tạo `createUsersRepository(db)` → `createUsersService({ repository })`.

GET/PATCH `/me` trả `{ data: { id, email, fullName, phone, role, cinemaId } }`.
GET không có body. PATCH chỉ nhận fullName/phone và bắt buộc có ít nhất một trường.
Chuỗi phone rỗng xóa số; bỏ phone giữ nguyên; null không hợp lệ. Repository chỉ
đọc/trả sáu cột DTO và chỉ cập nhật fullName/phone/updatedAt của req.user.id.
Không cho sửa email, role, cinemaId, status hay id. Tất cả response qua router có
Cache-Control: no-store. Account đã bị xóa giữa authenticate và truy vấn hồ sơ
trả 401 INVALID_TOKEN; lỗi DB giữ nguyên để errorHandler trả 500.

OpenAPI: gọi `registerUsersPaths(registry)` cùng registry của ứng dụng khi ghép
khung route. Hợp đồng được duyệt ở docs/spec/03-api-contract.md.
