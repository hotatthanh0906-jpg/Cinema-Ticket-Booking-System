import crypto from 'node:crypto';
import { AppError } from '../../utils/app-error.js';

export function toPaymentDto(row) {
  return {
    paymentId: row.id,
    bookingId: row.bookingId,
    amount: row.amount,
    currency: row.currency,
    status: row.status,
    failureReason: row.failureReason ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function createPaymentService({ repository, onOutboxCreated } = {}) {
  return {
    async createPayment({ bookingId, amount, currency = 'VND' }) {
      const created = await repository.create({ bookingId, amount, currency });
      return toPaymentDto(created);
    },

    async getPaymentById(id) {
      const payment = await repository.findById(id);
      if (!payment) {
        throw new AppError('NOT_FOUND', 404, 'Không tìm thấy giao dịch thanh toán');
      }
      return toPaymentDto(payment);
    },

    async simulatePayment(id, { outcome, failureReason }) {
      const targetStatus = outcome === 'success' ? 'succeeded' : 'failed';
      const eventType = outcome === 'success' ? 'payment.succeeded' : 'payment.failed';
      const normalizedReason =
        outcome === 'failed' ? failureReason || 'Thanh toán giả lập thất bại' : null;

      const result = await repository.simulateWithOutbox({
        id,
        status: targetStatus,
        failureReason: normalizedReason,
        buildEvent: (payment) => ({
          eventId: crypto.randomUUID(),
          type: eventType,
          paymentId: payment.id,
          bookingId: payment.bookingId,
          amount: payment.amount,
          currency: payment.currency,
          occurredAt: new Date().toISOString(),
        }),
      });

      if (result.outcome === 'not_found') {
        throw new AppError('NOT_FOUND', 404, 'Không tìm thấy giao dịch thanh toán');
      }
      if (result.outcome === 'invalid_state') {
        throw new AppError(
          'INVALID_STATE',
          409,
          'Chỉ có thể mô phỏng giao dịch đang ở trạng thái pending',
        );
      }

      if (onOutboxCreated && result.event) {
        await onOutboxCreated(result.event);
      }

      return toPaymentDto(result.payment);
    },

    async refundPayment(id, { amount }) {
      const result = await repository.refundWithOutbox({
        id,
        amount,
        buildEvent: (payment, refund) => ({
          eventId: crypto.randomUUID(),
          type: 'payment.refunded',
          paymentId: payment.id,
          bookingId: payment.bookingId,
          amount: refund.amount,
          currency: payment.currency,
          occurredAt: new Date().toISOString(),
        }),
      });

      if (result.outcome === 'not_found') {
        throw new AppError('NOT_FOUND', 404, 'Không tìm thấy giao dịch thanh toán');
      }
      if (result.outcome === 'invalid_state') {
        throw new AppError(
          'INVALID_STATE',
          409,
          'Chỉ có thể hoàn tiền cho giao dịch đã thanh toán thành công',
        );
      }
      if (result.outcome === 'amount_exceeded') {
        throw new AppError(
          'VALIDATION_ERROR',
          422,
          'Số tiền hoàn không được vượt quá số tiền giao dịch',
          [{ field: 'amount', message: 'Số tiền hoàn vượt quá số tiền gốc' }],
        );
      }

      if (onOutboxCreated && result.event) {
        await onOutboxCreated(result.event);
      }

      return {
        ...toPaymentDto(result.payment),
        refundId: result.refund.id,
        refundAmount: result.refund.amount,
      };
    },
  };
}
