import { describe, expect, it } from 'vitest';
import { refreshResponseSchema } from '@cinema/shared/auth';
import { verifyAccessToken } from '../../src/utils/access-token.js';
import { hashOpaqueToken } from '../../src/utils/opaque-token.js';
import { createRefreshFixture, NOW, RAW_TOKEN, JWT_CONFIG } from '../helpers/refresh-fixture.js';

describe('refresh token service', () => {
  it('tạo phiên kiểm tra lại password hash dưới khóa user khi có guard nội bộ', async () => {
    const { service, repository, user } = createRefreshFixture();
    await expect(
      service.createRefreshSession(
        { userId: user.id },
        { expectedPasswordHash: 'test-only-stale-hash' },
      ),
    ).rejects.toMatchObject({ code: 'INVALID_CREDENTIALS', status: 401 });
    expect(repository.insert).not.toHaveBeenCalled();
    await service.createRefreshSession(
      { userId: user.id },
      { expectedPasswordHash: user.passwordHash },
    );
    expect(repository.insert).toHaveBeenCalledTimes(1);
  });
  it('tạo phiên mới đúng chữ ký, chỉ lưu hash và hạn 7 ngày', async () => {
    const { service, repository, user } = createRefreshFixture();
    const result = await service.createRefreshSession({
      userId: user.id,
      createdIp: '127.0.0.1',
      userAgent: 'test-agent',
      requestId: 'test-request',
    });
    expect(Object.keys(result).sort()).toEqual(['expiresAt', 'token']);
    expect(Buffer.from(result.token, 'base64url')).toHaveLength(32);
    expect(result.expiresAt).toEqual(new Date('2030-01-08T00:00:00Z'));
    expect(repository.insert).toHaveBeenCalledWith({
      userId: user.id,
      familyId: expect.any(String),
      tokenHash: hashOpaqueToken(result.token),
      expiresAt: result.expiresAt,
      createdIp: '127.0.0.1',
      userAgent: 'test-agent',
    });
  });
  it('xoay vòng, giữ family, IP/agent mới và DTO chỉ gồm trường được phép', async () => {
    const { service, repository, current, newId, user } = createRefreshFixture();
    const { refreshSession, ...data } = await service.refresh(RAW_TOKEN, {
      createdIp: '127.0.0.2',
      userAgent: 'refresh-agent',
    });
    expect(refreshResponseSchema.parse({ data })).toEqual({ data });
    expect(await verifyAccessToken(data.accessToken, JWT_CONFIG)).toEqual({
      id: user.id,
      role: user.role,
      cinemaId: null,
    });
    expect(repository.insert).toHaveBeenCalledWith(
      expect.objectContaining({
        familyId: current.familyId,
        tokenHash: hashOpaqueToken(refreshSession.token),
        createdIp: '127.0.0.2',
        userAgent: 'refresh-agent',
      }),
    );
    expect(repository.markReplaced).toHaveBeenCalledWith({
      id: current.id,
      replacedBy: newId,
      revokedAt: NOW,
    });
    expect(refreshSession.token).not.toBe(RAW_TOKEN);
  });
  it('ký claims vai trò và cinema mới nhất từ users', async () => {
    const cinemaId = '22222222-2222-4222-8222-222222222222';
    const { service } = createRefreshFixture({ user: { role: 'manager', cinemaId } });
    const result = await service.refresh(RAW_TOKEN);
    expect(await verifyAccessToken(result.accessToken, JWT_CONFIG)).toMatchObject({
      role: 'manager',
      cinemaId,
    });
    expect(result.user).toMatchObject({ role: 'manager', cinemaId });
  });
  it.each([undefined, null])('thiếu cookie %s trả UNAUTHENTICATED trước DB', async (token) => {
    const { service, repository } = createRefreshFixture();
    await expect(service.refresh(token)).rejects.toMatchObject({
      code: 'UNAUTHENTICATED',
      status: 401,
    });
    expect(repository.transaction).not.toHaveBeenCalled();
  });
  it.each(['', {}, 123])('token sai kiểu %s không truy vấn DB', async (token) => {
    const { service, repository } = createRefreshFixture();
    await expect(service.refresh(token)).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
      status: 401,
    });
    expect(repository.transaction).not.toHaveBeenCalled();
  });
  it('token không tồn tại', async () => {
    const { service, repository } = createRefreshFixture();
    repository.findByHash.mockResolvedValue(undefined);
    await expect(service.refresh(RAW_TOKEN)).rejects.toMatchObject({ code: 'INVALID_TOKEN' });
    expect(repository.insert).not.toHaveBeenCalled();
  });
  it('token biến mất khi chờ khóa', async () => {
    const { service, repository } = createRefreshFixture();
    repository.findByHashForUpdate.mockResolvedValue(undefined);
    await expect(service.refresh(RAW_TOKEN)).rejects.toMatchObject({ code: 'INVALID_TOKEN' });
  });
  it.each([NOW, new Date('2029-12-31T23:59:59Z')])('hết hạn ở %s', async (expiresAt) => {
    const { service, repository } = createRefreshFixture({ token: { expiresAt } });
    await expect(service.refresh(RAW_TOKEN)).rejects.toMatchObject({
      code: 'TOKEN_EXPIRED',
      status: 401,
    });
    expect(repository.insert).not.toHaveBeenCalled();
  });
  it('revoked được kiểm tra trước hết hạn; commit trước khi ném REFRESH_REUSED', async () => {
    const { service, repository, current } = createRefreshFixture({
      token: { revokedAt: NOW, expiresAt: NOW },
    });
    let committed = false;
    repository.transaction.mockImplementation(async (callback) => {
      const result = await callback(repository);
      committed = true;
      return result;
    });
    await expect(service.refresh(RAW_TOKEN)).rejects.toMatchObject({
      code: 'REFRESH_REUSED',
      status: 401,
    });
    expect(committed).toBe(true);
    expect(repository.revokeFamily).toHaveBeenCalledWith(current.familyId, NOW);
    expect(repository.insert).not.toHaveBeenCalled();
  });
  it.each([
    [{ status: 'locked' }, 'ACCOUNT_LOCKED'],
    [{ lockedUntil: new Date('2030-01-01T00:15:00Z') }, 'ACCOUNT_LOCKED'],
    [{ status: 'pending_verification' }, 'EMAIL_NOT_VERIFIED'],
    [{ emailVerifiedAt: null }, 'EMAIL_NOT_VERIFIED'],
  ])('chặn trạng thái user %j', async (user, code) => {
    const { service, repository } = createRefreshFixture({ user });
    await expect(service.refresh(RAW_TOKEN)).rejects.toMatchObject({ code, status: 403 });
    expect(repository.insert).not.toHaveBeenCalled();
    expect(repository.markReplaced).not.toHaveBeenCalled();
  });
  it('không cấp phiên cho user đã bị xóa', async () => {
    const { service, repository } = createRefreshFixture();
    repository.findUserForUpdate.mockResolvedValue(undefined);
    await expect(service.refresh(RAW_TOKEN)).rejects.toMatchObject({
      code: 'INVALID_TOKEN',
      status: 401,
    });
  });
  it('khóa tạm vừa hết hạn không ngăn refresh', async () => {
    const { service } = createRefreshFixture({ user: { lockedUntil: NOW } });
    await expect(service.refresh(RAW_TOKEN)).resolves.toHaveProperty('accessToken');
  });
  it('metadata tùy chọn được lưu NULL', async () => {
    const { service, repository } = createRefreshFixture();
    await service.refresh(RAW_TOKEN);
    expect(repository.insert).toHaveBeenCalledWith(
      expect.objectContaining({ createdIp: null, userAgent: null }),
    );
  });
  it.each(['insert', 'markReplaced', 'revokeFamily'])(
    'chuyển tiếp lỗi lưu trữ %s',
    async (method) => {
      const { service, repository } = createRefreshFixture({
        token: method === 'revokeFamily' ? { revokedAt: NOW } : {},
      });
      const error = new Error('test-only-storage-failure');
      repository[method].mockRejectedValue(error);
      await expect(service.refresh(RAW_TOKEN)).rejects.toBe(error);
    },
  );
});
