import { db as defaultDb } from '../../db.js';

export function createWebhookRepository(db = defaultDb) {
  return {
    /**
     * Lưu event_id chống xử lý lặp (idempotent).
     * Trả về true nếu sự kiện mới, false nếu event_id đã tồn tại.
     */
    async recordEventIfNew({ eventId, type }) {
      const inserted = await db('webhook_events')
        .insert({ eventId, type })
        .onConflict('eventId')
        .ignore()
        .returning('eventId');

      return inserted.length > 0;
    },
  };
}
