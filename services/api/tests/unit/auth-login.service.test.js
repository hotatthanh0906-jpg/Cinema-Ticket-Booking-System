import { afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { loadJwtConfig } from '../../src/config/jwt-config.js';
import { hashPassword } from '../../src/utils/password.js';
import * as passwordUtils from '../../src/utils/password.js';
import { verifyAccessToken } from '../../src/utils/access-token.js';
import { AppError } from '../../src/utils/app-error.js';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const CINEMA_ID = '22222222-2222-4222-8222-222222222222';

const LOGIN_INPUT = {
  email: 'an@example.com',
  password: 'TestPass123',
};

const JWT_CONFIG = loadJwtConfig({
  JWT_SECRET: 'test-only-' + 'x'.repeat(22),
  JWT_ISSUER: 'cinema-core',
  JWT_AUDIENCE: 'cinema-web',
  ACCESS_TOKEN_TTL_SECONDS: '900',
});

let passwordHash;

beforeAll(async () => {
  passwordHash = await hashPassword(LOGIN_INPUT.password);
});

afterEach(() => vi.restoreAllMocks());

function createFixture(userOverrides = {}) {
  const user = {
    id: USER_ID,
    email: LOGIN_INPUT.email,
    fullName: 'Nguyễn Văn An',
    passwordHash,
    role: 'customer',
    cinemaId: null,
    status: 'active',
    emailVerifiedAt: new Date('2026-12-19T00:00:00Z'),
    lockedUntil: null,
    ...userOverrides,
  };

  const repository = {
    findUserByEmail: vi.fn().mockResolvedValue(user),
  };

  const loginAttempts = {
    recordFailure: vi.fn().mockResolvedValue(undefined),
    recordSuccess: vi.fn().mockResolvedValue(undefined),
  };

  const refreshSession = {
    token: 'test-only-refresh-token',
    expiresAt: new Date('2026-12-27T00:00:00Z'),
  };

  const createRefreshSession = vi.fn().mockResolvedValue(refreshSession);

  const service = createAuthService({
    repository,
    sendEmailVerification: vi.fn(),
    webBaseUrl: 'https://cinema.example.test',
    logger: { warn: vi.fn() },
    jwtConfig: JWT_CONFIG,
    dummyPasswordHash: passwordHash,
    loginAttempts,
    createRefreshSession,
    now: () => new Date('2026-12-20T00:00:00Z'),
  });

  return {
    service,
    repository,
    loginAttempts,
    createRefreshSession,
    refreshSession,
  };
}

describe('auth service: login', () => {
  it.each([
    ['customer', null],
    ['staff', CINEMA_ID],
    ['manager', CINEMA_ID],
    ['admin', null],
  ])('đăng nhập thành công với vai trò %s', async (role, cinemaId) => {
    const { service, repository, loginAttempts, createRefreshSession, refreshSession } =
      createFixture({ role, cinemaId });

    const context = {
      requestId: 'login-service-test',
      ip: '127.0.0.1',
      userAgent: 'auth-unit-test',
    };

    const result = await service.login(LOGIN_INPUT, context);

    expect(repository.findUserByEmail).toHaveBeenCalledWith(LOGIN_INPUT.email);

    expect(result.expiresIn).toBe(900);
    expect(result.user).toEqual({
      id: USER_ID,
      email: LOGIN_INPUT.email,
      fullName: 'Nguyễn Văn An',
      role,
      cinemaId,
    });

    await expect(verifyAccessToken(result.accessToken, JWT_CONFIG)).resolves.toEqual({
      id: USER_ID,
      role,
      cinemaId,
    });

    expect(loginAttempts.recordSuccess).toHaveBeenCalledWith(USER_ID, {
      requestId: context.requestId,
    });
    expect(loginAttempts.recordFailure).not.toHaveBeenCalled();

    expect(createRefreshSession).toHaveBeenCalledWith({
      userId: USER_ID,
      createdIp: context.ip,
      userAgent: context.userAgent,
      requestId: context.requestId,
    });

    expect(result.refreshSession).toEqual(refreshSession);
  });

  it('từ chối email không tồn tại dù mật khẩu khớp bản băm giả', async () => {
    const passwordCheck = vi.spyOn(passwordUtils, 'verifyPassword');
    const { service, repository, loginAttempts, createRefreshSession } = createFixture();

    repository.findUserByEmail.mockResolvedValue(undefined);

    await expect(
      service.login({
        ...LOGIN_INPUT,
        email: 'missing@example.com',
      }),
    ).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      status: 401,
      message: 'Email hoặc mật khẩu không đúng',
    });

    expect(loginAttempts.recordFailure).not.toHaveBeenCalled();
    expect(loginAttempts.recordSuccess).not.toHaveBeenCalled();
    expect(createRefreshSession).not.toHaveBeenCalled();
    expect(passwordCheck).toHaveBeenCalledWith(LOGIN_INPUT.password, passwordHash);
  });

  it('ghi nhận lần sai mật khẩu và trả INVALID_CREDENTIALS', async () => {
    const { service, loginAttempts, createRefreshSession } = createFixture();

    const requestId = 'bad-password-test';

    await expect(
      service.login({ ...LOGIN_INPUT, password: 'WrongPass123' }, { requestId }),
    ).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      status: 401,
      message: 'Email hoặc mật khẩu không đúng',
    });

    expect(loginAttempts.recordFailure).toHaveBeenCalledTimes(1);
    expect(loginAttempts.recordFailure).toHaveBeenCalledWith(USER_ID, { requestId });

    expect(loginAttempts.recordSuccess).not.toHaveBeenCalled();
    expect(createRefreshSession).not.toHaveBeenCalled();
  });

  it.each([
    ['đang chờ xác thực', { status: 'pending_verification', emailVerifiedAt: null }],
    ['thiếu thời điểm xác thực', { emailVerifiedAt: null }],
  ])('từ chối tài khoản %s', async (_name, overrides) => {
    const passwordCheck = vi.spyOn(passwordUtils, 'verifyPassword');
    const { service, loginAttempts, createRefreshSession } = createFixture(overrides);

    await expect(service.login(LOGIN_INPUT)).rejects.toMatchObject({
      code: 'EMAIL_NOT_VERIFIED',
      status: 403,
    });

    expect(loginAttempts.recordSuccess).toHaveBeenCalledTimes(1);
    expect(loginAttempts.recordFailure).not.toHaveBeenCalled();
    expect(createRefreshSession).not.toHaveBeenCalled();
    expect(passwordCheck).toHaveBeenCalledWith(LOGIN_INPUT.password, passwordHash);
  });

  it.each([
    ['bị khóa quản trị', { status: 'locked' }],
    ['đang trong thời gian khóa tạm', { lockedUntil: new Date('2026-12-20T00:15:00Z') }],
  ])('từ chối tài khoản %s', async (_name, overrides) => {
    const passwordCheck = vi.spyOn(passwordUtils, 'verifyPassword');
    const { service, loginAttempts, createRefreshSession } = createFixture(overrides);

    await expect(service.login(LOGIN_INPUT)).rejects.toMatchObject({
      code: 'ACCOUNT_LOCKED',
      status: 403,
    });

    expect(loginAttempts.recordFailure).not.toHaveBeenCalled();
    expect(loginAttempts.recordSuccess).not.toHaveBeenCalled();
    expect(createRefreshSession).not.toHaveBeenCalled();
    expect(passwordCheck).toHaveBeenCalledWith(LOGIN_INPUT.password, passwordHash);
  });

  it.each([
    ['khóa quản trị', { status: 'locked' }],
    ['khóa tạm', { lockedUntil: new Date('2026-12-20T00:15:00Z') }],
    ['chưa xác thực email', { status: 'pending_verification', emailVerifiedAt: null }],
  ])('mật khẩu sai không tiết lộ tài khoản %s', async (_name, overrides) => {
    const passwordCheck = vi.spyOn(passwordUtils, 'verifyPassword');
    const { service, loginAttempts, createRefreshSession } = createFixture(overrides);
    const password = 'WrongPass123';
    await expect(service.login({ ...LOGIN_INPUT, password })).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      status: 401,
      message: 'Email hoặc mật khẩu không đúng',
    });
    expect(passwordCheck).toHaveBeenCalledWith(password, passwordHash);
    expect(loginAttempts.recordSuccess).not.toHaveBeenCalled();
    if (overrides.status === 'locked' || overrides.lockedUntil) {
      expect(loginAttempts.recordFailure).not.toHaveBeenCalled();
    } else {
      expect(loginAttempts.recordFailure).toHaveBeenCalledTimes(1);
    }
    expect(createRefreshSession).not.toHaveBeenCalled();
  });

  it.each([
    ['đã qua hạn khóa', new Date('2026-12-19T23:59:00Z')],
    ['đúng thời điểm hết khóa', new Date('2026-12-20T00:00:00Z')],
  ])('cho đăng nhập khi %s', async (_name, lockedUntil) => {
    const { service, loginAttempts, createRefreshSession } = createFixture({ lockedUntil });

    const result = await service.login(LOGIN_INPUT);

    expect(result.user.id).toBe(USER_ID);
    expect(loginAttempts.recordSuccess).toHaveBeenCalledTimes(1);
    expect(createRefreshSession).toHaveBeenCalledTimes(1);
  });

  it('giữ lỗi mật khẩu sai khi lần sai vừa kích hoạt khóa tài khoản', async () => {
    const { service, loginAttempts, createRefreshSession } = createFixture();

    loginAttempts.recordFailure.mockRejectedValue(
      new AppError('ACCOUNT_LOCKED', 403, 'Tài khoản đang bị khóa'),
    );

    await expect(
      service.login({
        ...LOGIN_INPUT,
        password: 'WrongPass123',
      }),
    ).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      status: 401,
    });

    expect(loginAttempts.recordSuccess).not.toHaveBeenCalled();
    expect(createRefreshSession).not.toHaveBeenCalled();
  });

  it('không che lỗi nghiệp vụ khác của hàm ghi nhận lần sai', async () => {
    const { service, loginAttempts } = createFixture();
    const error = new AppError('FORBIDDEN', 403, 'Không được phép.');
    loginAttempts.recordFailure.mockRejectedValue(error);
    await expect(service.login({ ...LOGIN_INPUT, password: 'WrongPass123' })).rejects.toBe(error);
  });

  it.each([
    ['recordFailure', { ...LOGIN_INPUT, password: 'WrongPass123' }],
    ['recordSuccess', LOGIN_INPUT],
  ])('truyền tiếp lỗi lưu trữ từ %s', async (method, input) => {
    const { service, loginAttempts, createRefreshSession } = createFixture();

    const storageError = new Error('test-only-login-storage-error');

    loginAttempts[method].mockRejectedValue(storageError);

    await expect(service.login(input)).rejects.toBe(storageError);

    expect(createRefreshSession).not.toHaveBeenCalled();
  });

  it('không trả kết quả đăng nhập khi tạo phiên refresh thất bại', async () => {
    const { service, createRefreshSession } = createFixture();

    const sessionError = new Error('test-only-session-error');

    createRefreshSession.mockRejectedValue(sessionError);

    await expect(service.login(LOGIN_INPUT)).rejects.toBe(sessionError);
  });

  it('dùng role và hồ sơ mới nhất từ recordSuccess, truyền guard mật khẩu khi cấp phiên', async () => {
    const { service, repository, loginAttempts, createRefreshSession } = createFixture();
    const previous = await repository.findUserByEmail(LOGIN_INPUT.email);
    const latest = { ...previous, role: 'admin', fullName: 'Tên mới' };
    loginAttempts.recordSuccess.mockResolvedValue(latest);
    const result = await service.login(LOGIN_INPUT);
    expect(result.user).toMatchObject({ role: 'admin', fullName: 'Tên mới' });
    expect(await verifyAccessToken(result.accessToken, JWT_CONFIG)).toMatchObject({
      role: 'admin',
    });
    expect(createRefreshSession).toHaveBeenCalledWith(
      expect.objectContaining({ userId: USER_ID }),
      { expectedPasswordHash: passwordHash },
    );
    expect(result.user).not.toHaveProperty('passwordHash');
  });

  it('không cấp token nếu mật khẩu đổi trong lúc bcrypt kiểm tra snapshot cũ', async () => {
    const { service, repository, loginAttempts, createRefreshSession } = createFixture();
    const previous = await repository.findUserByEmail(LOGIN_INPUT.email);
    loginAttempts.recordSuccess.mockResolvedValue({
      ...previous,
      passwordHash: 'test-only-different-hash',
    });
    await expect(service.login(LOGIN_INPUT)).rejects.toMatchObject({
      code: 'INVALID_CREDENTIALS',
      status: 401,
    });
    expect(createRefreshSession).not.toHaveBeenCalled();
  });
});
