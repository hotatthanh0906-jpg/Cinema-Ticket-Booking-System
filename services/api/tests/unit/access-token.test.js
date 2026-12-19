import { describe, expect, it } from 'vitest';
import { SignJWT, UnsecuredJWT, jwtVerify } from 'jose';
import { loadJwtConfig } from '../../src/config/jwt-config.js';
import {
  signAccessToken,
  verifyAccessToken,
} from '../../src/utils/access-token.js';

const config = loadJwtConfig({
  JWT_SECRET: 'test-only-' + 'x'.repeat(22),
  JWT_ISSUER: 'cinema-core',
  JWT_AUDIENCE: 'cinema-web',
  ACCESS_TOKEN_TTL_SECONDS: '900',
});

const USER_ID = '11111111-1111-4111-8111-111111111111';
const CINEMA_ID = '22222222-2222-4222-8222-222222222222';

async function readToken(token) {
  return jwtVerify(token, config.secretKey, {
    algorithms: ['HS256'],
    issuer: config.issuer,
    audience: config.audience,
    requiredClaims: ['sub', 'role', 'iat', 'exp'],
  });
}

async function createTestToken(
  overrides = {},
  header = { alg: 'HS256', typ: 'JWT' },
) {
  const issuedAt = Math.floor(Date.now() / 1000);

  return new SignJWT({
    sub: USER_ID,
    role: 'customer',
    iss: config.issuer,
    aud: config.audience,
    iat: issuedAt,
    exp: issuedAt + 900,
    ...overrides,
  })
    .setProtectedHeader(header)
    .sign(config.secretKey);
}

describe('access token', () => {
  it.each([
    ['customer', null],
    ['staff', CINEMA_ID],
    ['manager', CINEMA_ID],
    ['admin', null],
  ])('tạo và xác thực token của %s', async (role, cinemaId) => {
    const user = { id: USER_ID, role, cinemaId };

    const token = await signAccessToken(user, config);

    await expect(verifyAccessToken(token, config)).resolves.toEqual(
      user,
    );
  });

  it('tạo đúng header, claims và thời hạn 900 giây', async () => {
    const token = await signAccessToken(
      { id: USER_ID, role: 'customer' },
      config,
    );

    const { payload, protectedHeader } = await readToken(token);

    expect(protectedHeader).toEqual({
      alg: 'HS256',
      typ: 'JWT',
    });

    expect(payload).toEqual({
      sub: USER_ID,
      role: 'customer',
      iss: 'cinema-core',
      aud: 'cinema-web',
      iat: expect.any(Number),
      exp: expect.any(Number),
    });

    expect(payload.exp - payload.iat).toBe(900);
  });

  it('chỉ đưa các trường được phép vào token', async () => {
    const token = await signAccessToken(
      {
        id: USER_ID,
        role: 'staff',
        cinemaId: CINEMA_ID,
        email: 'test@example.com',
        passwordHash: 'test-only-placeholder',
      },
      config,
    );

    const { payload } = await readToken(token);

    expect(payload).toEqual({
      sub: USER_ID,
      role: 'staff',
      cinemaId: CINEMA_ID,
      iss: 'cinema-core',
      aud: 'cinema-web',
      iat: expect.any(Number),
      exp: expect.any(Number),
    });
  });

  it.each([
    ['chuỗi rỗng', ''],
    ['chuỗi sai định dạng', 'not-a-token'],
    ['null', null],
    ['undefined', undefined],
    ['số', 123],
  ])('từ chối đầu vào là %s', async (_name, token) => {
    await expect(
      verifyAccessToken(token, config),
    ).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
      status: 401,
    });
  });

  it('trả TOKEN_EXPIRED khi token hết hạn', async () => {
    const now = Math.floor(Date.now() / 1000);
    const token = await createTestToken({
      iat: now - 1000,
      exp: now - 100,
    });

    await expect(
      verifyAccessToken(token, config),
    ).rejects.toMatchObject({
      code: 'TOKEN_EXPIRED',
      status: 401,
    });
  });

  it('từ chối token khi khóa xác thực không khớp', async () => {
    const token = await createTestToken();

    const differentConfig = {
      ...config,
      secretKey: new TextEncoder().encode(
        'test-only-' + 'y'.repeat(22),
      ),
    };

    await expect(
      verifyAccessToken(token, differentConfig),
    ).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
      status: 401,
    });
  });

  it.each([
    ['issuer', { iss: 'other-service' }],
    ['audience', { aud: 'other-client' }],
  ])('từ chối token có %s sai', async (_name, overrides) => {
    const token = await createTestToken(overrides);

    await expect(
      verifyAccessToken(token, config),
    ).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
      status: 401,
    });
  });

  it.each([
    'sub',
    'role',
    'iat',
    'exp',
    'iss',
    'aud',
  ])('từ chối token thiếu trường %s', async (field) => {
    const token = await createTestToken({
      [field]: undefined,
    });

    await expect(
      verifyAccessToken(token, config),
    ).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
      status: 401,
    });
  });

  it.each([
    ['ID không phải UUID', { sub: 'invalid-user-id' }],
    ['vai trò guest', { role: 'guest' }],
    ['staff thiếu cụm rạp', { role: 'staff' }],
    ['manager thiếu cụm rạp', { role: 'manager' }],
    [
      'customer có cụm rạp',
      { role: 'customer', cinemaId: CINEMA_ID },
    ],
    [
      'admin có cụm rạp',
      { role: 'admin', cinemaId: CINEMA_ID },
    ],
    [
      'ID cụm rạp không phải UUID',
      { role: 'staff', cinemaId: 'invalid-cinema-id' },
    ],
  ])('từ chối token có %s', async (_name, overrides) => {
    const token = await createTestToken(overrides);

    await expect(
      verifyAccessToken(token, config),
    ).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
      status: 401,
    });
  });

  it.each([
    ['thuật toán ngoài danh sách', { alg: 'HS384', typ: 'JWT' }],
    ['loại token sai', { alg: 'HS256', typ: 'other-token' }],
  ])('từ chối token có %s', async (_name, header) => {
    const token = await createTestToken({}, header);

    await expect(
      verifyAccessToken(token, config),
    ).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
      status: 401,
    });
  });

  it('từ chối token không có chữ ký với alg none', async () => {
    const now = Math.floor(Date.now() / 1000);

    const token = new UnsecuredJWT({ role: 'customer' })
      .setSubject(USER_ID)
      .setIssuer(config.issuer)
      .setAudience(config.audience)
      .setIssuedAt(now)
      .setExpirationTime(now + 900)
      .encode();

    await expect(
      verifyAccessToken(token, config),
    ).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
      status: 401,
    });
  });
});