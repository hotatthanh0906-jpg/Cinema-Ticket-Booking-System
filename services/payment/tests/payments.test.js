import crypto from 'node:crypto';
import pino from 'pino';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { createPaymentService } from '../src/modules/payments/service.js';

function createInMemoryPaymentRepository() {
  const payments = new Map();
  const refunds = [];
  const outbox = [];

  return {
    payments,
    refunds,
    outbox,

    async create({ bookingId, amount, currency }) {
      const now = new Date().toISOString();
      const row = {
        id: crypto.randomUUID(),
        bookingId,
        amount,
        currency,
        status: 'pending',
        failureReason: null,
        createdAt: now,
        updatedAt: now,
      };
      payments.set(row.id, row);
      return row;
    },

    async findById(id) {
      return payments.get(id) ?? null;
    },

    async simulateWithOutbox({ id, status, failureReason, buildEvent }) {
      const existing = payments.get(id);
      if (!existing) {
        return { outcome: 'not_found' };
      }
      if (existing.status !== 'pending') {
        return { outcome: 'invalid_state', payment: existing };
      }

      const updated = {
        ...existing,
        status,
        failureReason: failureReason ?? null,
        updatedAt: new Date().toISOString(),
      };
      payments.set(id, updated);

      const event = buildEvent(updated);
      outbox.push(event);
      return { outcome: 'updated', payment: updated, event };
    },

    async refundWithOutbox({ id, amount, buildEvent }) {
      const existing = payments.get(id);
      if (!existing) {
        return { outcome: 'not_found' };
      }
      if (existing.status !== 'succeeded') {
        return { outcome: 'invalid_state', payment: existing };
      }
      if (amount > existing.amount) {
        return { outcome: 'amount_exceeded', payment: existing };
      }

      const updated = {
        ...existing,
        status: 'refunded',
        updatedAt: new Date().toISOString(),
      };
      payments.set(id, updated);

      const refund = {
        id: crypto.randomUUID(),
        paymentId: id,
        amount,
        status: 'succeeded',
      };
      refunds.push(refund);

      const event = buildEvent(updated, refund);
      outbox.push(event);
      return { outcome: 'refunded', payment: updated, refund, event };
    },
  };
}

describe('Payment module (/v1/payments)', () => {
  const silentLogger = pino({ level: 'silent' });
  const bookingId = '11111111-1111-4111-8111-111111111111';

  function buildTestApp(onOutboxCreated) {
    const repository = createInMemoryPaymentRepository();
    const paymentService = createPaymentService({ repository, onOutboxCreated });
    const app = createApp({
      logger: silentLogger,
      dbCheck: vi.fn().mockResolvedValue(undefined),
      paymentService,
      requireServiceAuth: false,
    });
    return { app, repository };
  }

  it('tạo giao dịch thành công (201) và đọc lại được trạng thái (200)', async () => {
    const { app } = buildTestApp();

    const createRes = await request(app).post('/v1/payments').send({
      bookingId,
      amount: 190000,
    });

    expect(createRes.status).toBe(201);
    expect(createRes.headers.location).toBe(`/v1/payments/${createRes.body.data.paymentId}`);
    expect(createRes.body.data).toMatchObject({
      bookingId,
      amount: 190000,
      currency: 'VND',
      status: 'pending',
      failureReason: null,
    });

    const getRes = await request(app).get(`/v1/payments/${createRes.body.data.paymentId}`);
    expect(getRes.status).toBe(200);
    expect(getRes.body.data.paymentId).toBe(createRes.body.data.paymentId);
    expect(getRes.body.data.status).toBe('pending');
  });

  it('trả về 422 VALIDATION_ERROR khi dữ liệu tạo giao dịch không hợp lệ', async () => {
    const { app } = buildTestApp();

    const res = await request(app).post('/v1/payments').send({
      bookingId: 'khong-phai-uuid',
      amount: -5000,
      currency: 'USD',
    });

    expect(res.status).toBe(422);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.details.length).toBeGreaterThanOrEqual(3);
    expect(res.body.error.requestId).toBeTruthy();
  });

  it('trả về 400 BAD_REQUEST khi JSON body sai cú pháp', async () => {
    const { app } = buildTestApp();

    const res = await request(app)
      .post('/v1/payments')
      .set('Content-Type', 'application/json')
      .send('{"bookingId":');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BAD_REQUEST');
  });

  it('trả về 404 NOT_FOUND khi tra cứu hoặc mô phỏng giao dịch không tồn tại', async () => {
    const { app } = buildTestApp();
    const missingId = '22222222-2222-4222-8222-222222222222';

    const getRes = await request(app).get(`/v1/payments/${missingId}`);
    expect(getRes.status).toBe(404);
    expect(getRes.body.error.code).toBe('NOT_FOUND');

    const simRes = await request(app)
      .post(`/v1/payments/${missingId}/simulate`)
      .send({ outcome: 'success' });
    expect(simRes.status).toBe(404);
    expect(simRes.body.error.code).toBe('NOT_FOUND');
  });

  it('mô phỏng thành công (202), ghi outbox payment.succeeded và chặn mô phỏng lại (409)', async () => {
    const onOutboxCreated = vi.fn().mockResolvedValue(undefined);
    const { app, repository } = buildTestApp(onOutboxCreated);

    const createRes = await request(app).post('/v1/payments').send({
      bookingId,
      amount: 253000,
    });
    const paymentId = createRes.body.data.paymentId;

    const simRes = await request(app)
      .post(`/v1/payments/${paymentId}/simulate`)
      .send({ outcome: 'success' });

    expect(simRes.status).toBe(202);
    expect(simRes.body.data.status).toBe('succeeded');
    expect(repository.outbox).toHaveLength(1);
    expect(repository.outbox[0]).toMatchObject({
      type: 'payment.succeeded',
      paymentId,
      bookingId,
      amount: 253000,
      currency: 'VND',
    });
    expect(onOutboxCreated).toHaveBeenCalledTimes(1);

    const secondSimRes = await request(app)
      .post(`/v1/payments/${paymentId}/simulate`)
      .send({ outcome: 'failed' });
    expect(secondSimRes.status).toBe(409);
    expect(secondSimRes.body.error.code).toBe('INVALID_STATE');
  });

  it('mô phỏng thất bại (202) lưu failureReason và ghi outbox payment.failed', async () => {
    const { app, repository } = buildTestApp();

    const createRes = await request(app).post('/v1/payments').send({
      bookingId,
      amount: 100000,
    });
    const paymentId = createRes.body.data.paymentId;

    const simRes = await request(app)
      .post(`/v1/payments/${paymentId}/simulate`)
      .send({ outcome: 'failed', failureReason: 'Số dư không đủ' });

    expect(simRes.status).toBe(202);
    expect(simRes.body.data.status).toBe('failed');
    expect(simRes.body.data.failureReason).toBe('Số dư không đủ');
    expect(repository.outbox[0].type).toBe('payment.failed');
  });

  it('hoàn tiền thành công (202) khi đã succeeded và chặn hoàn tiền lại (409)', async () => {
    const { app, repository } = buildTestApp();

    const createRes = await request(app).post('/v1/payments').send({
      bookingId,
      amount: 180000,
    });
    const paymentId = createRes.body.data.paymentId;

    // Chưa thanh toán thành công -> 409
    const earlyRefund = await request(app)
      .post(`/v1/payments/${paymentId}/refund`)
      .send({ amount: 180000 });
    expect(earlyRefund.status).toBe(409);
    expect(earlyRefund.body.error.code).toBe('INVALID_STATE');

    await request(app).post(`/v1/payments/${paymentId}/simulate`).send({ outcome: 'success' });

    // Số tiền hoàn vượt quá số tiền gốc -> 422
    const overRefund = await request(app)
      .post(`/v1/payments/${paymentId}/refund`)
      .send({ amount: 200000 });
    expect(overRefund.status).toBe(422);
    expect(overRefund.body.error.code).toBe('VALIDATION_ERROR');

    // Hoàn tiền hợp lệ -> 202
    const okRefund = await request(app)
      .post(`/v1/payments/${paymentId}/refund`)
      .send({ amount: 180000 });
    expect(okRefund.status).toBe(202);
    expect(okRefund.body.data.status).toBe('refunded');
    expect(okRefund.body.data.refundAmount).toBe(180000);
    expect(okRefund.body.data.refundId).toBeTruthy();
    expect(repository.refunds).toHaveLength(1);
    expect(repository.outbox.at(-1).type).toBe('payment.refunded');

    // Hoàn tiền lần hai -> 409
    const duplicateRefund = await request(app)
      .post(`/v1/payments/${paymentId}/refund`)
      .send({ amount: 180000 });
    expect(duplicateRefund.status).toBe(409);
  });

  it('trả về 404 NOT_FOUND khi route không tồn tại', async () => {
    const { app } = buildTestApp();
    const res = await request(app).get('/v1/unknown');

    expect(res.status).toBe(404);
    expect(res.body.error.code).toBe('NOT_FOUND');
  });
});
