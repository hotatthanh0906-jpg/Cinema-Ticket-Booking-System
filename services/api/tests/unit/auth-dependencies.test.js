import { describe, expect, it, vi } from 'vitest';
import { createAuthDependencies } from '../../src/create-auth-dependencies.js';
import { JWT_CONFIG } from '../helpers/refresh-fixture.js';

const options = () => ({
  db: vi.fn(),
  jwtConfig: JWT_CONFIG,
  refreshConfig: {
    refreshTokenTtlDays: 7,
    cookieSecure: false,
    allowedOrigins: ['https://cinema.example.test'],
  },
  webBaseUrl: 'https://cinema.example.test',
  notificationClient: { sendEmailVerification: vi.fn(), sendPasswordReset: vi.fn() },
});

describe('auth startup configuration', () => {
  it.each([null, 'not-a-url', 'javascript:alert(1)', 'https://test_user:fake@example.test'])(
    'rejects invalid WEB_BASE_URL %j without accessing the database',
    async (webBaseUrl) => {
      const input = { ...options(), webBaseUrl };
      await expect(createAuthDependencies(input)).rejects.toThrow(
        'Cấu hình auth không hợp lệ: WEB_BASE_URL',
      );
      expect(input.db).not.toHaveBeenCalled();
    },
  );
  it.each([{}, { sendEmailVerification: async () => {} }])(
    'requires both Notification callbacks',
    async (notificationClient) => {
      const input = { ...options(), notificationClient };
      await expect(createAuthDependencies(input)).rejects.toThrow(
        'Chưa cấu hình Notification client cho auth',
      );
      expect(input.db).not.toHaveBeenCalled();
    },
  );
});
