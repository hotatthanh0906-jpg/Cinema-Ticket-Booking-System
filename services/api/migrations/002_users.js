/*
Migration tạo 3 bảng:
    1. users	        Lưu tài khoản, mật khẩu đã băm, vai trò và trạng thái
    2. user_tokens	    Lưu token xác thực email và đặt lại mật khẩu dưới dạng băm
    3. refresh_tokens	Lưu refresh token đã băm và quan hệ trong một họ token
*/

export async function up(knex) {
  /* 1. Bảng tạo users */
  await knex.schema.createTable('users', (table) => {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));

    table.specificType('email', 'citext').notNullable().unique();
    table.text('password_hash').notNullable();
    table.text('full_name').notNullable();
    table.text('phone');

    table.text('role').notNullable().defaultTo('customer');
    table.uuid('cinema_id').nullable().references('id').inTable('cinemas');

    table.text('status').notNullable().defaultTo('pending_verification');
    table.integer('failed_login_count').notNullable().defaultTo(0);
    table.timestamp('locked_until', { useTz: true });
    table.timestamp('email_verified_at', { useTz: true });

    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());

    table.check(
      '?? IN (?, ?, ?, ?)',
      ['role', 'customer', 'staff', 'manager', 'admin'],
      'users_role_check',
    );

    table.check(
      '?? IN (?, ?, ?)',
      ['status', 'pending_verification', 'active', 'locked'],
      'users_status_check',
    );

    table.check(
      '(?? IN (?, ?)) = (?? IS NOT NULL)',
      ['role', 'staff', 'manager', 'cinema_id'],
      'users_role_cinema_check',
    );
  });

  /* 2. Bảng user_tokens */
  await knex.schema.createTable('user_tokens', (table) => {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));

    table.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');

    table.text('purpose').notNullable();
    table.text('token_hash').notNullable().unique();

    table.timestamp('expires_at', { useTz: true }).notNullable();
    table.timestamp('used_at', { useTz: true });

    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());

    table.check(
      '?? IN (?, ?)',
      ['purpose', 'email_verification', 'password_reset'],
      'user_tokens_purpose_check',
    );
  });

  /* 3. Bảng refresh_tokens */
  await knex.schema.createTable('refresh_tokens', (table) => {
    table.uuid('id').primary().defaultTo(knex.raw('gen_random_uuid()'));

    table.uuid('user_id').notNullable().references('id').inTable('users').onDelete('CASCADE');
    table.uuid('family_id').notNullable();

    table.text('token_hash').notNullable().unique();
    table.timestamp('expires_at', { useTz: true }).notNullable();
    table.timestamp('revoked_at', { useTz: true });
    table.uuid('replaced_by');

    table.text('created_ip');
    table.text('user_agent');

    table.timestamp('created_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());
    table.timestamp('updated_at', { useTz: true }).notNullable().defaultTo(knex.fn.now());

    table.index('family_id');
    table.index('user_id');
  });
}

export async function down(knex) {
  await knex.schema.dropTable('refresh_tokens');
  await knex.schema.dropTable('user_tokens');
  await knex.schema.dropTable('users');
}
