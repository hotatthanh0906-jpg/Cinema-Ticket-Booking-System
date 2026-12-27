/**
 * Migration 008: Lưu số tiền phải hoàn (`refund_due_amount`) trên bảng `bookings`
 * để job `retryPendingRefunds` thử lại việc hoàn tiền cho `confirmed_payment_id`
 * khi lời gọi hoàn tiền ngay sau commit bị lỗi mạng/timeout.
 */
export async function up(knex) {
  await knex.schema.alterTable('bookings', (table) => {
    table.integer('refund_due_amount').notNullable().defaultTo(0);
  });

  await knex.raw(
    `ALTER TABLE bookings
     ADD CONSTRAINT bookings_refund_due_amount_check
     CHECK (refund_due_amount >= 0 AND refund_due_amount <= total_amount)`,
  );
}

export async function down(knex) {
  await knex.raw('ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_refund_due_amount_check');
  await knex.raw('ALTER TABLE bookings DROP COLUMN IF EXISTS refund_due_amount');
}
