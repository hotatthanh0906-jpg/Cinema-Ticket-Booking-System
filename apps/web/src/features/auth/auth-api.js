import { apiFetch } from '@/lib/api';

export const authApi = {
  login: (input) => apiFetch('/auth/login', { method: 'POST', json: input }),
  register: (input) => apiFetch('/auth/register', { method: 'POST', json: input }),
  verifyEmail: (token) => apiFetch('/auth/verify-email', { method: 'POST', json: { token } }),
  resendVerification: (input) =>
    apiFetch('/auth/resend-verification', { method: 'POST', json: input }),
  forgotPassword: (input) => apiFetch('/auth/forgot-password', { method: 'POST', json: input }),
  resetPassword: ({ token, newPassword }) =>
    apiFetch('/auth/reset-password', { method: 'POST', json: { token, newPassword } }),
  changePassword: ({ currentPassword, newPassword }) =>
    apiFetch('/auth/change-password', { method: 'POST', json: { currentPassword, newPassword } }),
  logout: () => apiFetch('/auth/logout', { method: 'POST' }),
};
