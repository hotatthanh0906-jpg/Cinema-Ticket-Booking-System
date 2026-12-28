import pino from 'pino';
import request from 'supertest';
import { describe, expect, it, vi } from 'vitest';
import { createApp } from '../src/app.js';
import { generateTicketQrPng } from '../src/modules/notifications/qr.js';
import { createNotificationService } from '../src/modules/notifications/service.js';
import {
  buildBookingCancellationEmail,
  buildBookingConfirmationEmail,
  buildEmailVerificationEmail,
  buildPasswordResetEmail,
  escapeHtml,
  formatDateTimeVn,
  formatVnd,
} from '../src/modules/notifications/templates.js';

async function flushMicrotasks() {
  await new Promise((resolve) => setTimeout(resolve, 25));
}

describe('Notification templates, escaping & QR generator', () => {
  it('escapeHtml vô hiệu hóa các ký tự HTML nguy hiểm', () => {
    const escaped = escapeHtml(`<script>alert("xss")</script> & 'test'`);
    expect(escaped).toBe(
      '&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; &#39;test&#39;',
    );
    expect(escaped).not.toContain('<script>');
  });

  it('formatVnd và formatDateTimeVn định dạng đúng chuẩn Việt Nam', () => {
    expect(formatVnd(190000)).toContain('190.000');
    expect(formatVnd(190000)).toContain('₫');
    // 2026-12-20T12:30:00Z = 19:30 ngày 20/12/2026 giờ Asia/Ho_Chi_Minh
    const formatted = formatDateTimeVn('2026-12-20T12:30:00Z');
    expect(formatted).toContain('19:30');
    expect(formatted).toContain('20/12/2026');
  });

  it('generateTicketQrPng sinh buffer PNG hợp lệ từ ticketCode', async () => {
    const png = await generateTicketQrPng('TKT12345678901234567');
    expect(Buffer.isBuffer(png)).toBe(true);
    // PNG magic bytes: 89 50 4E 47
    expect(png.subarray(0, 4).toString('hex')).toBe('89504e47');
    await expect(generateTicketQrPng('')).rejects.toThrow(/ticketCode/);
  });

  it('buildEmailVerificationEmail và buildPasswordResetEmail escape tên và URL', () => {
    const verify = buildEmailVerificationEmail({
      fullName: '<b>An</b>',
      verifyUrl: 'http://localhost:8080/verify?token=abc&x=1',
    });
    expect(verify.html).toContain('&lt;b&gt;An&lt;/b&gt;');
    expect(verify.html).toContain('token=abc&amp;x=1');

    const reset = buildPasswordResetEmail({
      fullName: '<img src=x onerror=alert(1)>',
      resetUrl: 'http://localhost:8080/reset?token=xyz',
    });
    expect(reset.html).toContain('&lt;img src=x onerror=alert(1)&gt;');
    expect(reset.html).not.toContain('<img src=x');
  });

  it('buildBookingConfirmationEmail đính kèm 1 ảnh QR CID cho mỗi vé và escape dữ liệu', () => {
    const email = buildBookingConfirmationEmail({
      booking: {
        code: 'ABCD2345',
        movieTitle: 'Phim <Hay>',
        cinemaName: 'Cinema Quận 1',
        roomName: 'Phòng 1',
        startsAt: '2026-12-20T12:30:00Z',
        totalAmount: 253000,
      },
      ticketsWithQr: [
        { ticketCode: 'TICKET_01', seatLabel: 'F7', qrBuffer: Buffer.from('qr1') },
        { ticketCode: 'TICKET_02', seatLabel: 'F8', qrBuffer: Buffer.from('qr2') },
      ],
    });

    expect(email.attachments).toHaveLength(2);
    expect(email.attachments[0].cid).toBe('ticket-qr-0@cinema.local');
    expect(email.attachments[1].cid).toBe('ticket-qr-1@cinema.local');
    expect(email.html).toContain('Phim &lt;Hay&gt;');
    expect(email.html).toContain('cid:ticket-qr-0@cinema.local');
    expect(email.html).toContain('cid:ticket-qr-1@cinema.local');
  });

  it('buildBookingCancellationEmail hiển thị mã đặt chỗ và số tiền hoàn', () => {
    const email = buildBookingCancellationEmail({
      booking: { code: 'WXYZ6789', refundAmount: 190000 },
    });
    expect(email.subject).toContain('WXYZ6789');
    expect(email.html).toContain('190.000');
  });
});

describe('Notification HTTP endpoints (/v1/notifications/*)', () => {
  const silentLogger = pino({ level: 'silent' });

  function buildTestApp() {
    const sendMail = vi.fn().mockResolvedValue({ messageId: 'msg-1' });
    const generateQr = vi.fn(async (code) => Buffer.from(`png:${code}`));
    const notificationService = createNotificationService({
      mailer: { sendMail },
      generateQr,
      logger: silentLogger,
    });

    const app = createApp({
      logger: silentLogger,
      requireServiceAuth: false,
      notificationService,
    });

    return { app, sendMail, generateQr };
  }

  it('POST /v1/notifications/email-verification trả 202 và gửi email bất đồng bộ', async () => {
    const { app, sendMail } = buildTestApp();

    const res = await request(app).post('/v1/notifications/email-verification').send({
      to: 'an@example.test',
      fullName: 'Nguyễn Văn An',
      verifyUrl: 'http://localhost:8080/verify-email?token=abc',
    });

    expect(res.status).toBe(202);
    expect(res.body).toEqual({ data: { queued: true } });

    await flushMicrotasks();
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0].to).toBe('an@example.test');
  });

  it('POST /v1/notifications/password-reset trả 202 và gửi email đặt lại mật khẩu', async () => {
    const { app, sendMail } = buildTestApp();

    const res = await request(app).post('/v1/notifications/password-reset').send({
      to: 'binh@example.test',
      fullName: 'Trần Bình',
      resetUrl: 'http://localhost:8080/reset-password?token=def',
    });

    expect(res.status).toBe(202);
    await flushMicrotasks();
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0].subject).toContain('Đặt lại mật khẩu');
  });

  it('POST /v1/notifications/booking-confirmation trả 202 và đính kèm QR cho từng vé', async () => {
    const { app, sendMail, generateQr } = buildTestApp();

    const res = await request(app)
      .post('/v1/notifications/booking-confirmation')
      .send({
        to: 'an@example.test',
        booking: {
          code: 'ABCD2345',
          movieTitle: 'Mùa Hè Trên Phố Cổ',
          cinemaName: 'Cinema Quận 1',
          roomName: 'Phòng 1',
          startsAt: '2026-12-20T12:30:00Z',
          totalAmount: 253000,
        },
        tickets: [
          { ticketCode: 'TKT00000000000000001', seatLabel: 'F7' },
          { ticketCode: 'TKT00000000000000002', seatLabel: 'F8' },
        ],
      });

    expect(res.status).toBe(202);
    await flushMicrotasks();
    expect(generateQr).toHaveBeenCalledTimes(2);
    expect(generateQr).toHaveBeenCalledWith('TKT00000000000000001');
    expect(generateQr).toHaveBeenCalledWith('TKT00000000000000002');
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0].attachments).toHaveLength(2);
  });

  it('POST /v1/notifications/booking-cancellation trả 202 và gửi email hủy vé', async () => {
    const { app, sendMail } = buildTestApp();

    const res = await request(app)
      .post('/v1/notifications/booking-cancellation')
      .send({
        to: 'an@example.test',
        booking: {
          code: 'ABCD2345',
          refundAmount: 190000,
        },
      });

    expect(res.status).toBe(202);
    await flushMicrotasks();
    expect(sendMail).toHaveBeenCalledTimes(1);
    expect(sendMail.mock.calls[0][0].html).toContain('190.000');
  });

  it('trả về 422 VALIDATION_ERROR khi payload thiếu trường hoặc sai định dạng', async () => {
    const { app } = buildTestApp();

    const badEmail = await request(app).post('/v1/notifications/email-verification').send({
      to: 'khong-hop-le',
      fullName: '',
      verifyUrl: 'not-a-url',
    });
    expect(badEmail.status).toBe(422);
    expect(badEmail.body.error.code).toBe('VALIDATION_ERROR');

    const emptyTickets = await request(app)
      .post('/v1/notifications/booking-confirmation')
      .send({
        to: 'an@example.test',
        booking: {
          code: 'ABCD2345',
          movieTitle: 'Phim',
          cinemaName: 'Rạp',
          roomName: 'Phòng 1',
          startsAt: '2026-12-20T12:30:00Z',
          totalAmount: 95000,
        },
        tickets: [],
      });
    expect(emptyTickets.status).toBe(422);
    expect(emptyTickets.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('trả về 401 khi bật xác thực mà thiếu X-API-Key', async () => {
    const app = createApp({
      logger: silentLogger,
      requireServiceAuth: true,
      serviceAuthConfig: {
        getApiKey: () => 'real-key',
        getPublicKey: () => 'unused',
        getAudience: () => 'notification',
      },
    });

    const res = await request(app).post('/v1/notifications/email-verification').send({});
    expect(res.status).toBe(401);
    expect(res.body.error.code).toBe('UNAUTHENTICATED');
  });
});
