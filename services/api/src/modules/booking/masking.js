/**
 * Hàm thuần che thông tin cá nhân khi trả về cho khách vãng lai ở trang tra cứu đặt chỗ.
 * Quy tắc theo `docs/spec/02-business-rules.md` mục 8:
 * - Email: giữ ký tự đầu + `***` + phần domain (`n***@gmail.com`).
 * - Số điện thoại: giữ 3 số cuối, che phần trước (`*******567`).
 */

export function maskEmail(email) {
  const str = String(email ?? '').trim();
  const atIndex = str.indexOf('@');
  if (atIndex <= 0) {
    return '***';
  }
  return `${str[0]}***${str.slice(atIndex)}`;
}

export function maskPhone(phone) {
  const str = String(phone ?? '').trim();
  if (str.length <= 3) {
    return '***';
  }
  return `${'*'.repeat(Math.max(3, str.length - 3))}${str.slice(-3)}`;
}
