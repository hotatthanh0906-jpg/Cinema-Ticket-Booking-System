import { Router } from 'express';
import cookieParser from 'cookie-parser';
import { authenticatedUserSchema } from '@cinema/shared/auth';
import { AppError } from '../../utils/app-error.js';
import { validate } from '../../middlewares/validate.js';
import { createVerifyOrigin } from '../../middlewares/verify-origin.js';
import {
  createForgotPasswordRateLimit,
  createLoginRateLimit,
} from '../../middlewares/rate-limit.js';
import { createAuthController } from './auth.controller.js';
import {
  registerSchema,
  verifyEmailSchema,
  resendVerificationSchema,
  loginSchema,
  refreshSchema,
  forgotPasswordSchema,
  resetPasswordSchema,
  changePasswordSchema,
  logoutSchema,
} from './schema.js';

export function createAuthRouter({
  authService,
  setRefreshCookie,
  clearRefreshCookie,
  refreshService,
  allowedOrigins = [],
  passwordService,
  authenticate,
}) {
  const router = Router();
  router.use(cookieParser());
  router.use((_req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  const controller = createAuthController({
    authService,
    setRefreshCookie,
    clearRefreshCookie,
    refreshService,
    passwordService,
  });

  router.post('/register', validate(registerSchema), controller.register);

  router.post('/verify-email', validate(verifyEmailSchema), controller.verifyEmail);

  router.post(
    '/resend-verification',
    validate(resendVerificationSchema),
    controller.resendVerification,
  );

  router.post('/login', createLoginRateLimit(), validate(loginSchema), controller.login);

  router.post(
    '/forgot-password',
    createForgotPasswordRateLimit(),
    validate(forgotPasswordSchema),
    controller.forgotPassword,
  );
  router.post('/reset-password', validate(resetPasswordSchema), controller.resetPassword);
  router.post(
    '/logout',
    createVerifyOrigin(allowedOrigins),
    validate(logoutSchema),
    controller.logout,
  );
  router.post(
    '/change-password',
    (req, res, next) => {
      if (typeof authenticate !== 'function')
        return next(new Error('Chưa cấu hình middleware authenticate'));
      return authenticate(req, res, next);
    },
    (req, _res, next) => {
      const actor = authenticatedUserSchema.safeParse(req.user);
      if (!actor.success) return next(new AppError('UNAUTHENTICATED', 401, 'Vui lòng đăng nhập'));
      req.user = actor.data;
      return next();
    },
    validate(changePasswordSchema),
    controller.changePassword,
  );

  router.post(
    '/refresh',
    (_req, res, next) => {
      res.set('Cache-Control', 'no-store');
      next();
    },
    createVerifyOrigin(allowedOrigins),
    validate(refreshSchema),
    controller.refresh,
  );

  return router;
}
