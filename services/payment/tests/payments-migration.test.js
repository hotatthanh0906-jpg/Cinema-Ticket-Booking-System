import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import knex from 'knex';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createKnexConfig } from '@cinema/shared/knex-config';
import { createPaymentRepository } from '../src/modules/payments/repository.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const paymentTestUrl = process.env.PAYMENT_DATABASE_URL;

describe.skipIf(!paymentTestUrl)('Payment PostgreSQL migration & repository (001_payments)', () => {
  let db;
  let repository;
  const schemaName = `test_payment_${crypto.randomUUID().replaceAll('-', '').slice(0, 12)}`;

  beforeAll(async () => {
    db = knex(
      createKnexConfig({
        connectionString: paymentTestUrl,
        dbSchema: schemaName,
        migrationsDir: path.resolve(__dirname, '../migrations'),
      }),
    );

    await db.raw(`CREATE SCHEMA "${schemaName}"`);
    await db.migrate.latest();
    repository = createPaymentRepository(db);
  });

  afterAll(async () => {
    if (db) {
      await db.raw(`DROP SCHEMA IF EXISTS "${schemaName}" CASCADE`);
      await db.destroy();
    }
  });

  it('tạo được đủ 3 bảng payments, refunds, webhook_outbox và thực thi đầy đủ vòng đời giao dịch', async () => {
    const bookingId = crypto.randomUUID();
    const created = await repository.create({
      bookingId,
      amount: 150000,
      currency: 'VND',
    });

    expect(created.id).toBeTruthy();
    expect(created.status).toBe('pending');
    expect(created.amount).toBe(150000);

    const sim = await repository.simulateWithOutbox({
      id: created.id,
      status: 'succeeded',
      failureReason: null,
      buildEvent: (p) => ({
        eventId: crypto.randomUUID(),
        type: 'payment.succeeded',
        paymentId: p.id,
        bookingId: p.bookingId,
        amount: p.amount,
        currency: p.currency,
        occurredAt: new Date().toISOString(),
      }),
    });
    expect(sim.outcome).toBe('updated');
    expect(sim.payment.status).toBe('succeeded');

    const ref = await repository.refundWithOutbox({
      id: created.id,
      amount: 150000,
      buildEvent: (p, r) => ({
        eventId: crypto.randomUUID(),
        type: 'payment.refunded',
        paymentId: p.id,
        bookingId: p.bookingId,
        amount: r.amount,
        currency: p.currency,
        occurredAt: new Date().toISOString(),
      }),
    });
    expect(ref.outcome).toBe('refunded');
    expect(ref.payment.status).toBe('refunded');
    expect(ref.refund.amount).toBe(150000);

    const outboxRows = await db('webhook_outbox').select('*');
    expect(outboxRows).toHaveLength(2);
  });

  it('ràng buộc CHECK từ chối amount <= 0 và status không hợp lệ', async () => {
    await expect(
      db('payments').insert({
        bookingId: crypto.randomUUID(),
        amount: 0,
        currency: 'VND',
        status: 'pending',
      }),
    ).rejects.toThrow();

    await expect(
      db('payments').insert({
        bookingId: crypto.randomUUID(),
        amount: 50000,
        currency: 'VND',
        status: 'unknown_status',
      }),
    ).rejects.toThrow();
  });

  it('migration down xóa sạch bảng và cho phép migrate lại', async () => {
    await db.migrate.rollback(undefined, true);
    const tables = await db('pg_tables')
      .select('tablename')
      .where({ schemaname: schemaName })
      .whereIn('tablename', ['payments', 'refunds', 'webhook_outbox']);
    expect(tables).toHaveLength(0);

    await db.migrate.latest();
  });
});
