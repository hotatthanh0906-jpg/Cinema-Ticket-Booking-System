import crypto from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { decodePemFromEnv, timingSafeCompare } from '../src/service-auth.js';

describe('API key comparison input contract', () => {
  it.each([
    ['test-only-key', 'test-only-key', true],
    ['test-only-key', 'test-only-kex', false],
    ['short', 'test-only-key', false],
    ['', 'test-only-key', false],
    ['test-only-key', '', false],
    [undefined, 'test-only-key', false],
    [null, 'test-only-key', false],
    [123, 'test-only-key', false],
    ['khóa-thử', 'khóa-thử', true],
    ['é', 'aa', false],
    [' test-only-key', 'test-only-key', false],
  ])('compares %j and %j as %s', (provided, expected, matches) => {
    expect(timingSafeCompare(provided, expected)).toBe(matches);
  });
});

describe('service public-key configuration format', () => {
  const { publicKey } = crypto.generateKeyPairSync('ed25519');
  const pem = publicKey.export({ type: 'spki', format: 'pem' });

  it('accepts raw, escaped-newline and base64 environment formats', () => {
    expect(decodePemFromEnv(pem)).toBe(pem.trim());
    expect(decodePemFromEnv(pem.replaceAll('\n', '\\n'))).toBe(
      pem.replaceAll('\n', '\\n').trim().replaceAll('\\n', '\n'),
    );
    expect(decodePemFromEnv(Buffer.from(pem).toString('base64'))).toBe(pem.trim());
  });

  it.each([undefined, null, '', '   ', 'not-a-pem'])(
    'rejects invalid configuration %j',
    (value) => {
      expect(() => decodePemFromEnv(value)).toThrow(Error);
    },
  );
});
