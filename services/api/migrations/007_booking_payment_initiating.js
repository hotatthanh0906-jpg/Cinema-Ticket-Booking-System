/**
 * Migration 007: Hỗ trợ trạng thái `initiating` và chống tạo trùng giao dịch thanh toán đang mở.
 *
 * - Trước khi tạo partial unique index, chuyển các dòng `pending` trùng cũ sang `failed`
 *   (giữ lại dòng mới nhất theo `created_at DESC, id DESC`).
 * - Cho phép `payment_id` NULL chỉ khi `status IN ('initiating', 'failed')`
 *   (lần thử bị lỗi trước khi nhận `paymentId` từ Payment cũng có thể chưa có `payment_id`).
 * - Partial unique index `uq_booking_payments_open` trên `(booking_id)` với
 *   `WHERE status IN ('initiating', 'pending')`.
 */
export async function up(knex) {
  await knex.raw(`
    WITH ranked AS (
      SELECT id,
             ROW_NUMBER() OVER (
               PARTITION BY booking_id
               ORDER BY created_at DESC, id DESC
             ) AS rn
      FROM booking_payments
      WHERE status = 'pending'
    )
    UPDATE booking_payments bp
    SET status = 'failed', updated_at = now()
    FROM ranked r
    WHERE bp.id = r.id AND r.rn > 1
  `);

  await knex.raw(
    'ALTER TABLE booking_payments DROP CONSTRAINT IF EXISTS booking_payments_status_check',
  );
  await knex.raw(
    `ALTER TABLE booking_payments
     ADD CONSTRAINT booking_payments_status_check
     CHECK (status IN ('initiating', 'pending', 'succeeded', 'failed', 'refunded'))`,
  );

  await knex.raw('ALTER TABLE booking_payments ALTER COLUMN payment_id DROP NOT NULL');
  await knex.raw(
    `ALTER TABLE booking_payments
     ADD CONSTRAINT booking_payments_payment_id_check
     CHECK (status IN ('initiating', 'failed') OR payment_id IS NOT NULL)`,
  );

  await knex.raw(
    `CREATE UNIQUE INDEX uq_booking_payments_open
     ON booking_payments (booking_id)
     WHERE status IN ('initiating', 'pending')`,
  );
}

export async function down(knex) {
  await knex.raw('DROP INDEX IF EXISTS uq_booking_payments_open');
  await knex.raw(
    'ALTER TABLE booking_payments DROP CONSTRAINT IF EXISTS booking_payments_payment_id_check',
  );

  await knex.raw(
    "DELETE FROM booking_payments WHERE status IN ('initiating', 'failed') AND payment_id IS NULL",
  );
  await knex.raw("UPDATE booking_payments SET status = 'failed' WHERE status = 'initiating'");

  await knex.raw('ALTER TABLE booking_payments ALTER COLUMN payment_id SET NOT NULL');
  await knex.raw(
    'ALTER TABLE booking_payments DROP CONSTRAINT IF EXISTS booking_payments_status_check',
  );
  await knex.raw(
    `ALTER TABLE booking_payments
     ADD CONSTRAINT booking_payments_status_check
     CHECK (status IN ('pending', 'succeeded', 'failed', 'refunded'))`,
  );
}
