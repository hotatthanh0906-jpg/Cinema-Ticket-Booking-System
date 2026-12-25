import express from 'express';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { checkInSchema, showtimeAttendeesSchema } from '@cinema/shared/operations';
import { errorHandler } from '../../src/middlewares/error-handler.js';
import { requestId } from '../../src/middlewares/request-id.js';
import { createCheckInController } from '../../src/modules/operations/check-in.controller.js';
import {
  createCheckInRateLimiter,
  createOperationsRoutes,
} from '../../src/modules/operations/check-in.routes.js';
import {
  maskContactName,
  maskEmail,
  maskPhone,
} from '../../src/modules/operations/check-in.service.js';

describe('Operations schemas & masking helpers', () => {
  it('che tên, email và số điện thoại đúng chuẩn bảo mật', () => {
    expect(maskContactName('Nguyễn Văn An')).toBe('N*** V*** An');
    expect(maskContactName('An')).toBe('A***');
    expect(maskContactName('')).toBe('***');

    expect(maskEmail('an@gmail.com')).toBe('a***@gmail.com');
    expect(maskEmail('invalid')).toBe('***');

    expect(maskPhone('0901234567')).toBe('*******567');
    expect(maskPhone('123')).toBe('***');
  });

  it('checkInSchema chấp nhận ticketCode hợp lệ và từ chối chuỗi rỗng', () => {
    expect(
      checkInSchema.safeParse({
        body: { ticketCode: 'TKT12345678901234567' },
        query: {},
        params: {},
      }).success,
    ).toBe(true);

    expect(
      checkInSchema.safeParse({
        body: { ticketCode: '   ' },
        query: {},
        params: {},
      }).success,
    ).toBe(false);
  });

  it('showtimeAttendeesSchema ép kiểu phân trang và chặn pageSize > 100', () => {
    const ok = showtimeAttendeesSchema.safeParse({
      params: { id: '11111111-1111-4111-8111-111111111111' },
      query: { page: '2', pageSize: '50', status: 'checked_in' },
    });
    expect(ok.success).toBe(true);
    expect(ok.data.query).toEqual({ page: 2, pageSize: 50, status: 'checked_in' });

    const tooLarge = showtimeAttendeesSchema.safeParse({
      params: { id: '11111111-1111-4111-8111-111111111111' },
      query: { pageSize: '101' },
    });
    expect(tooLarge.success).toBe(false);
  });

  it('POST /api/v1/check-ins giới hạn tần suất và trả 429 RATE_LIMITED kèm Retry-After', async () => {
    const app = express();
    app.use(requestId);
    app.use(express.json({ limit: '100kb' }));

    const authenticate = (req, _res, next) => {
      req.user = {
        id: '33333333-3333-4333-8333-333333333333',
        role: 'staff',
        cinemaId: '44444444-4444-4444-8444-444444444444',
      };
      next();
    };
    const controller = createCheckInController({
      checkIn: vi.fn().mockResolvedValue({ ticketCode: 'TKT1', seatLabel: 'A1' }),
      listAttendees: vi.fn(),
    });

    app.use(
      '/api/v1',
      createOperationsRoutes({
        authenticate,
        checkInController: controller,
        checkInRateLimiter: createCheckInRateLimiter({ windowMs: 60_000, max: 2 }),
      }),
    );
    app.use(errorHandler);

    await request(app).post('/api/v1/check-ins').send({ ticketCode: 'TKT1' }).expect(200);
    await request(app).post('/api/v1/check-ins').send({ ticketCode: 'TKT1' }).expect(200);

    const limited = await request(app).post('/api/v1/check-ins').send({ ticketCode: 'TKT1' });
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
    expect(limited.headers['ratelimit'] || limited.headers['retry-after']).toBeTruthy();
  });

  it('POST /api/v1/check-ins giới hạn tần suất và trả 429 RATE_LIMITED kèm Retry-After', async () => {
    const app = express();
    app.use(requestId);
    app.use(express.json({ limit: '100kb' }));

    const authenticate = (req, _res, next) => {
      req.user = {
        id: '33333333-3333-4333-8333-333333333333',
        role: 'staff',
        cinemaId: '44444444-4444-4444-8444-444444444444',
      };
      next();
    };
    const controller = createCheckInController({
      checkIn: vi.fn().mockResolvedValue({ ticketCode: 'TKT1', seatLabel: 'A1' }),
      listAttendees: vi.fn(),
    });

    app.use(
      '/api/v1',
      createOperationsRoutes({
        authenticate,
        checkInController: controller,
        checkInRateLimiter: createCheckInRateLimiter({ windowMs: 60_000, max: 2 }),
      }),
    );
    app.use(errorHandler);

    await request(app).post('/api/v1/check-ins').send({ ticketCode: 'TKT1' }).expect(200);
    await request(app).post('/api/v1/check-ins').send({ ticketCode: 'TKT1' }).expect(200);

    const limited = await request(app).post('/api/v1/check-ins').send({ ticketCode: 'TKT1' });
    expect(limited.status).toBe(429);
    expect(limited.body.error.code).toBe('RATE_LIMITED');
    expect(limited.headers['ratelimit'] || limited.headers['retry-after']).toBeTruthy();
  });
});
