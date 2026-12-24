import assert from 'node:assert/strict';
import { createECDH, randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { parseWebPushKey } from '../../dist/web-push-key.js';

const pair = createECDH('prime256v1');
pair.generateKeys();
const publicKey = pair.getPublicKey('base64url');

test('accepte la clé publique que donne Firebase, espaces compris', () => {
  assert.equal(parseWebPushKey(publicKey), publicKey);
  assert.equal(parseWebPushKey(`  ${publicKey}\n`), publicKey);
});

test('explique ce qui ne va pas dans la clé collée', () => {
  for (const [text, expected] of [
    [pair.getPrivateKey('base64url').padStart(43, 'A'), /clé privée/],
    [publicKey.slice(0, 60), /incomplète/],
    ['', /incomplète/],
    [randomBytes(65).fill(1).toString('base64url'), /incomplète/], // la bonne taille, sans le B
    [`${publicKey.slice(0, 40)} ${publicKey.slice(40)}`, /incomplète/], // coupée par un espace
  ]) {
    assert.throws(
      () => parseWebPushKey(text),
      (e) => e.getStatus() === 400 && expected.test(e.message),
      text,
    );
  }
});
