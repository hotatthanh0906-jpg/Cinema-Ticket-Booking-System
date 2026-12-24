import { paymentWebhookPayloadSchema, verifyWebhookSignature } from '@cinema/shared/webhooks';
import { AppError } from '../../utils/app-error.js';

const defaultBookingServiceStub = {
  async confirmPayment() {},
  async markPaymentFailed() {},
  async markRefunded() {},
};

export function createPaymentWebhookController({
  webhookRepository,
  bookingService = defaultBookingServiceStub,
  getSecret = () => process.env.WEBHOOK_HMAC_SECRET || '',
  nowSeconds = () => Math.floor(Date.now() / 1000),
} = {}) {
  return {
    async handle(req, res, next) {
      try {
        const rawBody = Buffer.isBuffer(req.body)
          ? req.body
          : Buffer.from(typeof req.body === 'string' ? req.body : JSON.stringify(req.body ?? {}));

        const verification = verifyWebhookSignature({
          rawBody,
          timestampHeader: req.header('X-Webhook-Timestamp'),
          signatureHeader: req.header('X-Webhook-Signature'),
          secret: getSecret(),
          nowSeconds: nowSeconds(),
        });

        if (!verification.valid) {
          throw new AppError(
            'INVALID_SIGNATURE',
            401,
            'Chữ ký webhook không hợp lệ hoặc đã hết hạn',
          );
        }

        let parsedBody;
        try {
          parsedBody = JSON.parse(rawBody.toString('utf8'));
        } catch {
          throw new AppError('BAD_REQUEST', 400, 'JSON webhook không đúng cú pháp');
        }

        const validation = paymentWebhookPayloadSchema.safeParse(parsedBody);
        if (!validation.success) {
          const details = validation.error.issues.map((issue) => ({
            field: issue.path.join('.'),
            message: issue.message,
          }));
          throw new AppError('VALIDATION_ERROR', 422, 'Payload webhook không hợp lệ', details);
        }

        const payload = validation.data;
        const headerEventId = req.header('X-Webhook-Id');
        if (headerEventId && headerEventId.trim() !== payload.eventId) {
          throw new AppError('VALIDATION_ERROR', 422, 'X-Webhook-Id không khớp với eventId', [
            { field: 'eventId', message: 'eventId phải trùng với header X-Webhook-Id' },
          ]);
        }

        const isNew = await webhookRepository.recordEventIfNew({
          eventId: payload.eventId,
          type: payload.type,
        });

        if (!isNew) {
          req.log?.info({ eventId: payload.eventId }, 'Duplicate payment webhook ignored');
          return res.status(200).json({ data: { received: true, duplicate: true } });
        }

        if (payload.type === 'payment.succeeded') {
          await bookingService.confirmPayment({
            bookingId: payload.bookingId,
            paymentId: payload.paymentId,
            amount: payload.amount,
          });
        } else if (payload.type === 'payment.failed') {
          await bookingService.markPaymentFailed({
            bookingId: payload.bookingId,
            paymentId: payload.paymentId,
          });
        } else if (payload.type === 'payment.refunded') {
          await bookingService.markRefunded({
            bookingId: payload.bookingId,
            paymentId: payload.paymentId,
          });
        }

        return res.status(200).json({ data: { received: true, duplicate: false } });
      } catch (err) {
        return next(err);
      }
    },
  };
}
