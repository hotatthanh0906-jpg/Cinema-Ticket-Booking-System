import { EMAIL_VERIFICATION_TTL_SECONDS } from '@cinema/shared/auth';
import { AppError } from '../../utils/app-error.js';
import { hashPassword, verifyPassword } from '../../utils/password.js';
import { signAccessToken } from '../../utils/access-token.js';
import { generateOpaqueToken, hashOpaqueToken } from '../../utils/opaque-token.js';

export function createAuthService({
  repository,
  sendEmailVerification,
  webBaseUrl,
  logger,
  jwtConfig,
  dummyPasswordHash,
  loginAttempts,
  createRefreshSession,

  now = () => new Date(),
}) {
  const verificationPageUrl = new URL('/verify-email', webBaseUrl);

  async function register(input, { requestId } = {}) {
    const existingUser = await repository.findUserByEmail(input.email);

    if (existingUser) {
      throw new AppError('EMAIL_TAKEN', 409, 'Email đã được sử dụng');
    }

    const passwordHash = await hashPassword(input.password);
    const token = generateOpaqueToken();

    const expiresAt = new Date(now().getTime() + EMAIL_VERIFICATION_TTL_SECONDS * 1000);

    const user = await repository.createUserWithVerificationToken({
      user: {
        email: input.email,
        passwordHash,
        fullName: input.fullName,
        phone: input.phone ?? null,
        role: 'customer',
        cinemaId: null,
        status: 'pending_verification',
      },
      verificationToken: {
        purpose: 'email_verification',
        tokenHash: hashOpaqueToken(token),
        expiresAt,
      },
    });

    const verifyUrl = new URL(verificationPageUrl);
    verifyUrl.searchParams.set('token', token);

    try {
      await sendEmailVerification(
        {
          to: user.email,
          fullName: user.fullName,
          verifyUrl: verifyUrl.toString(),
        },
        { requestId },
      );
    } catch {
      logger.warn(
        {
          requestId,
          event: 'email_verification_failed',
        },
        'Chưa gửi được email xác thực',
      );
    }

    return {
      id: user.id,
      email: user.email,
      fullName: user.fullName,
      role: user.role,
      cinemaId: user.cinemaId ?? null,
      status: user.status,
    };
  }

  async function verifyEmail({ token }) {
    const tokenHash = hashOpaqueToken(token);

    await repository.transaction(async (transactionRepository) => {
      const verificationToken = await transactionRepository.findUserTokenByHashForUpdate(tokenHash);

      if (
        !verificationToken ||
        verificationToken.purpose !== 'email_verification' ||
        verificationToken.usedAt != null
      ) {
        throw new AppError('INVALID_TOKEN', 401, 'Mã xác thực không hợp lệ');
      }

      const verifiedAt = now();
      const expiresAt = new Date(verificationToken.expiresAt);

      if (expiresAt.getTime() <= verifiedAt.getTime()) {
        throw new AppError('TOKEN_EXPIRED', 401, 'Mã xác thực đã hết hạn');
      }

      await transactionRepository.markEmailVerified({
        userId: verificationToken.userId,
        tokenId: verificationToken.id,
        verifiedAt,
      });
    });
  }

  async function resendVerification({ email }, { requestId } = {}) {
    const verification = await repository.transaction(async (transactionRepository) => {
      const user = await transactionRepository.findUserByEmailForUpdate(email);

      if (!user || user.status !== 'pending_verification' || user.emailVerifiedAt != null) {
        return null;
      }

      const token = generateOpaqueToken();
      const expiresAt = new Date(now().getTime() + EMAIL_VERIFICATION_TTL_SECONDS * 1000);

      await transactionRepository.createUserToken({
        userId: user.id,
        purpose: 'email_verification',
        tokenHash: hashOpaqueToken(token),
        expiresAt,
      });

      return { user, token };
    });

    if (!verification) {
      return;
    }

    const { user, token } = verification;
    const verifyUrl = new URL(verificationPageUrl);
    verifyUrl.searchParams.set('token', token);

    try {
      await sendEmailVerification(
        {
          to: user.email,
          fullName: user.fullName,
          verifyUrl: verifyUrl.toString(),
        },
        { requestId },
      );
    } catch {
      logger.warn(
        {
          requestId,
          event: 'email_verification_failed',
        },
        'Chưa gửi được email xác thực',
      );
    }
  }

  async function login({ email, password }, { requestId, ip, userAgent } = {}) {
    let user = await repository.findUserByEmail(email);

    const passwordHash = user ? user.passwordHash : dummyPasswordHash;

    const passwordMatches = await verifyPassword(password, passwordHash);

    const temporarilyLocked =
      user?.lockedUntil != null && new Date(user.lockedUntil).getTime() > now().getTime();
    const accountLocked = user?.status === 'locked' || temporarilyLocked;

    if (!user || !passwordMatches) {
      if (user && !accountLocked) {
        try {
          await loginAttempts.recordFailure(user.id, { requestId });
        } catch (error) {
          // A newly triggered lock must not reveal the account to a wrong password.
          // Storage failures and other application errors still reach the error handler.
          if (!(
            error instanceof AppError &&
            error.code === 'ACCOUNT_LOCKED' &&
            error.status === 403
          )) {
            throw error;
          }
        }
      }

      throw new AppError('INVALID_CREDENTIALS', 401, 'Email hoặc mật khẩu không đúng');
    }

    if (accountLocked) {
      throw new AppError('ACCOUNT_LOCKED', 403, 'Tài khoản đang bị khóa');
    }

    const latestUser = await loginAttempts.recordSuccess(user.id, { requestId });
    if (latestUser) {
      if (latestUser.passwordHash !== passwordHash) {
        throw new AppError('INVALID_CREDENTIALS', 401, 'Email hoặc mật khẩu không đúng');
      }
      user = latestUser;
    }

    if (user.status !== 'active' || user.emailVerifiedAt == null) {
      throw new AppError('EMAIL_NOT_VERIFIED', 403, 'Vui lòng xác thực email trước khi đăng nhập');
    }

    const accessToken = await signAccessToken(user, jwtConfig);

    const sessionInput = {
      userId: user.id,
      createdIp: ip,
      userAgent,
      requestId,
    };
    // Real task 1.4 hooks return the fresh account. The credential guard is
    // rechecked under the session's user lock if reset races after recordSuccess.
    // Older task 1.2 test doubles may still return undefined.
    const refreshSession = latestUser
      ? await createRefreshSession(sessionInput, { expectedPasswordHash: passwordHash })
      : await createRefreshSession(sessionInput);

    return {
      accessToken,
      expiresIn: jwtConfig.accessTokenTtlSeconds,
      user: {
        id: user.id,
        email: user.email,
        fullName: user.fullName,
        role: user.role,
        cinemaId: user.cinemaId ?? null,
      },
      refreshSession,
    };
  }

  return { register, verifyEmail, resendVerification, login };
}
