import { AppError } from '../../utils/app-error.js';

export function createAuthController({
  authService,
  setRefreshCookie,
  clearRefreshCookie,
  refreshService,
  passwordService,
}) {
  async function register(req, res) {
    res.set('Cache-Control', 'no-store');

    const user = await authService.register(res.locals.validated.body, { requestId: req.id });

    return res.location(`/api/v1/users/${user.id}`).status(201).json({ data: user });
  }

  async function verifyEmail(_req, res) {
    res.set('Cache-Control', 'no-store');

    await authService.verifyEmail(res.locals.validated.body);

    return res.status(204).end();
  }

  async function resendVerification(req, res) {
    res.set('Cache-Control', 'no-store');

    await authService.resendVerification(res.locals.validated.body, { requestId: req.id });

    return res.status(204).end();
  }

  async function login(req, res) {
    res.set('Cache-Control', 'no-store');

    if (typeof setRefreshCookie !== 'function') {
      throw new Error('Chưa cấu hình hàm đặt refresh cookie');
    }

    const { accessToken, expiresIn, user, refreshSession } = await authService.login(
      res.locals.validated.body,
      {
        requestId: req.id,
        ip: req.ip,
        userAgent: req.get('User-Agent'),
      },
    );

    await setRefreshCookie(res, refreshSession);

    return res.status(200).json({
      data: { accessToken, expiresIn, user },
    });
  }

  async function refresh(req, res) {
    if (typeof setRefreshCookie !== 'function' || typeof clearRefreshCookie !== 'function') {
      throw new Error('Chưa cấu hình hàm quản lý refresh cookie');
    }
    let result;
    try {
      result = await refreshService.refresh(req.cookies?.refresh_token, {
        requestId: req.id,
        createdIp: req.ip,
        userAgent: req.get('User-Agent'),
      });
    } catch (error) {
      if (
        error instanceof AppError &&
        (error.status === 401 || ['ACCOUNT_LOCKED', 'EMAIL_NOT_VERIFIED'].includes(error.code))
      ) {
        await clearRefreshCookie(res);
      }
      throw error;
    }
    const { accessToken, expiresIn, user, refreshSession } = result;
    await setRefreshCookie(res, refreshSession);
    return res.status(200).json({ data: { accessToken, expiresIn, user } });
  }

  function assertClearCookie() {
    if (typeof clearRefreshCookie !== 'function')
      throw new Error('Chưa cấu hình hàm xóa refresh cookie');
  }
  async function forgotPassword(req, res) {
    await passwordService.forgotPassword(res.locals.validated.body, { requestId: req.id });
    return res.status(204).end();
  }
  async function resetPassword(_req, res) {
    assertClearCookie();
    await passwordService.resetPassword(res.locals.validated.body);
    await clearRefreshCookie(res);
    return res.status(204).end();
  }
  async function changePassword(req, res) {
    assertClearCookie();
    await passwordService.changePassword(req.user.id, res.locals.validated.body);
    await clearRefreshCookie(res);
    return res.status(204).end();
  }
  async function logout(req, res) {
    assertClearCookie();
    await passwordService.logout(req.cookies?.refresh_token);
    await clearRefreshCookie(res);
    return res.status(204).end();
  }

  return {
    register,
    verifyEmail,
    resendVerification,
    login,
    refresh,
    forgotPassword,
    resetPassword,
    changePassword,
    logout,
  };
}
