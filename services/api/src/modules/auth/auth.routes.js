import { Router } from 'express';
import cookieParser from 'cookie-parser';
import { validate } from '../../middlewares/validate.js';
import { createVerifyOrigin } from '../../middlewares/verify-origin.js';
import { createAuthController } from './auth.controller.js';
import {
  registerSchema,
  verifyEmailSchema,
  resendVerificationSchema,
  loginSchema,
  refreshSchema,
} from './schema.js';

export function createAuthRouter({
  authService,
  setRefreshCookie,
  clearRefreshCookie,
  refreshService,
  allowedOrigins = [],
}) {
  const router = Router();
  router.use(cookieParser());

  const controller = createAuthController({
    authService,
    setRefreshCookie,
    clearRefreshCookie,
    refreshService,
  });

  router.post('/register', validate(registerSchema), controller.register);

  router.post('/verify-email', validate(verifyEmailSchema), controller.verifyEmail);

  router.post(
    '/resend-verification',
    validate(resendVerificationSchema),
    controller.resendVerification,
  );

  router.post('/login', validate(loginSchema), controller.login);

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
