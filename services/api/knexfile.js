import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';
import { createKnexConfig } from '@cinema/shared/knex-config';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env'), quiet: true });
dotenv.config({ quiet: true });

const dbSchema = process.env.DB_SCHEMA || 'public';
const dbSsl = process.env.DB_SSL === 'true';
const poolMax = Number.parseInt(process.env.DB_POOL_MAX || '5', 10);
const statementTimeoutMs = Number.parseInt(process.env.STATEMENT_TIMEOUT_MS || '5000', 10);

const primaryUrl =
  process.env.DATABASE_URL ||
  process.env.API_DATABASE_URL ||
  'postgres://core_app:core_dev_pass@localhost:5432/cinema_core';

const testUrl =
  process.env.TEST_DATABASE_URL ||
  'postgres://core_app:core_dev_pass@localhost:5432/cinema_core_test';

const sharedOptions = {
  dbSchema,
  dbSsl,
  poolMax,
  statementTimeoutMs,
  migrationsDir: path.resolve(__dirname, 'migrations'),
  seedsDir: path.resolve(__dirname, 'seeds'),
};

export default {
  development: createKnexConfig({
    connectionString: primaryUrl,
    ...sharedOptions,
  }),
  test: createKnexConfig({
    connectionString: testUrl,
    ...sharedOptions,
  }),
  production: createKnexConfig({
    connectionString: primaryUrl,
    ...sharedOptions,
  }),
};
