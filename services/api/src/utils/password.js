import { Buffer } from 'node:buffer';
import bcrypt from 'bcrypt';
import { MAX_PASSWORD_BYTES } from '@cinema/shared/auth';
import { AppError } from './app-error.js';

const BCRYPT_COST = 12;

function assertPasswordInput(password) {
  if (
    typeof password !== 'string' ||
    password.length === 0 ||
    Buffer.byteLength(password, 'utf8') > MAX_PASSWORD_BYTES
  ) {
    throw new AppError(
      'VALIDATION_ERROR',
      422,
      'Dữ liệu không hợp lệ',
      [
        {
          field: 'password',
          message:
            `Mật khẩu phải là chuỗi không rỗng, tối đa ${MAX_PASSWORD_BYTES} byte UTF-8`,
        },
      ],
    );
  }
}

export async function hashPassword(password) {
  assertPasswordInput(password);

  return bcrypt.hash(password, BCRYPT_COST);
}

export async function verifyPassword(password, passwordHash) {
  assertPasswordInput(password);

  return bcrypt.compare(password, passwordHash);
}
