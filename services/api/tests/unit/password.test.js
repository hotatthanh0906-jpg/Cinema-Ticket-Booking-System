import { beforeAll, describe, expect, it } from 'vitest';
import bcrypt from 'bcrypt';
import {
  hashPassword,
  verifyPassword,
} from '../../src/utils/password.js';

const TEST_PASSWORD = '  abc12345  ';

describe('password helpers', () => {
  let passwordHash;

  beforeAll(async () => {
    passwordHash = await hashPassword(TEST_PASSWORD);
  });

  it('tạo hash với cost 12', () => {
    expect(passwordHash).not.toBe(TEST_PASSWORD);
    expect(bcrypt.getRounds(passwordHash)).toBe(12);
  });

  it('đối chiếu đúng mật khẩu', async () => {
    expect(await verifyPassword(TEST_PASSWORD, passwordHash)).toBe(true);
  });

  it('từ chối mật khẩu sai', async () => {
    expect(await verifyPassword('different123', passwordHash)).toBe(false);
  });

  it('coi khoảng trắng là một phần của mật khẩu', async () => {
    expect(
      await verifyPassword(TEST_PASSWORD.trim(), passwordHash),
    ).toBe(false);
  });

  it('tạo hash khác nhau khi băm cùng mật khẩu', async () => {
    const anotherHash = await hashPassword(TEST_PASSWORD);

    expect(anotherHash).not.toBe(passwordHash);
    expect(await verifyPassword(TEST_PASSWORD, anotherHash)).toBe(true);
  });

  it('hỗ trợ mật khẩu Unicode đúng 72 byte', async () => {
    const password = 'á'.repeat(35) + 'a1';
    const hash = await hashPassword(password);

    expect(await verifyPassword(password, hash)).toBe(true);
  });

  it.each([
    ['chuỗi rỗng', ''],
    ['dữ liệu kiểu số', 12345678],
    ['ASCII vượt 72 byte', 'a'.repeat(72) + '1'],
    ['Unicode vượt 72 byte', 'á'.repeat(35) + 'ab1'],
  ])('từ chối %s ở cả hai hàm', async (_name, input) => {
    const expectedError = {
      code: 'VALIDATION_ERROR',
      status: 422,
      details: [
        {
          field: 'password',
          message: expect.any(String),
        },
      ],
    };

    await expect(hashPassword(input)).rejects.toMatchObject(expectedError);
    await expect(
      verifyPassword(input, passwordHash),
    ).rejects.toMatchObject(expectedError);
  });
});