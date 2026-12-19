import { Buffer } from 'node:buffer';
import { describe, expect, it } from 'vitest';
import {
  generateOpaqueToken,
  hashOpaqueToken,
} from '../../src/utils/opaque-token.js';

describe('opaque token helpers', () => {
  it('sinh token base64url chứa 32 byte', () => {
    const token = generateOpaqueToken();

    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(Buffer.from(token, 'base64url').byteLength).toBe(32);
  });

  it('sinh token mới trong mỗi lần gọi', () => {
    const firstToken = generateOpaqueToken();
    const secondToken = generateOpaqueToken();

    expect(firstToken).not.toBe(secondToken);
  });

  it('băm đúng SHA-256 và trả chuỗi hex', () => {
    expect(hashOpaqueToken('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
  });

  it('giữ nguyên khoảng trắng khi băm token', () => {
    expect(hashOpaqueToken(' test-only-token ')).not.toBe(
      hashOpaqueToken('test-only-token'),
    );
  });

  it.each([
    ['chuỗi rỗng', ''],
    ['null', null],
    ['undefined', undefined],
    ['số', 123],
  ])('từ chối token là %s', (_name, token) => {
    expect(() => hashOpaqueToken(token)).toThrow(TypeError);
  });
});