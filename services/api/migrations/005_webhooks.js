export async function up(knex) {
  await knex.schema.createTable('webhook_events', (table) => {
    table.uuid('event_id').primary();
    table.text('type').notNullable();
    table.timestamp('received_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  });
}

export async function down(knex) {
  await knex.schema.dropTableIfExists('webhook_events');
}
