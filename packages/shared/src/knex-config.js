import { knexSnakeCaseMappers } from './knex-mappers.js';

/**
 * Tạo đối tượng cấu hình Knex chuẩn cho từng service.
 * Đọc schema riêng (mặc định `public` cục bộ, `core`/`payment` trên cloud),
 * ép `statement_timeout`, dùng connection pool nhỏ và tự đổi camelCase <-> snake_case.
 */
export function createKnexConfig({
  connectionString,
  dbSchema = 'public',
  dbSsl = false,
  poolMax = 5,
  statementTimeoutMs = 5000,
  migrationsDir = './migrations',
  seedsDir,
}) {
  const safeTimeout =
    Number.isInteger(statementTimeoutMs) && statementTimeoutMs > 0 ? statementTimeoutMs : 5000;
  const safePoolMax = Number.isInteger(poolMax) && poolMax > 0 ? poolMax : 5;

  const config = {
    client: 'pg',
    connection: {
      connectionString,
      ssl: dbSsl ? { rejectUnauthorized: false } : false,
    },
    searchPath: [dbSchema, 'public'],
    pool: {
      min: 0,
      max: safePoolMax,
      afterCreate(conn, done) {
        conn.query(`SET statement_timeout = ${safeTimeout};`, (err) => done(err, conn));
      },
    },
    migrations: {
      directory: migrationsDir,
      tableName: 'knex_migrations',
      schemaName: dbSchema,
    },
    ...knexSnakeCaseMappers(),
  };

  if (seedsDir) {
    config.seeds = { directory: seedsDir };
  }

  return config;
}
