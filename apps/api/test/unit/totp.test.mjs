import assert from 'node:assert/strict';
import { test } from 'node:test';
import { codeOf, findStep, newSecret, stepAt } from '../../dist/admin/totp.js';

test('donne les codes de la RFC 6238', () => {
  const secret = 'GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ'; // « 12345678901234567890 »
  for (const [seconds, code] of [
    [59, '287082'],
    [1111111109, '081804'],
    [1234567890, '005924'],
    [20000000000, '353130'],
  ]) {
    assert.equal(codeOf(secret, stepAt(seconds * 1_000)), code);
  }
});

test('accepte 30 secondes d’écart, pas plus', () => {
  const secret = newSecret();
  assert.match(secret, /^[A-Z2-7]{32}$/);
  const now = Date.now();
  const step = stepAt(now);
  assert.equal(findStep(secret, codeOf(secret, step + 1), now), step + 1);
  assert.equal(findStep(secret, codeOf(secret, step - 1), now), step - 1);
  assert.equal(findStep(secret, codeOf(secret, step - 2), now) === step - 2, false);
});
