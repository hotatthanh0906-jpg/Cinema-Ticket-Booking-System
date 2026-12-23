export function createRefreshCookie({ cookieSecure }) {
  const options = {
    httpOnly: true,
    secure: cookieSecure,
    sameSite: 'strict',
    path: '/api/v1/auth',
  };
  return {
    setRefreshCookie(res, { token, expiresAt }) {
      res.cookie('refresh_token', token, { ...options, expires: expiresAt });
    },
    clearRefreshCookie(res) {
      res.clearCookie('refresh_token', options);
    },
  };
}
