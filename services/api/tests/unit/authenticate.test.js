import { SignJWT } from 'jose';
import { beforeAll, describe, expect, it, vi } from 'vitest';
import {
  createAuthenticate,
  createOptionalAuthenticate,
} from '../../src/middlewares/authenticate.js';
import { signAccessToken } from '../../src/utils/access-token.js';
import { JWT_CONFIG, NOW } from '../helpers/refresh-fixture.js';

const USER_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const CINEMA_ID = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const OTHER_CINEMA = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const tokens = {};
let expired;
beforeAll(async () => {
  for (const role of ['customer', 'staff', 'manager', 'admin']) {
    tokens[role] = await signAccessToken(
      { id: USER_ID, role, cinemaId: ['staff', 'manager'].includes(role) ? CINEMA_ID : null },
      JWT_CONFIG,
    );
  }
  expired = await new SignJWT({ role: 'customer' })
    .setProtectedHeader({ alg: 'HS256', typ: 'JWT' })
    .setSubject(USER_ID)
    .setIssuer(JWT_CONFIG.issuer)
    .setAudience(JWT_CONFIG.audience)
    .setIssuedAt(Math.floor(Date.now() / 1000) - 1000)
    .setExpirationTime(Math.floor(Date.now() / 1000) - 1)
    .sign(JWT_CONFIG.secretKey);
});

function fixture({
  role = 'customer',
  user = {},
  optional = false,
  allowTemporaryLock = false,
} = {}) {
  const account = {
    id: USER_ID,
    role,
    cinemaId: ['staff', 'manager'].includes(role) ? CINEMA_ID : null,
    status: 'active',
    lockedUntil: null,
    emailVerifiedAt: NOW,
    ...user,
  };
  const repository = { findUserForAuth: vi.fn().mockResolvedValue(account) };
  const middleware = (optional ? createOptionalAuthenticate : createAuthenticate)({
    jwtConfig: JWT_CONFIG,
    repository,
    allowTemporaryLock,
    now: () => NOW,
  });
  async function run(header) {
    const req = {
      get: vi.fn().mockReturnValue(header),
      user: { id: USER_ID, role: 'admin', cinemaId: null },
      cinemaScope: null,
    };
    const next = vi.fn();
    await middleware(req, {}, next);
    return { req, next };
  }
  return { repository, run, middleware };
}
describe.each([false, true])('authenticate optional=%s', (optional) => {
  it.each(['customer', 'staff', 'manager', 'admin'])(
    'xác thực %s, chỉ gán ba trường danh tính',
    async (role) => {
      const { run, repository } = fixture({
        optional,
        role,
        user: { passwordHash: 'test-only-private-hash', email: 'private@example.test' },
      });
      const { req, next } = await run(`Bearer ${tokens[role]}`);
      expect(next).toHaveBeenCalledWith();
      expect(repository.findUserForAuth).toHaveBeenCalledWith(USER_ID);
      expect(req.user).toEqual({
        id: USER_ID,
        role,
        cinemaId: ['staff', 'manager'].includes(role) ? CINEMA_ID : null,
      });
      expect(req.cinemaScope).toBeUndefined();
    },
  );
  it('chỉ header hoàn toàn vắng mới có thể là guest và luôn xóa trạng thái cũ', async () => {
    const { run, repository } = fixture({ optional });
    const { req, next } = await run(undefined);
    expect(req.user).toBeUndefined();
    expect(req.cinemaScope).toBeUndefined();
    if (optional) expect(next).toHaveBeenCalledWith();
    else
      expect(next).toHaveBeenCalledWith(
        expect.objectContaining({ code: 'UNAUTHENTICATED', status: 401 }),
      );
    expect(repository.findUserForAuth).not.toHaveBeenCalled();
  });
  it.each([
    '',
    ' ',
    'Basic abc',
    'Bearer',
    'Bearer ',
    'Bearer    ',
    'Bearer token with spaces',
    'Bearer token,other',
    null,
    ['Bearer token'],
    'Bearer invalid-test-token',
  ])('header %j không được fallback sang guest', async (header) => {
    const { run, repository } = fixture({ optional });
    const { req, next } = await run(header);
    expect(next).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ code: 'INVALID_TOKEN', status: 401 }),
    );
    expect(req.user).toBeUndefined();
    expect(repository.findUserForAuth).not.toHaveBeenCalled();
  });
  it('giữ mã TOKEN_EXPIRED từ helper JWT', async () => {
    const { run, repository } = fixture({ optional });
    const { next } = await run(`Bearer ${expired}`);
    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'TOKEN_EXPIRED', status: 401 }),
    );
    expect(repository.findUserForAuth).not.toHaveBeenCalled();
  });
  it('user đã bị xóa trả INVALID_TOKEN', async () => {
    const { run, repository } = fixture({ optional });
    repository.findUserForAuth.mockResolvedValue(undefined);
    const { next } = await run(`Bearer ${tokens.customer}`);
    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'INVALID_TOKEN', status: 401 }),
    );
  });
  it.each([
    [{ status: 'locked' }, 'ACCOUNT_LOCKED'],
    [{ lockedUntil: new Date(NOW.getTime() + 60000) }, 'ACCOUNT_LOCKED'],
    [{ status: 'pending_verification' }, 'EMAIL_NOT_VERIFIED'],
    [{ emailVerifiedAt: null }, 'EMAIL_NOT_VERIFIED'],
  ])('đọc trạng thái hiện tại %j', async (user, code) => {
    const { run } = fixture({ optional, user });
    const { req, next } = await run(`Bearer ${tokens.customer}`);
    expect(next).toHaveBeenCalledWith(expect.objectContaining({ code, status: 403 }));
    expect(req.user).toBeUndefined();
  });
  it.each([
    { role: 'admin' },
    { id: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc' },
    { role: 'staff', cinemaId: null },
    { role: 'guest' },
    { lockedUntil: 'not-a-date' },
  ])('từ chối tài khoản/claims không khớp %j', async (user) => {
    const { run } = fixture({ optional, user });
    const { next } = await run(`Bearer ${tokens.customer}`);
    expect(next).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'INVALID_TOKEN', status: 401 }),
    );
  });
  it('đổi rạp yêu cầu refresh, UUID hoa/thường có cùng giá trị', async () => {
    const changed = fixture({ optional, role: 'manager', user: { cinemaId: OTHER_CINEMA } });
    expect((await changed.run(`Bearer ${tokens.manager}`)).next).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'INVALID_TOKEN' }),
    );
    const same = fixture({
      optional,
      role: 'manager',
      user: { id: USER_ID.toUpperCase(), cinemaId: CINEMA_ID.toUpperCase() },
    });
    const result = await same.run(`bearer ${tokens.manager}`);
    expect(result.next).toHaveBeenCalledWith();
    expect(result.req.user).toMatchObject({ id: USER_ID, cinemaId: CINEMA_ID });
  });
  it('lỗi DB được chuyển nguyên trạng, không biến thành 401', async () => {
    const { run, repository } = fixture({ optional });
    const error = new Error('test-only-database-timeout');
    repository.findUserForAuth.mockRejectedValue(error);
    const { next, req } = await run(`Bearer ${tokens.customer}`);
    expect(next).toHaveBeenCalledExactlyOnceWith(error);
    expect(req.user).toBeUndefined();
  });
});
describe('authentication configuration', () => {
  it('allowTemporaryLock chỉ bỏ qua khóa tạm, không bỏ qua khóa quản trị', async () => {
    const temporary = fixture({
      allowTemporaryLock: true,
      user: { lockedUntil: new Date(NOW.getTime() + 60000) },
    });
    expect((await temporary.run(`Bearer ${tokens.customer}`)).next).toHaveBeenCalledWith();
    const adminLock = fixture({ allowTemporaryLock: true, user: { status: 'locked' } });
    expect((await adminLock.run(`Bearer ${tokens.customer}`)).next).toHaveBeenCalledWith(
      expect.objectContaining({ code: 'ACCOUNT_LOCKED' }),
    );
  });
  it('khóa vừa hết hạn không chặn', async () => {
    const { run } = fixture({ user: { lockedUntil: NOW } });
    expect((await run(`Bearer ${tokens.customer}`)).next).toHaveBeenCalledWith();
  });
  it.each([
    {},
    { jwtConfig: JWT_CONFIG },
    { jwtConfig: JWT_CONFIG, repository: {} },
    {
      jwtConfig: JWT_CONFIG,
      repository: { findUserForAuth: vi.fn() },
      allowTemporaryLock: 'false',
    },
  ])('cấu hình thiếu/sai bị từ chối lúc tạo middleware', (options) => {
    expect(() => createAuthenticate(options)).toThrow(
      'Chưa cấu hình middleware authenticate hợp lệ',
    );
  });
});
