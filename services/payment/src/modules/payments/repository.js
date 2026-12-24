import { db as defaultDb } from '../../db.js';

export function createPaymentRepository(db = defaultDb) {
  return {
    async create({ bookingId, amount, currency }) {
      const [row] = await db('payments')
        .insert({
          bookingId,
          amount,
          currency,
          status: 'pending',
        })
        .returning('*');

      return row;
    },

    async findById(id) {
      return db('payments').where({ id }).first();
    },

    async simulateWithOutbox({ id, status, failureReason, buildEvent }) {
      return db.transaction(async (trx) => {
        const [updated] = await trx('payments')
          .where({ id, status: 'pending' })
          .update({
            status,
            failureReason: failureReason ?? null,
            updatedAt: trx.fn.now(),
          })
          .returning('*');

        if (!updated) {
          const existing = await trx('payments').where({ id }).first();
          if (!existing) {
            return { outcome: 'not_found' };
          }
          return { outcome: 'invalid_state', payment: existing };
        }

        const event = buildEvent(updated);
        await trx('webhook_outbox').insert({
          eventId: event.eventId,
          type: event.type,
          payload: JSON.stringify(event),
        });

        return { outcome: 'updated', payment: updated, event };
      });
    },

    async refundWithOutbox({ id, amount, buildEvent }) {
      return db.transaction(async (trx) => {
        const [updated] = await trx('payments')
          .where({ id, status: 'succeeded' })
          .andWhere('amount', '>=', amount)
          .update({
            status: 'refunded',
            updatedAt: trx.fn.now(),
          })
          .returning('*');

        if (!updated) {
          const existing = await trx('payments').where({ id }).first();
          if (!existing) {
            return { outcome: 'not_found' };
          }
          if (existing.status !== 'succeeded') {
            return { outcome: 'invalid_state', payment: existing };
          }
          return { outcome: 'amount_exceeded', payment: existing };
        }

        const [refund] = await trx('refunds')
          .insert({
            paymentId: id,
            amount,
            status: 'succeeded',
          })
          .returning('*');

        const event = buildEvent(updated, refund);
        await trx('webhook_outbox').insert({
          eventId: event.eventId,
          type: event.type,
          payload: JSON.stringify(event),
        });

        return { outcome: 'refunded', payment: updated, refund, event };
      });
    },
  };
}
