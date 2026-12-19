import { describe, expect, it } from 'vitest';
import { createLogger } from '../../src/utils/logger.js';

const FAKE_SECRET = 'test-only-secret-placeholder';

function createTestLogger(level = 'info') {
  const lines = [];
  const logger = createLogger({
    level,
    destination: {
      write(chunk) {
        lines.push(String(chunk));
      },
    },
  });

  return { logger, lines };
}

describe('createLogger', () => {
  it('giữ metadata và thông điệp cố định khi ghi lỗi', () => {
    const { logger, lines } = createTestLogger();

    logger.error(
      { requestId: 'request-example', err: new Error(FAKE_SECRET) },
      'Xử lý request thất bại',
    );

    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({
      level: 50,
      requestId: 'request-example',
      msg: 'Xử lý request thất bại',
      err: '[REDACTED]',
    });
    expect(lines[0]).not.toContain(FAKE_SECRET);
  });

  it('che mật khẩu, token và API key', () => {
    const { logger, lines } = createTestLogger();

    logger.info(
      {
        password: FAKE_SECRET,
        token: FAKE_SECRET,
        apiKey: FAKE_SECRET,
      },
      'Sự kiện thử nghiệm',
    );

    expect(JSON.parse(lines[0])).toMatchObject({
      password: '[REDACTED]',
      token: '[REDACTED]',
      apiKey: '[REDACTED]',
    });
    expect(lines[0]).not.toContain(FAKE_SECRET);
  });

  it('che headers và body của request', () => {
    const { logger, lines } = createTestLogger();

    logger.info(
      {
        req: {
          headers: { authorization: FAKE_SECRET },
          body: { password: FAKE_SECRET },
        },
      },
      'Nhận request',
    );

    expect(JSON.parse(lines[0]).req).toEqual({
      headers: '[REDACTED]',
      body: '[REDACTED]',
    });
    expect(lines[0]).not.toContain(FAKE_SECRET);
  });

  it('che cookie trong response headers', () => {
    const { logger, lines } = createTestLogger();

    logger.info(
      { res: { headers: { 'set-cookie': FAKE_SECRET } } },
      'Kết thúc request',
    );

    expect(JSON.parse(lines[0]).res.headers).toBe('[REDACTED]');
    expect(lines[0]).not.toContain(FAKE_SECRET);
  });

  it('che lỗi dạng object khi thiếu thông điệp', () => {
    const { logger, lines } = createTestLogger();

    logger.error({ err: new Error(FAKE_SECRET) });

    expect(JSON.parse(lines[0]).msg).toBe('Sự kiện ứng dụng');
    expect(lines[0]).not.toContain(FAKE_SECRET);
  });

  it('che Error được truyền trực tiếp', () => {
    const { logger, lines } = createTestLogger();

    logger.error(new Error(FAKE_SECRET));

    expect(JSON.parse(lines[0]).msg).toBe('Sự kiện ứng dụng');
    expect(lines[0]).not.toContain(FAKE_SECRET);
  });

  it('logger con giữ requestId và kế thừa redaction', () => {
    const { logger, lines } = createTestLogger();
    const child = logger.child({ requestId: 'request-example' });

    child.info({ token: FAKE_SECRET }, 'Xử lý request');

    expect(JSON.parse(lines[0])).toMatchObject({
      requestId: 'request-example',
      token: '[REDACTED]',
    });
    expect(lines[0]).not.toContain(FAKE_SECRET);
  });

  it('chỉ ghi log từ mức đã cấu hình trở lên', () => {
    const { logger, lines } = createTestLogger('warn');

    logger.info('Thông tin mẫu');
    logger.warn('Cảnh báo mẫu');

    expect(lines).toHaveLength(1);
    expect(JSON.parse(lines[0])).toMatchObject({
      level: 40,
      msg: 'Cảnh báo mẫu',
    });
  });
});