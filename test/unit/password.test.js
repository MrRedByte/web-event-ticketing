import test from 'node:test';
import assert from 'node:assert/strict';
import { hashPassword, verifyPassword } from '../../src/auth/password.js';

test('passwords are hashed with a salt and never stored in plaintext', async () => {
  const password = 'CorrectHorseBatteryStaple';
  const first = await hashPassword(password);
  const second = await hashPassword(password);

  assert.match(first, /^scrypt\$[0-9a-f]{32}\$[0-9a-f]{128}$/);
  assert.notEqual(first, second, 'random salts must produce different hashes');
  assert.equal(first.includes(password), false);
});

test('correct passwords verify and wrong passwords do not', async () => {
  const hash = await hashPassword('User123!');
  assert.equal(await verifyPassword('User123!', hash), true);
  assert.equal(await verifyPassword('user123!', hash), false);
  assert.equal(await verifyPassword('', hash), false);
});

test('malformed stored hashes fail safely', async () => {
  assert.equal(await verifyPassword('anything', 'plaintext'), false);
  assert.equal(await verifyPassword('anything', 'scrypt$abc'), false);
  assert.equal(await verifyPassword('anything', null), false);
  assert.equal(await verifyPassword('anything', 'md5$abc$def'), false);
  assert.equal(await verifyPassword('anything', 'scrypt$abcd$ff'), false);
});
