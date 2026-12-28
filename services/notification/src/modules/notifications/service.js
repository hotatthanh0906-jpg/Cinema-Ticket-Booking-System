import { createMailer } from './mailer.js';
import { generateTicketQrPng } from './qr.js';
import {
  buildBookingCancellationEmail,
  buildBookingConfirmationEmail,
  buildEmailVerificationEmail,
  buildPasswordResetEmail,
} from './templates.js';

export function createNotificationService({
  mailer = createMailer(),
  generateQr = generateTicketQrPng,
  logger,
} = {}) {
  function dispatchAsync(taskName, meta, fn) {
    void Promise.resolve()
      .then(fn)
      .catch((err) => {
        logger?.error({ err: err?.message, taskName, ...meta }, 'Async email delivery failed');
      });
  }

  return {
    sendEmailVerification({ to, fullName, verifyUrl }, { requestId } = {}) {
      const email = buildEmailVerificationEmail({ fullName, verifyUrl });
      dispatchAsync('email-verification', { requestId }, () => mailer.sendMail({ to, ...email }));
      return { queued: true };
    },

    sendPasswordReset({ to, fullName, resetUrl }, { requestId } = {}) {
      const email = buildPasswordResetEmail({ fullName, resetUrl });
      dispatchAsync('password-reset', { requestId }, () => mailer.sendMail({ to, ...email }));
      return { queued: true };
    },

    sendBookingConfirmation({ to, booking, tickets }, { requestId } = {}) {
      dispatchAsync('booking-confirmation', { requestId, bookingCode: booking.code }, async () => {
        const ticketsWithQr = await Promise.all(
          tickets.map(async (ticket) => ({
            ...ticket,
            qrBuffer: await generateQr(ticket.ticketCode),
          })),
        );
        const email = buildBookingConfirmationEmail({ booking, ticketsWithQr });
        await mailer.sendMail({ to, ...email });
      });
      return { queued: true };
    },

    sendBookingCancellation({ to, booking }, { requestId } = {}) {
      const email = buildBookingCancellationEmail({ booking });
      dispatchAsync('booking-cancellation', { requestId, bookingCode: booking.code }, () =>
        mailer.sendMail({ to, ...email }),
      );
      return { queued: true };
    },
  };
}
