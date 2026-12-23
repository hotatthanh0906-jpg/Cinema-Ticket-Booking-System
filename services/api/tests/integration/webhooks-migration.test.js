import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import knex from 'knex';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createKnexConfig } from '@cinema/shared/knex-config';
import { createWebhookRepository } from '../../src/modules/webhooks/payment.repository.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const testDbUrl = process.env.TEST_DATABASE_URL || process.env.DATABASE_URL;

describe.skipIf(!testDbUrl)('Core webhook_events migration & repository (005_webhooks)', () => {
  let db;
  let repository;
  const schemaName = `test_webhooks_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;

  beforeAll(async () => {
    db = knex(
      createKnexConfig({
        connectionString: testDbUrl,
        dbSchema: schemaName,
        migrationsDir: path.resolve(__dirname, '../../migrations'),
      }),
    );

    await db.raw(`CREATE SCHEMA "${schemaName}"`);
    await db.migrate.latest();
    repository = createWebhookRepository(db);
  });

  afterAll(async () => {
    if (db) {
      await db.raw(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
      await db.destroy();
    }
  });

  it('tạo bảng webhook_events và chống ghi trùng event_id', async () => {
    const eventId = crypto.randomUUID();

    const first = await repository.recordEventIfNew({
      eventId,
      type: 'payment.succeeded',
    });
    expect(first).toBe(true);

    const second = await repository.recordEventIfNew({
      eventId,
      type: 'payment.succeeded',
    });
    expect(second).toBe(false);

    const rows = await db('webhook_events').where({ eventId });
    expect(rows).toHaveLength(1);
  });
});
