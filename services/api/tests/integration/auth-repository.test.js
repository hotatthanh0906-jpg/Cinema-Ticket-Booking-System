import { randomUUID } from 'node:crypto';
import knex from 'knex';
import { afterAll, afterEach, beforeAll, expect, it } from 'vitest';
import { createKnexConfig } from '@cinema/shared/knex-config';
import { up as upCinemas } from '../../migrations/001_cinemas.js';
import { up as upUsers } from '../../migrations/002_users.js';
import { createAuthRepository } from '../../src/modules/auth/auth.repository.js';
import { createAuthService } from '../../src/modules/auth/auth.service.js';
import { hashOpaqueToken } from '../../src/utils/opaque-token.js';

const VERIFIED_AT = new Date('2030-01-01T00:00:00Z');
const EXPIRES_AT = new Date('2030-01-02T00:00:00Z');
const RAW_TOKEN = 'test-only-email-verification-token';
const schema = `auth_repo_test_${randomUUID().replaceAll('-', '')}`;
let bootstrap;
let db;
let repository;
let service;
let schemaCreated = false;

beforeAll(async () => {
  const connection = process.env.TEST_DATABASE_URL;
  let databaseName;
  try {
    databaseName = new URL(connection).pathname;
  } catch {
    // Do not expose a potentially secret connection string in test failures.
  }
  if (databaseName !== '/cinema_core_test') {
    throw new Error('Set TEST_DATABASE_URL to the cinema_core_test database.');
  }
  bootstrap = knex({ client: 'pg', connection });
  await bootstrap.schema.createSchema(schema);
  schemaCreated = true;
  db = knex(createKnexConfig({ connectionString: connection, dbSchema: schema, poolMax: 4 }));
  await db.transaction(async (trx) => {
    await trx.raw('SET LOCAL search_path TO ??, public', [schema]);
    await upCinemas(trx);
    await upUsers(trx);
  });
  const current = await db.raw('SELECT current_schema() AS current_schema');
  expect(current.rows[0].currentSchema).toBe(schema);
  repository = createAuthRepository(db);
  service = createAuthService({
    repository,
    webBaseUrl: 'https://cinema.example.test',
    sendEmailVerification: async () => {},
    now: () => VERIFIED_AT,
  });
});

afterEach(async () => {
  if (repository) {
    await db('user_tokens').delete();
    await db('users').delete();
  }
});

afterAll(async () => {
  await db?.destroy();
  try {
    if (schemaCreated) {
      // Only this file's random schema in cinema_core_test is ever removed.
      if (!/^auth_repo_test_[0-9a-f]{32}$/.test(schema)) {
        throw new Error('Unexpected auth repository test schema.');
      }
      await bootstrap.raw('DROP SCHEMA ?? CASCADE', [schema]);
    }
  } finally {
    await bootstrap?.destroy();
  }
});

function registration(userOverrides = {}, tokenOverrides = {}) {
  return {
    user: {
      email: `${randomUUID()}@example.test`,
      passwordHash: 'test-only-password-hash',
      fullName: 'Người dùng kiểm thử',
      role: 'customer',
      status: 'pending_verification',
      cinemaId: null,
      phone: null,
      ...userOverrides,
    },
    verificationToken: {
      purpose: 'email_verification',
      tokenHash: hashOpaqueToken(RAW_TOKEN),
      expiresAt: EXPIRES_AT,
      ...tokenOverrides,
    },
  };
}

it('commits a user and verification token with real camelCase/snake_case mappings', async () => {
  const input = registration();
  const user = await repository.createUserWithVerificationToken(input);
  expect(user).toMatchObject({
    email: input.user.email,
    passwordHash: input.user.passwordHash,
    fullName: input.user.fullName,
    status: 'pending_verification',
    emailVerifiedAt: null,
  });
  expect(user).not.toHaveProperty('password_hash');
  const token = await db('user_tokens').where({ userId: user.id }).first();
  expect(token).toMatchObject({ ...input.verificationToken, userId: user.id, usedAt: null });
  expect(token).not.toHaveProperty('token_hash');
  expect(await repository.findUserByEmail(input.user.email.toUpperCase())).toEqual(user);
  expect(await repository.findUserByEmail('missing@example.test')).toBeUndefined();
});

it('maps concurrent case-insensitive email duplicates to one EMAIL_TAKEN error', async () => {
  const attempts = await Promise.allSettled([
    repository.createUserWithVerificationToken(registration({ email: 'Student@example.test' })),
    repository.createUserWithVerificationToken(
      registration({ email: 'student@EXAMPLE.test' }, { tokenHash: 'test-only-second-token-hash' }),
    ),
  ]);
  expect(attempts.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  expect(attempts.filter((result) => result.status === 'rejected')).toEqual([
    expect.objectContaining({
      reason: expect.objectContaining({ code: 'EMAIL_TAKEN', status: 409 }),
    }),
  ]);
  expect(await db('users')).toHaveLength(1);
  expect(await db('user_tokens')).toHaveLength(1);
});

it('rolls back a new user if inserting its token violates UNIQUE', async () => {
  await repository.createUserWithVerificationToken(registration());
  const second = registration();
  await expect(repository.createUserWithVerificationToken(second)).rejects.toMatchObject({
    code: '23505',
  });
  expect(await repository.findUserByEmail(second.user.email)).toBeUndefined();
  expect(await db('users')).toHaveLength(1);
  expect(await db('user_tokens')).toHaveLength(1);
});

it('rolls back a new user if its token is missing a required purpose', async () => {
  const input = registration({}, { purpose: null });
  await expect(repository.createUserWithVerificationToken(input)).rejects.toMatchObject({
    code: '23502',
  });
  expect(await repository.findUserByEmail(input.user.email)).toBeUndefined();
  expect(await db('user_tokens')).toHaveLength(0);
});

it('commits repository.transaction before returning its callback result', async () => {
  const user = await repository.createUserWithVerificationToken(registration());
  const tokenHash = 'test-only-extra-token-hash';
  const result = await repository.transaction(async (transactionRepository) => {
    await transactionRepository.createUserToken({
      userId: user.id,
      purpose: 'password_reset',
      tokenHash,
      expiresAt: EXPIRES_AT,
    });
    return 'committed';
  });
  expect(result).toBe('committed');
  expect(await db('user_tokens').where({ tokenHash }).first()).toBeDefined();
});

it('rolls back repository.transaction when its callback fails', async () => {
  const user = await repository.createUserWithVerificationToken(registration());
  const tokenHash = 'test-only-rolled-back-token-hash';
  const failure = new Error('test-only-transaction-failure');
  await expect(
    repository.transaction(async (transactionRepository) => {
      await transactionRepository.createUserToken({
        userId: user.id,
        purpose: 'password_reset',
        tokenHash,
        expiresAt: EXPIRES_AT,
      });
      throw failure;
    }),
  ).rejects.toBe(failure);
  expect(await db('user_tokens').where({ tokenHash }).first()).toBeUndefined();
});

it.each([
  ['findUserByEmailForUpdate', ['missing@example.test']],
  ['findUserTokenByHashForUpdate', ['test-only-missing-hash']],
  ['createUserToken', [{}]],
  ['markEmailVerified', [{}]],
])('%s refuses to run outside a transaction', async (method, args) => {
  await expect(Promise.resolve().then(() => repository[method](...args))).rejects.toThrow(
    'Thao tác này yêu cầu transaction',
  );
});

it.each(['user', 'token'])(
  'FOR UPDATE actually locks the %s row across connections',
  async (row) => {
    const user = await repository.createUserWithVerificationToken(registration());
    const find = (transactionRepository) =>
      row === 'user'
        ? transactionRepository.findUserByEmailForUpdate(user.email)
        : transactionRepository.findUserTokenByHashForUpdate(hashOpaqueToken(RAW_TOKEN));
    let unlock;
    let notifyLocked;
    const release = new Promise((resolve) => {
      unlock = resolve;
    });
    const locked = new Promise((resolve) => {
      notifyLocked = resolve;
    });
    const holder = repository.transaction(async (transactionRepository) => {
      const found = await find(transactionRepository);
      notifyLocked();
      await release;
      return found;
    });
    try {
      await Promise.race([locked, holder]);
      await expect(
        db.transaction(async (trx) => {
          await trx.raw("SET LOCAL lock_timeout = '150ms'");
          await find(createAuthRepository(trx));
        }),
      ).rejects.toMatchObject({ code: '55P03' });
    } finally {
      unlock();
      await holder;
    }
  },
);

it('allows only one of two concurrent verification requests to consume a token', async () => {
  const user = await repository.createUserWithVerificationToken(registration());
  const attempts = await Promise.allSettled([
    service.verifyEmail({ token: RAW_TOKEN }),
    service.verifyEmail({ token: RAW_TOKEN }),
  ]);
  expect(attempts.filter((result) => result.status === 'fulfilled')).toHaveLength(1);
  expect(attempts.filter((result) => result.status === 'rejected')).toEqual([
    expect.objectContaining({
      reason: expect.objectContaining({ code: 'INVALID_TOKEN', status: 401 }),
    }),
  ]);
  expect(await repository.findUserByEmail(user.email)).toMatchObject({
    status: 'active',
    emailVerifiedAt: VERIFIED_AT,
  });
  expect(await db('user_tokens').where({ userId: user.id }).first()).toMatchObject({
    usedAt: VERIFIED_AT,
  });
});

it.each(['active', 'locked'])('email verification preserves account status %s', async (status) => {
  const user = await repository.createUserWithVerificationToken(registration({ status }));
  await service.verifyEmail({ token: RAW_TOKEN });
  expect(await repository.findUserByEmail(user.email)).toMatchObject({
    status,
    emailVerifiedAt: VERIFIED_AT,
  });
});

it.each([
  [{ expiresAt: VERIFIED_AT }, 'TOKEN_EXPIRED'],
  [{ usedAt: new Date('2029-12-31T00:00:00Z') }, 'INVALID_TOKEN'],
  [{ purpose: 'password_reset' }, 'INVALID_TOKEN'],
])('rejects an unusable verification token without changing the user', async (overrides, code) => {
  const user = await repository.createUserWithVerificationToken(registration({}, overrides));
  const before = await db('user_tokens').where({ userId: user.id }).first();
  await expect(service.verifyEmail({ token: RAW_TOKEN })).rejects.toMatchObject({
    code,
    status: 401,
  });
  expect(await repository.findUserByEmail(user.email)).toEqual(user);
  expect(await db('user_tokens').where({ id: before.id }).first()).toEqual(before);
});

it('rejects an unknown verification token', async () => {
  await expect(service.verifyEmail({ token: RAW_TOKEN })).rejects.toMatchObject({
    code: 'INVALID_TOKEN',
    status: 401,
  });
});

it('does not consume a token when markEmailVerified receives a different owner', async () => {
  const user = await repository.createUserWithVerificationToken(registration());
  const token = await db('user_tokens').where({ userId: user.id }).first();
  await expect(
    repository.transaction((transactionRepository) =>
      transactionRepository.markEmailVerified({
        userId: randomUUID(),
        tokenId: token.id,
        verifiedAt: VERIFIED_AT,
      }),
    ),
  ).rejects.toMatchObject({ code: 'INVALID_TOKEN', status: 401 });
  expect(await db('user_tokens').where({ id: token.id }).first()).toEqual(token);
  expect(await repository.findUserByEmail(user.email)).toEqual(user);
});

it('rolls back token consumption when the subsequent SQL user update fails', async () => {
  const user = await repository.createUserWithVerificationToken(registration());
  await expect(
    db.transaction(async (trx) => {
      // This temporary constraint and the failed activation are both rolled back.
      await trx.schema.alterTable('users', (table) => {
        table.check("status <> 'active'", [], 'test_reject_activation');
      });
      const transactionService = createAuthService({
        repository: createAuthRepository(trx),
        webBaseUrl: 'https://cinema.example.test',
        now: () => VERIFIED_AT,
      });
      await transactionService.verifyEmail({ token: RAW_TOKEN });
    }),
  ).rejects.toMatchObject({ code: '23514' });
  expect(await repository.findUserByEmail(user.email)).toEqual(user);
  expect(await db('user_tokens').where({ userId: user.id }).first()).toMatchObject({
    usedAt: null,
  });
});

it('resending creates another usable token without invalidating the existing token', async () => {
  const user = await repository.createUserWithVerificationToken(registration());
  await service.resendVerification({ email: user.email.toUpperCase() });
  const tokens = await db('user_tokens').where({ userId: user.id });
  expect(tokens).toHaveLength(2);
  expect(tokens.every((token) => token.usedAt === null)).toBe(true);
  expect(new Set(tokens.map((token) => token.tokenHash)).size).toBe(2);
  await service.verifyEmail({ token: RAW_TOKEN });
  expect(await repository.findUserByEmail(user.email)).toMatchObject({ status: 'active' });
});
