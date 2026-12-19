import knex from 'knex';
import knexfile from '../knexfile.js';

const schema = process.env.DB_SCHEMA || 'public';
const testDb = knex(knexfile.test);

async function resetTestDatabase() {
  // Chỉ xóa các bảng trong schema ứng dụng để giữ nguyên extension (citext, btree_gist, pg_trgm)
  const result = await testDb.raw(
    'SELECT tablename FROM pg_tables WHERE schemaname = ? ORDER BY tablename',
    [schema],
  );

  for (const row of result.rows) {
    const table = row.tablename;
    if (!/^[a-zA-Z0-9_]+$/.test(table) || !/^[a-zA-Z0-9_]+$/.test(schema)) {
      throw new Error(`Unsafe identifier detected: ${schema}.${table}`);
    }
    await testDb.raw(`DROP TABLE IF EXISTS "${schema}"."${table}" CASCADE`);
  }

  await testDb.migrate.latest();
  console.warn(`Test database (${schema}) reset and migrated cleanly.`);
}

resetTestDatabase()
  .catch((err) => {
    console.error('Test DB reset failed:', err);
    process.exitCode = 1;
  })
  .finally(() => testDb.destroy());
