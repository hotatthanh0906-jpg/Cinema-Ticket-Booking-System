import { randomUUID } from 'node:crypto';
import bcrypt from 'bcrypt';
import pino from 'pino';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { up as upCinemas } from '../../migrations/001_cinemas.js';
import { up as upUsers } from '../../migrations/002_users.js';
import { up as upCatalog } from '../../migrations/003_catalog.js';
import { seed as seedCatalog } from '../../seeds/01_catalog.js';
import { seed as seedUsers } from '../../seeds/02_users.js';
import { createAuthDependencies } from '../../src/create-auth-dependencies.js';
import { createServerApp } from '../../src/create-server-app.js';
import { loadRefreshConfig } from '../../src/config/refresh-config.js';
import { hashPassword, verifyPassword } from '../../src/utils/password.js';
import { createCatalogTestDb } from '../helpers/catalog-test-db.js';
import { JWT_CONFIG, ORIGIN } from '../helpers/refresh-fixture.js';

const PASSWORD = 'SeedUsers123!';
const OTHER_PASSWORD = 'ChangedSeed456!';
const EXPECTED_USERS = [
  ['admin@cinema.test', 'admin', null],
  ['manager.hcm@cinema.test', 'manager', 'Cinema Quận 1'],
  ['staff.hcm@cinema.test', 'staff', 'Cinema Quận 1'],
  ['manager.hn@cinema.test', 'manager', 'Cinema Cầu Giấy'],
  ['staff.hn@cinema.test', 'staff', 'Cinema Cầu Giấy'],
  ['an@example.test', 'customer', null],
  ['binh@example.test', 'customer', null],
];
let db, trx;

beforeAll(() => {
  db = createCatalogTestDb();
});

beforeEach(async () => {
  vi.stubEnv('SEED_DEMO_PASSWORD', PASSWORD);
  trx = await db.transaction();
  const schema = `seed_users_${randomUUID().replaceAll('-', '')}`;
  await trx.schema.createSchema(schema);
  await trx.raw('SET LOCAL search_path TO ??, public', [schema]);
  await upCinemas(trx);
  await upUsers(trx);
  await trx('cinemas').insert([{ name: 'Cinema Quận 1' }, { name: 'Cinema Cầu Giấy' }]);
});

afterEach(async () => {
  await trx?.rollback();
  trx = undefined;
  vi.unstubAllEnvs();
});

afterAll(async () => {
  await db?.destroy();
});

async function users() {
  return trx('users').select('*').orderBy('email');
}

it('chạy 01_catalog rồi 02_users hai lần: đủ 7 tài khoản active, đúng rạp và đăng nhập thật', async () => {
  await upCatalog(trx);
  await seedCatalog(trx);
  await seedUsers(trx);
  const first = await users();
  await seedUsers(trx);
  expect(await users()).toEqual(first);
  expect(first).toHaveLength(7);

  const cinemas = await trx('cinemas').select('id', 'name');
  const cinemaIds = new Map(cinemas.map(({ id, name }) => [name, id]));
  const notificationClient = { sendEmailVerification: vi.fn(), sendPasswordReset: vi.fn() };
  const logger = pino({ level: 'silent' });
  const auth = await createAuthDependencies({
    db: trx,
    logger,
    jwtConfig: JWT_CONFIG,
    notificationClient,
    webBaseUrl: ORIGIN,
    refreshConfig: loadRefreshConfig({
      REFRESH_TOKEN_TTL_DAYS: '7',
      COOKIE_SECURE: 'false',
      ALLOWED_ORIGINS: ORIGIN,
    }),
  });
  const { app } = createServerApp({ db: trx, logger, jwtConfig: JWT_CONFIG, auth });

  for (const [email, role, cinemaName] of EXPECTED_USERS) {
    const account = first.find((row) => row.email === email);
    const cinemaId = cinemaName ? cinemaIds.get(cinemaName) : null;
    expect(account).toMatchObject({ role, cinemaId, status: 'active' });
    expect(account.emailVerifiedAt).toBeInstanceOf(Date);
    expect(account.passwordHash).not.toBe(PASSWORD);
    expect(bcrypt.getRounds(account.passwordHash)).toBe(12);

    const response = await request(app)
      .post('/api/v1/auth/login')
      .send({ email, password: PASSWORD })
      .expect(200);
    expect(response.body.data.user).toMatchObject({ id: account.id, email, role, cinemaId });
    expect(response.body.data.user).not.toHaveProperty('passwordHash');
    expect(response.headers['set-cookie'].some((cookie) => cookie.includes('HttpOnly'))).toBe(true);
    const profile = await request(app)
      .get('/api/v1/users/me')
      .auth(response.body.data.accessToken, { type: 'bearer' })
      .expect(200);
    expect(profile.body.data).toMatchObject({ id: account.id, role, cinemaId });
  }
  expect(await trx('refresh_tokens')).toHaveLength(7);
  expect(await trx('user_tokens')).toHaveLength(0);
  expect(notificationClient.sendEmailVerification).not.toHaveBeenCalled();
});

it('giữ nguyên tài khoản email trùng khác hoa/thường, kể cả mật khẩu, role, hồ sơ và khóa', async () => {
  const [cinema] = await trx('cinemas').where({ name: 'Cinema Cầu Giấy' });
  const [existing] = await trx('users')
    .insert({
      email: 'ADMIN@CINEMA.TEST',
      passwordHash: await hashPassword(OTHER_PASSWORD),
      fullName: 'Tên đã sửa',
      phone: '+84901234567',
      role: 'manager',
      cinemaId: cinema.id,
      status: 'locked',
      failedLoginCount: 4,
      lockedUntil: new Date('2030-01-01T00:00:00Z'),
      emailVerifiedAt: null,
      createdAt: new Date('2020-01-01T00:00:00Z'),
      updatedAt: new Date('2020-02-01T00:00:00Z'),
    })
    .returning('*');
  await seedUsers(trx);
  await seedUsers(trx);
  expect(await trx('users').where({ id: existing.id }).first()).toEqual(existing);
  expect(await users()).toHaveLength(7);
  expect(await verifyPassword(OTHER_PASSWORD, existing.passwordHash)).toBe(true);
  expect(await verifyPassword(PASSWORD, existing.passwordHash)).toBe(false);
});

it('đổi SEED_DEMO_PASSWORD chỉ áp dụng cho tài khoản còn thiếu, không reset tài khoản cũ', async () => {
  await seedUsers(trx);
  const first = await users();
  await trx('users').where({ email: 'binh@example.test' }).delete();
  vi.stubEnv('SEED_DEMO_PASSWORD', OTHER_PASSWORD);
  await seedUsers(trx);
  const after = await users();
  expect(after.filter(({ email }) => email !== 'binh@example.test')).toEqual(
    first.filter(({ email }) => email !== 'binh@example.test'),
  );
  expect(after).toHaveLength(7);
  const added = after.find(({ email }) => email === 'binh@example.test');
  expect(await verifyPassword(OTHER_PASSWORD, added.passwordHash)).toBe(true);
  expect(await verifyPassword(PASSWORD, added.passwordHash)).toBe(false);
});

it('không thay đổi tài khoản ngoài danh sách demo', async () => {
  const [other] = await trx('users')
    .insert({
      email: 'other@example.test',
      fullName: 'Tài khoản cũ',
      passwordHash: 'test-only-hash',
    })
    .returning('*');
  await seedUsers(trx);
  await seedUsers(trx);
  expect(await users()).toHaveLength(8);
  expect(await trx('users').where({ id: other.id }).first()).toEqual(other);
});

it('thiếu rạp mẫu thì báo chạy 01_catalog trước và không thêm tài khoản dở dang', async () => {
  await trx('cinemas').where({ name: 'Cinema Cầu Giấy' }).delete();
  await expect(seedUsers(trx)).rejects.toThrow('01_catalog.js');
  expect(await users()).toHaveLength(0);
});

it('chạy lại khi đủ tài khoản không phụ thuộc tên rạp đã được quản trị đổi', async () => {
  await seedUsers(trx);
  const first = await users();
  await trx('cinemas').where({ name: 'Cinema Quận 1' }).update({ name: 'Tên rạp mới' });
  await seedUsers(trx);
  expect(await users()).toEqual(first);
});

it.each([
  undefined,
  '',
  'short1',
  'onlyletters',
  '12345678',
  `${'a'.repeat(72)}1`,
  `${'á'.repeat(36)}1`,
])(
  'từ chối SEED_DEMO_PASSWORD không hợp lệ (case %#), không lộ giá trị và không ghi DB',
  async (password) => {
    vi.stubEnv('SEED_DEMO_PASSWORD', password);
    await expect(seedUsers(trx)).rejects.toThrow(
      'SEED_DEMO_PASSWORD phải hợp lệ theo quy tắc mật khẩu đăng ký.',
    );
    expect(await users()).toHaveLength(0);
  },
);
