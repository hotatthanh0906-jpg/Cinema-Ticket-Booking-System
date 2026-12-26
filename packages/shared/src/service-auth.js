import crypto from 'node:crypto';
import { SignJWT, importPKCS8, importSPKI, jwtVerify } from 'jose';

export const SERVICE_TOKEN_ISSUER = 'cinema-core';
export const SERVICE_TOKEN_TTL_SECONDS = 60;

const privateKeyCache = new Map();
const publicKeyCache = new Map();

async function getPrivateKey(pem) {
  let cached = privateKeyCache.get(pem);
  if (!cached) {
    cached = await importPKCS8(pem, 'EdDSA');
    privateKeyCache.set(pem, cached);
  }
  return cached;
}

async function getPublicKey(pem) {
  let cached = publicKeyCache.get(pem);
  if (!cached) {
    cached = await importSPKI(pem, 'EdDSA');
    publicKeyCache.set(pem, cached);
  }
  return cached;
}

/**
 * So sánh chuỗi an toàn thời gian bằng `crypto.timingSafeEqual`.
 * Tránh rò rỉ độ dài hoặc nội dung API key / bí mật qua timing attack.
 */
export function timingSafeCompare(provided, expected) {
  if (typeof provided !== 'string' || typeof expected !== 'string' || expected.length === 0) {
    return false;
  }

  const providedBuf = Buffer.from(provided, 'utf8');
  const expectedBuf = Buffer.from(expected, 'utf8');

  if (providedBuf.length !== expectedBuf.length) {
    crypto.timingSafeEqual(expectedBuf, expectedBuf);
    return false;
  }

  return crypto.timingSafeEqual(providedBuf, expectedBuf);
}

/**
 * Giải mã PEM từ biến môi trường (hỗ trợ cả PEM gốc lẫn base64 1 dòng theo docs/spec/05-env-and-seed.md).
 */
export function decodePemFromEnv(rawValue) {
  if (!rawValue || typeof rawValue !== 'string') {
    throw new Error('Khóa PEM không được để trống');
  }

  const trimmed = rawValue.trim();
  if (trimmed.includes('-----BEGIN ')) {
    return trimmed.replaceAll('\\n', '\n');
  }

  const decoded = Buffer.from(trimmed, 'base64').toString('utf8').trim();
  if (!decoded.includes('-----BEGIN ')) {
    throw new Error('Định dạng khóa PEM (hoặc base64 PEM) không hợp lệ');
  }
  return decoded;
}

/**
 * Ký token dịch vụ Ed25519 (EdDSA) hạn mặc định 60 giây.
 */
export async function signEd25519ServiceToken({
  privateKeyPem,
  aud,
  scope,
  iss = SERVICE_TOKEN_ISSUER,
  ttlSeconds = SERVICE_TOKEN_TTL_SECONDS,
  nowSeconds = Math.floor(Date.now() / 1000),
}) {
  if (!aud || typeof aud !== 'string') {
    throw new Error('aud là bắt buộc khi ký service token');
  }
  if (!scope || (typeof scope !== 'string' && !Array.isArray(scope))) {
    throw new Error('scope là bắt buộc khi ký service token');
  }

  const pem = decodePemFromEnv(privateKeyPem);
  const privateKey = await getPrivateKey(pem);

  const normalizedScope = Array.isArray(scope) ? scope.join(' ') : scope;

  return new SignJWT({ scope: normalizedScope })
    .setProtectedHeader({ alg: 'EdDSA', typ: 'JWT' })
    .setIssuer(iss)
    .setAudience(aud)
    .setJti(crypto.randomUUID())
    .setIssuedAt(nowSeconds)
    .setExpirationTime(nowSeconds + ttlSeconds)
    .sign(privateKey);
}

function hasRequiredScope(tokenScope, requiredScope) {
  if (!requiredScope) {
    return true;
  }

  const granted = Array.isArray(tokenScope)
    ? tokenScope
    : typeof tokenScope === 'string'
      ? tokenScope.split(/\s+/).filter(Boolean)
      : [];

  return granted.includes(requiredScope);
}

/**
 * Xác minh token dịch vụ Ed25519: chữ ký EdDSA, iss, aud, exp và scope.
 */
export async function verifyEd25519ServiceToken({
  token,
  publicKeyPem,
  expectedAudience,
  requiredScope,
  expectedIssuer = SERVICE_TOKEN_ISSUER,
  currentDate,
}) {
  if (!token || typeof token !== 'string') {
    return { valid: false, reason: 'missing_token' };
  }
  if (!publicKeyPem || typeof publicKeyPem !== 'string') {
    return { valid: false, reason: 'missing_public_key' };
  }
  if (!expectedAudience || typeof expectedAudience !== 'string') {
    return { valid: false, reason: 'missing_audience' };
  }

  try {
    const pem = decodePemFromEnv(publicKeyPem);
    const publicKey = await getPublicKey(pem);

    const { payload } = await jwtVerify(token, publicKey, {
      algorithms: ['EdDSA'],
      issuer: expectedIssuer,
      audience: expectedAudience,
      currentDate,
    });

    if (!hasRequiredScope(payload.scope, requiredScope)) {
      return { valid: false, reason: 'insufficient_scope' };
    }

    return { valid: true, payload };
  } catch (err) {
    return { valid: false, reason: err?.code || 'invalid_token' };
  }
}
