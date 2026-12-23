function addId(knex, table) {
  table.uuid('id').primary().defaultTo(knex.fn.uuid());
}

function addTimestamps(knex, table) {
  table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
  table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
}

export async function up(knex) {
  await knex.schema.createTable('rooms', (table) => {
    addId(knex, table);
    table.uuid('cinema_id').notNullable().references('id').inTable('cinemas');
    table.text('name').notNullable();
    table.text('status').notNullable().defaultTo('active').checkIn(['active', 'inactive']);
    addTimestamps(knex, table);
    table.unique(['cinema_id', 'name']);
  });

  await knex.schema.createTable('seats', (table) => {
    addId(knex, table);
    table.uuid('room_id').notNullable().references('id').inTable('rooms').onDelete('CASCADE');
    table.text('row_label').notNullable();
    table.integer('seat_number').notNullable();
    table.text('type').notNullable().checkIn(['standard', 'vip', 'couple']);
    table.integer('col_span').notNullable().defaultTo(1).checkIn([1, 2]);
    addTimestamps(knex, table);
    table.unique(['room_id', 'row_label', 'seat_number']);
  });

  await knex.schema.createTable('genres', (table) => {
    addId(knex, table);
    table.text('name').notNullable().unique();
    addTimestamps(knex, table);
  });

  await knex.schema.createTable('movies', (table) => {
    addId(knex, table);
    table.text('title').notNullable();
    table.text('title_search').notNullable();
    table.text('original_title');
    table.text('synopsis');
    table.integer('duration_minutes').notNullable().checkPositive();
    table.date('release_date');
    table.text('poster_url');
    table.text('trailer_url');
    table.text('age_rating').notNullable().checkIn(['P', 'K', 'T13', 'T16', 'T18']);
    table.text('status').notNullable().checkIn(['coming_soon', 'now_showing', 'ended']);
    addTimestamps(knex, table);
  });
  await knex.raw(
    'CREATE INDEX movies_title_search_idx ON movies USING gin (title_search gin_trgm_ops)',
  );
  await knex.raw('CREATE INDEX movies_status_release_idx ON movies (status, release_date DESC)');

  await knex.schema.createTable('movie_genres', (table) => {
    table.uuid('movie_id').references('id').inTable('movies').onDelete('CASCADE');
    table.uuid('genre_id').references('id').inTable('genres');
    addTimestamps(knex, table);
    table.primary(['movie_id', 'genre_id']);
  });

  await knex.schema.createTable('showtimes', (table) => {
    addId(knex, table);
    table.uuid('movie_id').notNullable().references('id').inTable('movies');
    table.uuid('room_id').notNullable().references('id').inTable('rooms');
    table.timestamp('starts_at', { useTz: true }).notNullable();
    table.timestamp('ends_at', { useTz: true }).notNullable();
    table.timestamp('blocked_until', { useTz: true }).notNullable();
    table.text('format').notNullable().checkIn(['2D', '3D', 'IMAX']);
    table.text('language_mode').notNullable().checkIn(['subtitled', 'dubbed']);
    table
      .text('status')
      .notNullable()
      .defaultTo('draft')
      .checkIn(['draft', 'on_sale', 'started', 'completed', 'cancelled']);
    table.uuid('created_by').nullable().references('id').inTable('users');
    addTimestamps(knex, table);
    table.index('starts_at');
    table.index(['movie_id', 'starts_at']);
    table.index(['room_id', 'starts_at']);
    table.index(['status', 'starts_at']);
  });

  // The service includes cleanup time in blocked_until. The next show may start at that instant.
  await knex.raw(`
    ALTER TABLE showtimes ADD CONSTRAINT showtimes_no_room_overlap
    EXCLUDE USING gist (
      room_id WITH =,
      tstzrange(starts_at, blocked_until, '[)') WITH &&
    ) WHERE (status <> 'cancelled')
  `);

  await knex.schema.createTable('price_rules', (table) => {
    addId(knex, table);
    table.uuid('cinema_id').nullable().references('id').inTable('cinemas');
    table.text('format').notNullable();
    table.text('seat_type').notNullable();
    table.text('day_type').notNullable().checkIn(['weekday', 'weekend']);
    table.integer('price').notNullable().checkPositive();
    addTimestamps(knex, table);
  });

  // NULL cinema_id represents the shared default, which must also be unique.
  await knex.raw(`
    ALTER TABLE price_rules ADD CONSTRAINT price_rules_unique_scope
    UNIQUE NULLS NOT DISTINCT (cinema_id, format, seat_type, day_type)
  `);

  await knex.schema.createTable('combos', (table) => {
    addId(knex, table);
    table.text('name').notNullable();
    table.text('description');
    table.integer('price').notNullable();
    table.text('image_url');
    table.boolean('is_active').notNullable().defaultTo(true);
    addTimestamps(knex, table);
    table.check('price >= 0');
  });
}

export async function down(knex) {
  for (const name of [
    'combos',
    'price_rules',
    'showtimes',
    'movie_genres',
    'movies',
    'genres',
    'seats',
    'rooms',
  ]) {
    await knex.schema.dropTableIfExists(name);
  }
}
