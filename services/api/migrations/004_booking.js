function addId(knex, table) {
  table.uuid('id').primary().defaultTo(knex.fn.uuid());
}

function addTimestamps(knex, table) {
  table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
}

export async function up(knex) {
  // Tạo bookings trước seat_holds vì seat_holds.booking_id tham chiếu bookings(id).
  await knex.schema.createTable('bookings', (table) => {
    addId(knex, table);
    table.text('code').notNullable().unique();
    table.uuid('user_id').nullable().references('id').inTable('users');
    table.text('guest_token_hash').nullable();
    table.text('contact_name').notNullable();
    table.specificType('contact_email', 'citext').notNullable();
    table.text('contact_phone').notNullable();
    table.uuid('showtime_id').notNullable().references('id').inTable('showtimes');
    table
      .text('status')
      .notNullable()
      .checkIn(['pending_payment', 'confirmed', 'cancelled', 'expired'], 'bookings_status_check');
    table.integer('seat_amount').notNullable().checkBetween([0, 2147483647]);
    table.integer('combo_amount').notNullable().checkBetween([0, 2147483647]);
    table.integer('total_amount').notNullable().checkBetween([0, 2147483647]);
    table.integer('refund_amount').notNullable().defaultTo(0).checkBetween([0, 2147483647]);
    table.timestamp('expires_at', { useTz: true }).notNullable();
    table.timestamp('confirmed_at', { useTz: true }).nullable();
    table.timestamp('cancelled_at', { useTz: true }).nullable();
    addTimestamps(knex, table);
    table.index(['showtime_id', 'status']);
    table.index(['status', 'expires_at']);
    table.index('contact_email');
  });

  await knex.raw('CREATE INDEX bookings_user_created_idx ON bookings (user_id, created_at DESC)');

  await knex.schema.createTable('seat_holds', (table) => {
    addId(knex, table);
    table.uuid('hold_id').notNullable();
    table.uuid('showtime_id').notNullable().references('id').inTable('showtimes');
    table.uuid('seat_id').notNullable().references('id').inTable('seats');
    table.uuid('user_id').nullable().references('id').inTable('users');
    table.text('guest_token_hash').nullable();
    table.uuid('booking_id').nullable().references('id').inTable('bookings');
    table.timestamp('expires_at', { useTz: true }).notNullable();
    addTimestamps(knex, table);
    table.unique(['showtime_id', 'seat_id']);
    table.check(
      'user_id IS NOT NULL OR guest_token_hash IS NOT NULL',
      undefined,
      'seat_holds_owner_check',
    );
    table.index('hold_id');
    table.index('expires_at');
  });

  await knex.schema.createTable('booking_seats', (table) => {
    addId(knex, table);
    table.uuid('booking_id').notNullable().references('id').inTable('bookings').onDelete('CASCADE');
    table.uuid('seat_id').notNullable().references('id').inTable('seats');
    table.text('seat_label').notNullable();
    table.text('seat_type').notNullable();
    table.integer('price').notNullable().checkBetween([0, 2147483647]);
    addTimestamps(knex, table);
    table.unique(['booking_id', 'seat_id']);
  });

  await knex.schema.createTable('booking_combos', (table) => {
    addId(knex, table);
    table.uuid('booking_id').notNullable().references('id').inTable('bookings').onDelete('CASCADE');
    table.uuid('combo_id').notNullable().references('id').inTable('combos');
    table.text('name').notNullable();
    table.integer('quantity').notNullable().checkPositive();
    table.integer('unit_price').notNullable().checkBetween([0, 2147483647]);
    addTimestamps(knex, table);
  });

  await knex.schema.createTable('tickets', (table) => {
    addId(knex, table);
    table.uuid('booking_id').notNullable().references('id').inTable('bookings');
    table.uuid('showtime_id').notNullable().references('id').inTable('showtimes');
    table.uuid('seat_id').notNullable().references('id').inTable('seats');
    table.text('ticket_code').notNullable().unique();
    table.text('seat_label').notNullable();
    table.integer('price').notNullable().checkBetween([0, 2147483647]);
    table
      .text('status')
      .notNullable()
      .defaultTo('valid')
      .checkIn(['valid', 'checked_in', 'cancelled'], 'tickets_status_check');
    table.timestamp('checked_in_at', { useTz: true }).nullable();
    table.uuid('checked_in_by').nullable().references('id').inTable('users');
    addTimestamps(knex, table);
    table.index('booking_id');
    table.index(['showtime_id', 'status']);
  });

  await knex.raw(
    "CREATE UNIQUE INDEX uq_tickets_active_seat ON tickets (showtime_id, seat_id) WHERE status <> 'cancelled'",
  );

  await knex.schema.createTable('booking_payments', (table) => {
    addId(knex, table);
    table.uuid('booking_id').notNullable().references('id').inTable('bookings');
    table.uuid('payment_id').notNullable().unique();
    table.integer('amount').notNullable().checkBetween([0, 2147483647]);
    table
      .text('status')
      .notNullable()
      .checkIn(['pending', 'succeeded', 'failed', 'refunded'], 'booking_payments_status_check');
    addTimestamps(knex, table);
  });
}

export async function down(knex) {
  for (const name of [
    'booking_payments',
    'tickets',
    'booking_combos',
    'booking_seats',
    'seat_holds',
    'bookings',
  ]) {
    await knex.schema.dropTableIfExists(name);
  }
}
