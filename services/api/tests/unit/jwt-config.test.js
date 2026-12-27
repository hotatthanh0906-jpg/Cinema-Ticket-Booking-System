import { describe, expect, it } from 'vitest';
import { loadJwtConfig } from '../../src/config/jwt-config.js';

const TEST_ENV = {
  JWT_SECRET: 'test-only-' + 'x'.repeat(22),
  JWT_ISSUER: 'cinema-core',
  JWT_AUDIENCE: 'cinema-web',
  ACCESS_TOKEN_TTL_SECONDS: '900',
};

describe('loadJwtConfig', () => {
  it('đọc cấu hình hợp lệ và chuyển khóa thành byte', () => {
    const config = loadJwtConfig(TEST_ENV);

    expect(config).toEqual({
      secretKey: new TextEncoder().encode(TEST_ENV.JWT_SECRET),
      issuer: 'cinema-core',
      audience: 'cinema-web',
      accessTokenTtlSeconds: 900,
    });
    expect(config.secretKey.byteLength).toBe(32);
  });

  it('đếm độ dài khóa theo byte UTF-8', () => {
    const config = loadJwtConfig({
      ...TEST_ENV,
      JWT_SECRET: 'á'.repeat(16),
    });

    expect(config.secretKey.byteLength).toBe(32);
  });

  it.each([
    ['thiếu khóa', 'JWT_SECRET', undefined],
    ['khóa chỉ có 31 byte', 'JWT_SECRET', 'x'.repeat(31)],
    ['khóa chỉ có khoảng trắng', 'JWT_SECRET', ' '.repeat(32)],
    ['issuer sai', 'JWT_ISSUER', 'wrong-issuer'],
    ['audience sai', 'JWT_AUDIENCE', 'wrong-audience'],
    ['thời hạn sai', 'ACCESS_TOKEN_TTL_SECONDS', '901'],
  ])('từ chối cấu hình %s', (_name, field, value) => {
    const environment = {
      ...TEST_ENV,
      [field]: value,
    };

    expect(() => loadJwtConfig(environment)).toThrow(
      new Error(`Cấu hình JWT không hợp lệ: ${field}`),
    );
  });

  it('cho phép giá trị mặc định dev khi NODE_ENV là development hoặc chưa đặt', () => {
    const devDefault = 'dev-only-jwt-secret-must-be-at-least-32-bytes';

    expect(() =>
      loadJwtConfig({ ...TEST_ENV, NODE_ENV: 'development', JWT_SECRET: devDefault }),
    ).not.toThrow();
    expect(() => loadJwtConfig({ ...TEST_ENV, JWT_SECRET: devDefault })).not.toThrow();
  });

  it('từ chối khi NODE_ENV=production và thiếu JWT_SECRET', () => {
    expect(() =>
      loadJwtConfig({ ...TEST_ENV, NODE_ENV: 'production', JWT_SECRET: undefined }),
    ).toThrow('Cấu hình JWT không hợp lệ: JWT_SECRET');
  });

  it('từ chối giá trị mặc định dev khi NODE_ENV=production và không in giá trị khóa', () => {
    const devDefault = 'dev-only-jwt-secret-must-be-at-least-32-bytes';
    let caught;
    try {
      loadJwtConfig({ ...TEST_ENV, NODE_ENV: 'production', JWT_SECRET: devDefault });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(Error);
    expect(caught.message).toBe('Cấu hình JWT không hợp lệ: JWT_SECRET');
    expect(caught.message).not.toContain(devDefault);
  });
});
