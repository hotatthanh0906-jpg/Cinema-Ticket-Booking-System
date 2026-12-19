export function createAuthController({ authService, setRefreshCookie }) {
  async function register(req, res) {
    res.set('Cache-Control', 'no-store');

    const user = await authService.register(
      res.locals.validated.body,
      { requestId: req.id },
    );

    return res
      .location(`/api/v1/users/${user.id}`)
      .status(201)
      .json({ data: user });
  }

  async function verifyEmail(_req, res) {
    res.set('Cache-Control', 'no-store');

    await authService.verifyEmail(res.locals.validated.body);

    return res.status(204).end();
  }

  async function resendVerification(req, res) {
    res.set('Cache-Control', 'no-store');

    await authService.resendVerification(
      res.locals.validated.body,
      { requestId: req.id },
    );

    return res.status(204).end();
  }

  async function login(req, res) {
    res.set('Cache-Control', 'no-store');

    if (typeof setRefreshCookie !== 'function') {
      throw new Error('Chưa cấu hình hàm đặt refresh cookie');
    }

    const {
      accessToken,
      expiresIn,
      user,
      refreshSession,
    } = await authService.login(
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

  return { register, verifyEmail, resendVerification, login };
}