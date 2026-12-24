import { randomUUID } from 'node:crypto';
import { vi } from 'vitest';
import { loadJwtConfig } from '../../src/config/jwt-config.js';
import { createRefreshTokenService } from '../../src/modules/auth/refresh-token.service.js';
import { hashOpaqueToken } from '../../src/utils/opaque-token.js';

export const NOW = new Date('2030-01-01T00:00:00Z');
export const RAW_TOKEN = 'test-only-refresh-token';
export const ORIGIN = 'https://cinema.example.test';
export const JWT_CONFIG = loadJwtConfig({
  JWT_SECRET: 'test-only-' + 'x'.repeat(22),
  JWT_ISSUER: 'cinema-core',
  JWT_AUDIENCE: 'cinema-web',
  ACCESS_TOKEN_TTL_SECONDS: '900',
});

export function createRefreshFixture({ user: userOverrides, token: tokenOverrides } = {}) {
  const user = {
    id: randomUUID(),
    email: 'an@example.test',
    fullName: 'Nguyễn Văn An',
    role: 'customer',
    cinemaId: null,
    status: 'active',
    emailVerifiedAt: new Date('2029-12-01T00:00:00Z'),
    lockedUntil: null,
    passwordHash: 'test-only-hash',
    ...userOverrides,
  };
  const current = {
    id: randomUUID(),
    userId: user.id,
    familyId: randomUUID(),
    tokenHash: hashOpaqueToken(RAW_TOKEN),
    expiresAt: new Date('2030-01-02T00:00:00Z'),
    revokedAt: null,
    replacedBy: null,
    ...tokenOverrides,
  };
  const newId = randomUUID();
  const repository = {
    transaction: vi.fn(),
    findByHash: vi.fn().mockResolvedValue(current),
    findByHashForUpdate: vi.fn().mockResolvedValue(current),
    findUserForUpdate: vi.fn().mockResolvedValue(user),
    insert: vi.fn().mockResolvedValue({ id: newId }),
    markReplaced: vi.fn().mockResolvedValue(undefined),
    revokeFamily: vi.fn().mockResolvedValue(2),
  };
  repository.transaction.mockImplementation((callback) => callback(repository));
  const service = createRefreshTokenService({
    repository,
    jwtConfig: JWT_CONFIG,
    refreshTokenTtlDays: 7,
    now: () => NOW,
  });
  return { user, current, newId, repository, service };
}
