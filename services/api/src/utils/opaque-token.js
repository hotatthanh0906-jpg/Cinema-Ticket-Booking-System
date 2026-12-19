import { createHash, randomBytes } from 'node:crypto';

const TOKEN_BYTES = 32;

export function generateOpaqueToken() {
  return randomBytes(TOKEN_BYTES).toString('base64url');
}

export function hashOpaqueToken(token) {
  if (typeof token !== 'string' || token.length === 0) {
    throw new TypeError('Token phải là chuỗi không rỗng');
  }

  return createHash('sha256')
    .update(token, 'utf8')
    .digest('hex');
}