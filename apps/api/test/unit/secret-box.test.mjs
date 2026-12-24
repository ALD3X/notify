import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { beforeEach, test } from 'node:test';
import { SecretBox } from '../../dist/secret-box.js';

const newKey = () => (process.env.ENCRYPTION_KEY = randomBytes(32).toString('base64'));
beforeEach(newKey);

test('relit ce qui a été chiffré, sans jamais donner deux fois le même résultat', () => {
  const box = SecretBox.fromEnv();
  const [one, two] = [box.seal('clé privée', 'app1'), box.seal('clé privée', 'app1')];
  assert.notDeepEqual(one, two);
  assert.ok(!one.includes('clé privée'));
  assert.equal(box.open(one, 'app1'), 'clé privée');
  assert.equal(box.open(two, 'app1'), 'clé privée');
});

test("refuse un secret d'une autre app, modifié ou coupé", () => {
  const box = SecretBox.fromEnv();
  const sealed = box.seal('clé privée', 'app1');
  assert.throws(() => box.open(sealed, 'app2'));
  for (const position of [0, 12, sealed.length - 1]) {
    const altered = Buffer.from(sealed);
    altered[position] ^= 1;
    assert.throws(() => box.open(altered, 'app1'), `octet ${position}`);
  }
  assert.throws(() => box.open(sealed.subarray(0, -1), 'app1'));
});

test('refuse un secret chiffré avec une autre ENCRYPTION_KEY', () => {
  const sealed = SecretBox.fromEnv().seal('clé privée', 'app1');
  newKey();
  assert.throws(() => SecretBox.fromEnv().open(sealed, 'app1'));
});

test("sans ENCRYPTION_KEY, il n'y a pas de coffre. Trop courte, elle est refusée", () => {
  process.env.ENCRYPTION_KEY = '';
  assert.equal(SecretBox.fromEnv(), null);
  process.env.ENCRYPTION_KEY = randomBytes(16).toString('base64');
  assert.throws(() => SecretBox.fromEnv(), /32 octets/);
});
