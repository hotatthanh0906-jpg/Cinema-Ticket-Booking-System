import { Router } from 'express';
import { validate } from '../../middlewares/validate.js';
import {
  bookingCancellationSchema,
  bookingConfirmationSchema,
  emailVerificationSchema,
  passwordResetSchema,
} from './schema.js';

export function createNotificationRoutes(controller) {
  const router = Router();

  router.post(
    '/notifications/email-verification',
    validate(emailVerificationSchema),
    controller.sendEmailVerification,
  );
  router.post(
    '/notifications/password-reset',
    validate(passwordResetSchema),
    controller.sendPasswordReset,
  );
  router.post(
    '/notifications/booking-confirmation',
    validate(bookingConfirmationSchema),
    controller.sendBookingConfirmation,
  );
  router.post(
    '/notifications/booking-cancellation',
    validate(bookingCancellationSchema),
    controller.sendBookingCancellation,
  );

  return router;
}
