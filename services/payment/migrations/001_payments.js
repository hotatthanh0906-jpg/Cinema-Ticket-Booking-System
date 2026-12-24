export async function up(knex) {
  await knex.schema.createTable('payments', (table) => {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.uuid('booking_id').notNullable();
    table.integer('amount').notNullable();
    table.text('currency').notNullable().defaultTo('VND');
    table.text('status').notNullable().defaultTo('pending');
    table.text('failure_reason');
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());

    table.index(['booking_id'], 'idx_payments_booking_id');
  });

  await knex.raw(`
    ALTER TABLE payments
      ADD CONSTRAINT chk_payments_amount_positive CHECK (amount > 0),
      ADD CONSTRAINT chk_payments_status CHECK (status IN ('pending', 'succeeded', 'failed', 'refunded'))
  `);

  await knex.schema.createTable('refunds', (table) => {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.uuid('payment_id').notNullable().references('id').inTable('payments').onDelete('CASCADE');
    table.integer('amount').notNullable();
    table.text('status').notNullable().defaultTo('pending');
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());

    table.index(['payment_id'], 'idx_refunds_payment_id');
  });

  await knex.raw(`
    ALTER TABLE refunds
      ADD CONSTRAINT chk_refunds_amount_positive CHECK (amount > 0),
      ADD CONSTRAINT chk_refunds_status CHECK (status IN ('pending', 'succeeded'))
  `);

  await knex.schema.createTable('webhook_outbox', (table) => {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));
    table.uuid('event_id').notNullable().unique();
    table.text('type').notNullable();
    table.jsonb('payload').notNullable();
    table.integer('attempts').notNullable().defaultTo(0);
    table.timestamp('next_attempt_at', { useTz: true }).defaultTo(knex.fn.now());
    table.timestamp('delivered_at', { useTz: true });
    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });

  await knex.raw(`
    CREATE INDEX idx_webhook_outbox_pending
    ON webhook_outbox (next_attempt_at)
    WHERE delivered_at IS NULL
  `);
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('webhook_outbox');
  await knex.schema.dropTableIfExists('refunds');
  await knex.schema.dropTableIfExists('payments');
}
