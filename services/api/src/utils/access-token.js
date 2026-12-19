import { SignJWT, jwtVerify, errors } from 'jose';
import { z } from 'zod';
import { AppError } from './app-error.js';

const CINEMA_ROLES = new Set(['staff', 'manager']);

const tokenUserSchema = z
  .object({
    id: z.uuid(),
    role: z.enum(['customer', 'staff', 'manager', 'admin']),
    cinemaId: z.uuid().nullable().optional(),
  })
  .refine(
    (user) =>
      CINEMA_ROLES.has(user.role) === (user.cinemaId != null),
    {
      path: ['cinemaId'],
      error: 'Cụm rạp không phù hợp với vai trò tài khoản',
    },
  );

export async function signAccessToken(user, config) {
  const account = tokenUserSchema.parse(user);
  const issuedAt = Math.floor(Date.now() / 1000);
  const payload = { role: account.role };

  if (CINEMA_ROLES.has(account.role)) {
    payload.cinemaId = account.cinemaId;
  }

  return new SignJWT(payload)
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(account.id)
    .setIssuer(config.issuer)
    .setAudience(config.audience)
    .setIssuedAt(issuedAt)
    .setExpirationTime(issuedAt + config.accessTokenTtlSeconds)
    .sign(config.secretKey);
}

export async function verifyAccessToken(token, config) {
  if (typeof token !== 'string' || token.length === 0) {
    throw new AppError(
      'INVALID_TOKEN',
      401,
      'Token không hợp lệ',
    );
  }

  let payload;

  try {
    const result = await jwtVerify(token, config.secretKey, {
      algorithms: ['HS256'],
      typ: 'JWT',
      issuer: config.issuer,
      audience: config.audience,
      requiredClaims: ['sub', 'role', 'iat', 'exp'],
    });

    payload = result.payload;
  } catch (error) {
    if (error instanceof errors.JWTExpired) {
      throw new AppError(
        'TOKEN_EXPIRED',
        401,
        'Token đã hết hạn',
      );
    }

    if (error instanceof errors.JOSEError) {
      throw new AppError(
        'INVALID_TOKEN',
        401,
        'Token không hợp lệ',
      );
    }

    throw error;
  }

  const result = tokenUserSchema.safeParse({
    id: payload.sub,
    role: payload.role,
    cinemaId: payload.cinemaId,
  });

  if (!result.success) {
    throw new AppError(
      'INVALID_TOKEN',
      401,
      'Token không hợp lệ',
    );
  }

  return {
    id: result.data.id,
    role: result.data.role,
    cinemaId: result.data.cinemaId ?? null,
  };
}