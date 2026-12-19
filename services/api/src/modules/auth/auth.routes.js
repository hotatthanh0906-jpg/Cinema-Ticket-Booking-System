import { Router } from 'express';
import { validate } from '../../middlewares/validate.js';
import { createAuthController } from './auth.controller.js';
import {
  registerSchema,
  verifyEmailSchema,
  resendVerificationSchema,
  loginSchema,
} from './schema.js';

export function createAuthRouter({ authService, setRefreshCookie }) {
  const router = Router();

  const controller = createAuthController({
    authService,
    setRefreshCookie,
  });

  router.post(
    '/register',
    validate(registerSchema),
    controller.register,
  );

  router.post(
    '/verify-email',
    validate(verifyEmailSchema),
    controller.verifyEmail,
  );

  router.post(
    '/resend-verification',
    validate(resendVerificationSchema),
    controller.resendVerification,
  );

  router.post(
    '/login',
    validate(loginSchema),
    controller.login,
  );

  return router;
}