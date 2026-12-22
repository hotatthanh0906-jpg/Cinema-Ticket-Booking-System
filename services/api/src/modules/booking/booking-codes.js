import { randomInt as cryptoRandomInt } from 'node:crypto';

/**
 * Bảng ký tự mã đặt chỗ (32 ký tự, bỏ I, O, 0, 1 để tránh nhầm lẫn khi đọc/nhập).
 * Mã vé cũng dùng lại bảng ký tự này vì spec chưa quy định bảng riêng.
 */
export const BOOKING_CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

/** Độ dài mã đặt chỗ theo quy tắc nghiệp vụ mục 7. */
export const BOOKING_CODE_LENGTH = 8;

/** Độ dài mã vé (nội dung QR) theo quy tắc nghiệp vụ mục 7. */
export const TICKET_CODE_LENGTH = 20;

const BOOKING_CODE_REGEX = new RegExp(`^[${BOOKING_CODE_ALPHABET}]{${BOOKING_CODE_LENGTH}}$`);
const TICKET_CODE_REGEX = new RegExp(`^[${BOOKING_CODE_ALPHABET}]{${TICKET_CODE_LENGTH}}$`);

function generateCode(length, randomInt) {
  let result = '';
  for (let i = 0; i < length; i += 1) {
    result += BOOKING_CODE_ALPHABET[randomInt(BOOKING_CODE_ALPHABET.length)];
  }
  return result;
}

/**
 * Sinh mã đặt chỗ 8 ký tự ngẫu nhiên bằng `randomInt(alphabet.length)` (mặc định `crypto.randomInt`).
 * @param {(max: number) => number} [randomInt]
 * @returns {string}
 */
export function generateBookingCode(randomInt = cryptoRandomInt) {
  return generateCode(BOOKING_CODE_LENGTH, randomInt);
}

/**
 * Sinh mã vé 20 ký tự ngẫu nhiên bằng `randomInt(alphabet.length)` (mặc định `crypto.randomInt`).
 * @param {(max: number) => number} [randomInt]
 * @returns {string}
 */
export function generateTicketCode(randomInt = cryptoRandomInt) {
  return generateCode(TICKET_CODE_LENGTH, randomInt);
}

/**
 * Chuẩn hóa mã đặt chỗ người dùng nhập: bỏ khoảng trắng, dấu gạch ngang và đổi thành chữ hoa.
 * Không tự đổi các ký tự dễ nhầm (ví dụ O thành 0). Trả `null` nếu đầu vào không phải chuỗi.
 * @param {unknown} input
 * @returns {string | null}
 */
export function normalizeBookingCode(input) {
  if (typeof input !== 'string') {
    return null;
  }
  return input.replace(/[\s-]+/g, '').toUpperCase();
}

/**
 * Kiểm tra mã đặt chỗ đúng 8 ký tự thuộc `BOOKING_CODE_ALPHABET` (không chuẩn hóa).
 * @param {unknown} code
 * @returns {boolean}
 */
export function isValidBookingCode(code) {
  return typeof code === 'string' && BOOKING_CODE_REGEX.test(code);
}

/**
 * Kiểm tra mã vé đúng 20 ký tự thuộc `BOOKING_CODE_ALPHABET` (không chuẩn hóa).
 * @param {unknown} code
 * @returns {boolean}
 */
export function isValidTicketCode(code) {
  return typeof code === 'string' && TICKET_CODE_REGEX.test(code);
}
