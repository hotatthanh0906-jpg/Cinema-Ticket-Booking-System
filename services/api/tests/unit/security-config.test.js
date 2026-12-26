import { describe, expect, it } from 'vitest';
import { loadSecurityConfig } from '../../src/config/security-config.js';

describe('loadSecurityConfig', () => {
  it('dùng origin phát triển mặc định khi chưa cấu hình', () => {
    expect(loadSecurityConfig({}).allowedOrigins).toEqual([
      'http://localhost:5173',
      'http://localhost:8080',
    ]);
  });

  it('chuẩn hóa và loại trùng, giống cấu hình refresh', () => {
    expect(
      loadSecurityConfig({
        ALLOWED_ORIGINS: ' https://cinema.example.test/, ,https://cinema.example.test ',
      }).allowedOrigins,
    ).toEqual(['https://cinema.example.test']);
  });

  it('production bắt buộc khai báo origin', () => {
    expect(() => loadSecurityConfig({ NODE_ENV: 'production' })).toThrow('ALLOWED_ORIGINS');
  });

  it('production nhận danh sách cấu hình rõ ràng', () => {
    expect(
      loadSecurityConfig({ NODE_ENV: 'production', ALLOWED_ORIGINS: 'https://cinema.example.test' })
        .allowedOrigins,
    ).toEqual(['https://cinema.example.test']);
  });

  it.each([
    '',
    ' , ',
    '*',
    'null',
    'file:///tmp',
    'https://example.test/path',
    'https://u:p@example.test',
  ])('từ chối cấu hình origin không hợp lệ mà không lộ giá trị (%s)', (ALLOWED_ORIGINS) => {
    expect(() => loadSecurityConfig({ ALLOWED_ORIGINS })).toThrow(
      new Error('Cấu hình bảo mật không hợp lệ: ALLOWED_ORIGINS'),
    );
  });
});
