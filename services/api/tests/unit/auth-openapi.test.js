import { describe, expect, it } from 'vitest';
import { OpenAPIRegistry, OpenApiGeneratorV31 } from '@asteasolutions/zod-to-openapi';
import { registerAuthPaths } from '../../src/modules/auth/auth.openapi.js';

const registry = new OpenAPIRegistry();
registerAuthPaths(registry);

const document = new OpenApiGeneratorV31(registry.definitions).generateDocument({
  openapi: '3.1.0',
  info: { title: 'Auth test', version: '0.1.0' },
});

function operation(name) {
  return document.paths[`/api/v1/auth/${name}`].post;
}

function jsonSchema(content) {
  return content['application/json'].schema;
}

function requestSchema(name) {
  return jsonSchema(operation(name).requestBody.content);
}

function responseSchema(name, status) {
  return jsonSchema(operation(name).responses[status].content);
}

describe('OpenAPI của auth', () => {
  it('mọi endpoint auth mô tả 429 và Retry-After là số giây nguyên', () => {
    for (const path of Object.values(document.paths)) {
      const response = path.post.responses[429];
      expect(response.description).toContain('RATE_LIMITED');
      expect(response.headers['Retry-After'].schema).toEqual({ type: 'integer', minimum: 0 });
    }
  });

  it('forgot-password mô tả 429 theo đúng giới hạn riêng 5 request/15 phút/IP', () => {
    const response = operation('forgot-password').responses[429];
    expect(response.description).toContain('RATE_LIMITED');
    expect(response.description).toContain('300 request/phút/IP');
    expect(response.description).toContain('5 request/15 phút/IP');
    expect(response.description).not.toContain('10 request/15 phút/IP');
    expect(response.headers['Retry-After'].schema).toEqual({ type: 'integer', minimum: 0 });
  });
  it('có bốn endpoint có body và endpoint refresh dùng cookie', () => {
    const names = ['register', 'verify-email', 'resend-verification', 'login'];

    expect(Object.keys(document.paths).sort()).toEqual(
      [...names, 'refresh', 'forgot-password', 'reset-password', 'change-password', 'logout']
        .map((name) => `/api/v1/auth/${name}`)
        .sort(),
    );

    for (const name of names) {
      expect(operation(name).security).toEqual([]);
      expect(operation(name).requestBody.required).toBe(true);
      expect(requestSchema(name).type).toBe('object');
    }
  });

  it('task 1.4 mô tả schema, Bearer, logout không body và response 204', () => {
    for (const name of ['forgot-password', 'reset-password', 'change-password', 'logout']) {
      expect(operation(name).responses[204].content).toBeUndefined();
    }
    expect(operation('logout').requestBody).toBeUndefined();
    expect(operation('logout').parameters).toContainEqual(
      expect.objectContaining({ name: 'Origin', required: true }),
    );
    expect(operation('logout').security).toEqual([{ RefreshCookie: [] }, {}]);
    expect(operation('change-password').security).toEqual([{ BearerAuth: [] }]);
    expect(document.components.securitySchemes.BearerAuth).toMatchObject({
      type: 'http',
      scheme: 'bearer',
    });
    const current = requestSchema('change-password').properties.currentPassword;
    expect(current.minLength).toBe(1);
    expect(current.pattern).toBeUndefined();
    expect(current.description).toContain('72 byte');
    expect(requestSchema('change-password').properties.newPassword.minLength).toBe(8);
    expect(requestSchema('reset-password').required).toEqual(['token', 'newPassword']);
  });

  it('refresh không có requestBody, yêu cầu Origin và trả DTO giống login', () => {
    const refresh = operation('refresh');
    expect(refresh.requestBody).toBeUndefined();
    expect(refresh.security).toEqual([{ RefreshCookie: [] }]);
    expect(document.components.securitySchemes.RefreshCookie).toMatchObject({
      type: 'apiKey',
      in: 'cookie',
      name: 'refresh_token',
    });
    expect(refresh.parameters).toContainEqual(
      expect.objectContaining({ name: 'Origin', in: 'header', required: true }),
    );
    expect(responseSchema('refresh', 200)).toEqual(responseSchema('login', 200));
    expect(refresh.responses[200].headers['Set-Cookie']).toBeDefined();
    expect(refresh.responses[200].headers['Cache-Control'].schema.const).toBe('no-store');
    expect(refresh.responses[401].description).toContain('REFRESH_REUSED');
    expect(refresh.responses[403].description).toContain('ORIGIN_NOT_ALLOWED');
  });

  it('mô tả email và quy tắc mật khẩu đăng ký đúng', () => {
    const schema = requestSchema('register');
    const password = schema.properties.password;
    const pattern = new RegExp(password.pattern, 'u');

    expect(schema.properties.email.format).toBe('email');
    expect(schema.required).toEqual(expect.arrayContaining(['email', 'password', 'fullName']));
    expect(password.minLength).toBe(8);
    expect(password.writeOnly).toBe(true);

    for (const value of ['abcdefg1', 'ábcdefg1', 'abc\ndef1']) {
      expect(pattern.test(value)).toBe(true);
    }

    for (const value of ['abcdefgh', '12345678']) {
      expect(pattern.test(value)).toBe(false);
    }
  });

  it('mô tả phone tùy chọn và các dạng đầu vào được chấp nhận', () => {
    const schema = requestSchema('register');
    const phone = schema.properties.phone;
    const pattern = new RegExp(phone.pattern, 'u');

    expect(schema.required).not.toContain('phone');
    expect(phone.type).toBe('string');

    for (const value of ['', '   ', '0912345678', '+84912345678', ' 0912345678 ']) {
      expect(pattern.test(value)).toBe(true);
    }

    expect(pattern.test('0912 345678')).toBe(false);
    expect(pattern.test('abc')).toBe(false);
  });

  it('phân biệt mật khẩu đăng nhập và giới hạn byte UTF-8', () => {
    const login = requestSchema('login').properties.password;
    const register = requestSchema('register').properties.password;

    expect(login.minLength).toBe(1);
    expect(login.pattern).toBeUndefined();
    expect(login.writeOnly).toBe(true);

    for (const password of [register, login]) {
      expect(password.description).toContain('72 byte UTF-8');
      expect(password.maxLength).toBeUndefined();
    }
  });

  it('response đăng ký chỉ mô tả các trường được phép', () => {
    const data = responseSchema('register', 201).properties.data;

    expect(Object.keys(data.properties).sort()).toEqual(
      ['id', 'email', 'fullName', 'role', 'cinemaId', 'status'].sort(),
    );
    expect(data.additionalProperties).toBe(false);
    expect(data.properties.role.enum).toEqual(['customer']);
    expect(data.properties.cinemaId.type).toBe('null');
    expect(data.properties.status.enum).toEqual(['pending_verification']);
    expect(operation('register').responses[201].headers.Location).toBeDefined();
  });

  it('response đăng nhập chỉ trả access token và hồ sơ công khai', () => {
    const data = responseSchema('login', 200).properties.data;
    const user = data.properties.user;

    expect(Object.keys(data.properties).sort()).toEqual(
      ['accessToken', 'expiresIn', 'user'].sort(),
    );
    expect(data.additionalProperties).toBe(false);
    expect(data.properties.expiresIn.enum).toEqual([900]);
    expect(Object.keys(user.properties).sort()).toEqual(
      ['id', 'email', 'fullName', 'role', 'cinemaId'].sort(),
    );
    expect(user.additionalProperties).toBe(false);
    expect(operation('login').responses[200].headers['Set-Cookie']).toBeDefined();
  });

  it.each(['verify-email', 'resend-verification'])('%s trả 204 không có body', (name) => {
    expect(operation(name).responses[204].content).toBeUndefined();
  });

  it('mọi response lỗi có cấu trúc chuẩn và requestId là chuỗi', () => {
    for (const path of Object.values(document.paths)) {
      for (const [status, response] of Object.entries(path.post.responses)) {
        if (Number(status) < 400) continue;

        const error = jsonSchema(response.content).properties.error;

        expect(error.required).toEqual(
          expect.arrayContaining(['code', 'message', 'details', 'requestId']),
        );
        expect(error.properties.details.type).toBe('array');
        expect(error.properties.requestId.type).toBe('string');
        expect(error.properties.requestId.format).toBeUndefined();
      }
    }
  });
});
