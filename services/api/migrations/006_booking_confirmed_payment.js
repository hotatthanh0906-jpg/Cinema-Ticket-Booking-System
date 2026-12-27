export async function up(knex) {
  await knex.schema.alterTable('bookings', (table) => {
    table.uuid('confirmed_payment_id').nullable().unique();
  });
}

export async function down(knex) {
  await knex.schema.alterTable('bookings', (table) => {
    table.dropColumn('confirmed_payment_id');
  });
}
