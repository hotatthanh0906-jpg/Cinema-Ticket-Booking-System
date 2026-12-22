import knex from 'knex';
import config from '../../knexfile.js';

export function createCatalogTestDb() {
  const connectionString = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;
  if (!connectionString || new URL(connectionString).pathname !== '/cinema_core_test') {
    throw new Error('Set TEST_DATABASE_URL to the migrated cinema_core_test database.');
  }

  // Use the same schema, identifier conversion and result mapping as the Knex CLI.
  return knex({
    ...config.test,
    connection: { ...config.test.connection, connectionString },
  });
}
