export function createNotificationController(notificationService) {
  return {
    sendEmailVerification(req, res, next) {
      try {
        const data = notificationService.sendEmailVerification(res.locals.validated.body, {
          requestId: req.id,
        });
        return res.status(202).json({ data });
      } catch (err) {
        return next(err);
      }
    },

    sendPasswordReset(req, res, next) {
      try {
        const data = notificationService.sendPasswordReset(res.locals.validated.body, {
          requestId: req.id,
        });
        return res.status(202).json({ data });
      } catch (err) {
        return next(err);
      }
    },

    sendBookingConfirmation(req, res, next) {
      try {
        const data = notificationService.sendBookingConfirmation(res.locals.validated.body, {
          requestId: req.id,
        });
        return res.status(202).json({ data });
      } catch (err) {
        return next(err);
      }
    },

    sendBookingCancellation(req, res, next) {
      try {
        const data = notificationService.sendBookingCancellation(res.locals.validated.body, {
          requestId: req.id,
        });
        return res.status(202).json({ data });
      } catch (err) {
        return next(err);
      }
    },
  };
}
