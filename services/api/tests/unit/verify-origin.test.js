import { describe, expect, it, vi } from 'vitest';
import { createVerifyOrigin } from '../../src/middlewares/verify-origin.js';

describe('verifyOrigin', () => {
  const allowed = ['https://cinema.example.test', 'http://localhost:5173'];
  it.each([
    ...allowed,
    undefined,
    '',
    'null',
    'https://other.test',
    'https://cinema.example.test.evil.test',
    'http://cinema.example.test',
    'https://cinema.example.test/path',
    'https://cinema.example.test:444',
  ])('kiểm tra Origin %s', (origin) => {
    const next = vi.fn();
    const get = vi.fn().mockReturnValue(origin);
    createVerifyOrigin(allowed)({ get }, {}, next);
    expect(get).toHaveBeenCalledWith('Origin');
    if (allowed.includes(origin)) expect(next).toHaveBeenCalledWith();
    else
      expect(next).toHaveBeenCalledWith(
        expect.objectContaining({ status: 403, code: 'ORIGIN_NOT_ALLOWED' }),
      );
  });
});
