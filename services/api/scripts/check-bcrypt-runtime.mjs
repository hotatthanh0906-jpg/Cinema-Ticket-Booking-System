import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import bcrypt from 'bcrypt';
import { hashPassword, verifyPassword } from '../src/utils/password.js';

const require = createRequire(import.meta.url);
assert.equal(Number(process.versions.node.split('.')[0]), 22);
assert.equal(process.platform, 'linux');

// Synthetic input only: no account, database, password hash or token is logged.
const password = 'DockerSmoke123!';
const hash = await hashPassword(password);
assert.equal(bcrypt.getRounds(hash), 12);
assert.equal(await verifyPassword(password, hash), true);
assert.equal(await verifyPassword('DifferentSmoke123!', hash), false);
await assert.rejects(hashPassword('á'.repeat(37)), { code: 'VALIDATION_ERROR', status: 422 });

process.stdout.write(
  JSON.stringify({
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    bcrypt: require('bcrypt/package.json').version,
    cost: 12,
    result: 'passed',
  }) + '\n',
);
