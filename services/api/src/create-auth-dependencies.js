import { loadJwtConfig } from './config/jwt-config.js';
import { loadRefreshConfig } from './config/refresh-config.js';
import { notificationClient as defaultNotificationClient } from './integrations/notification-client.js';
import { createAuthenticate } from './middlewares/authenticate.js';
import { createAuthorizationRepository } from './modules/auth/authorization.repository.js';
import { createAuthRepository } from './modules/auth/auth.repository.js';
import { createAuthService } from './modules/auth/auth.service.js';
import { createLoginAttemptsService } from './modules/auth/login-attempts.service.js';
import { createPasswordRepository } from './modules/auth/password.repository.js';
import { createPasswordService } from './modules/auth/password.service.js';
import { createRefreshTokenRepository } from './modules/auth/refresh-token.repository.js';
import { createRefreshTokenService } from './modules/auth/refresh-token.service.js';
import { generateOpaqueToken } from './utils/opaque-token.js';
import { createLogger } from './utils/logger.js';
import { hashPassword } from './utils/password.js';
import { createRefreshCookie } from './utils/refresh-cookie.js';

/** Build the real auth services once at startup, including the bcrypt dummy hash. */
export async function createAuthDependencies({
  db,
  logger = createLogger({ level: process.env.LOG_LEVEL || 'info' }),
  jwtConfig = loadJwtConfig(),
  refreshConfig = loadRefreshConfig(),
  webBaseUrl = process.env.WEB_BASE_URL,
  notificationClient = defaultNotificationClient,
  now,
}) {
  try {
    const url = new URL(webBaseUrl);
    if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password)
      throw new Error();
  } catch {
    throw new Error('Cấu hình auth không hợp lệ: WEB_BASE_URL');
  }
  if (
    typeof notificationClient?.sendEmailVerification !== 'function' ||
    typeof notificationClient?.sendPasswordReset !== 'function'
  ) {
    throw new Error('Chưa cấu hình Notification client cho auth');
  }
  const clock = now ? { now } : {};
  const passwordRepository = createPasswordRepository(db);
  const loginAttempts = createLoginAttemptsService({ repository: passwordRepository, ...clock });
  const refreshService = createRefreshTokenService({
    repository: createRefreshTokenRepository(db),
    jwtConfig,
    refreshTokenTtlDays: refreshConfig.refreshTokenTtlDays,
    ...clock,
  });
  // The client takes one object; auth services pass metadata as their second argument.
  const sendEmailVerification = (input, { requestId } = {}) =>
    notificationClient.sendEmailVerification({ ...input, requestId });
  const sendPasswordReset = (input, { requestId } = {}) =>
    notificationClient.sendPasswordReset({ ...input, requestId });

  const authService = createAuthService({
    repository: createAuthRepository(db),
    sendEmailVerification,
    webBaseUrl,
    logger,
    jwtConfig,
    dummyPasswordHash: await hashPassword(generateOpaqueToken()),
    loginAttempts,
    createRefreshSession: refreshService.createRefreshSession,
    ...clock,
  });
  const passwordService = createPasswordService({
    repository: passwordRepository,
    sendPasswordReset,
    webBaseUrl,
    logger,
    ...clock,
  });

  return {
    authService,
    refreshService,
    passwordService,
    ...createRefreshCookie(refreshConfig),
    allowedOrigins: refreshConfig.allowedOrigins,
    // Only change-password may recover a temporary lock; the general guard stays strict.
    authenticate: createAuthenticate({
      jwtConfig,
      repository: createAuthorizationRepository(db),
      allowTemporaryLock: true,
      ...clock,
    }),
  };
}
