import assert from 'node:assert/strict';
import { test } from 'node:test';
import { hashPassword, verifyPassword } from '../../dist/admin/password.js';
import { generateKey, hashKey } from '../../dist/api-key.js';

test('chaque clé est unique, et son empreinte ne la dévoile pas', () => {
  const [one, two] = [generateKey(), generateKey()];
  assert.notEqual(one.key, two.key);
  assert.match(one.key, /^ntf_[\w-]{43}$/);
  assert.equal(one.hint, one.key.slice(0, 9));
  assert.equal(one.hash, hashKey(one.key));
  assert.ok(!one.hash.includes(one.key.slice(4)));
});

test('reconnaît le bon mot de passe et lui seul', async () => {
  const [one, two] = await Promise.all([hashPassword('Été 2026'), hashPassword('Été 2026')]);
  assert.notEqual(one, two); // le sel change à chaque fois
  assert.equal(await verifyPassword('Été 2026', one), true);
  assert.equal(await verifyPassword('été 2026', one), false);
  assert.equal(await verifyPassword('', one), false);
});
