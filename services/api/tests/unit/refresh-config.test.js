import { describe, expect, it } from 'vitest';
import { loadRefreshConfig } from '../../src/config/refresh-config.js';

const ENV = {
  REFRESH_TOKEN_TTL_DAYS: '7',
  COOKIE_SECURE: 'false',
  ALLOWED_ORIGINS: ' http://localhost:5173, ,https://cinema.example.test/,http://localhost:5173 ',
};

describe('loadRefreshConfig', () => {
  it('parse false đúng, trim, bỏ rỗng, chuẩn hóa và loại origin trùng', () => {
    expect(loadRefreshConfig(ENV)).toEqual({
      refreshTokenTtlDays: 7,
      cookieSecure: false,
      allowedOrigins: ['http://localhost:5173', 'https://cinema.example.test'],
    });
  });
  it('bật Secure trên production', () => {
    expect(
      loadRefreshConfig({ ...ENV, COOKIE_SECURE: 'true', NODE_ENV: 'production' }).cookieSecure,
    ).toBe(true);
  });
  it('production không cho tắt Secure', () => {
    expect(() => loadRefreshConfig({ ...ENV, NODE_ENV: 'production' })).toThrow('COOKIE_SECURE');
  });
  it.each([
    ['REFRESH_TOKEN_TTL_DAYS', undefined],
    ['REFRESH_TOKEN_TTL_DAYS', '0'],
    ['REFRESH_TOKEN_TTL_DAYS', '7.5'],
    ['COOKIE_SECURE', undefined],
    ['COOKIE_SECURE', '0'],
    ['COOKIE_SECURE', 'TRUE'],
    ['ALLOWED_ORIGINS', undefined],
    ['ALLOWED_ORIGINS', ' , '],
    ['ALLOWED_ORIGINS', '*'],
    ['ALLOWED_ORIGINS', 'null'],
    ['ALLOWED_ORIGINS', 'file:///test'],
    ['ALLOWED_ORIGINS', 'javascript:alert(1)'],
    ['ALLOWED_ORIGINS', 'https://example.test/path'],
    ['ALLOWED_ORIGINS', 'https://example.test?q=1'],
    ['ALLOWED_ORIGINS', 'https://example.test/#fragment'],
    ['ALLOWED_ORIGINS', 'https://user:password@example.test'],
    ['ALLOWED_ORIGINS', 'example.test'],
  ])('từ chối %s = %s mà không in giá trị', (field, value) => {
    expect(() => loadRefreshConfig({ ...ENV, [field]: value })).toThrow(
      new Error(`Cấu hình refresh không hợp lệ: ${field}`),
    );
  });
});
