import assert from 'node:assert/strict';
import { test } from 'node:test';
import { diagnose, explain } from '../../dist/fcm-errors.js';

test("oublie l'appareil quand l'app a été désinstallée", () => {
  for (const code of [
    'messaging/installation-id-not-registered',
    'messaging/registration-token-not-registered',
  ]) {
    assert.deepEqual(diagnose({ code, message: 'x' }), { gone: true, retry: false, reason: code });
  }
});

test('réessaie une panne passagère, pas une erreur définitive', () => {
  const retry = (code) => diagnose({ code, message: 'détail' }).retry;
  assert.equal(retry('messaging/server-unavailable'), true);
  assert.equal(retry('app/network-timeout'), true);
  assert.equal(retry('messaging/invalid-argument'), false);
  assert.equal(retry('messaging/third-party-auth-error'), false);
  assert.equal(retry('ENOTFOUND'), true); // le réseau, pas Firebase
  assert.equal(diagnose(undefined).retry, true); // Firebase n'a rien expliqué
});

test("une clé refusée par Google n'est pas réessayée, même avec un code passager", () => {
  for (const [message, expected] of [
    ['failed to fetch a valid token: "invalid_grant"', /révoqué ou supprimé/],
    ['invalid_grant: Token must be used within a reasonable timeframe', /horloge/],
    ['Firebase Cloud Messaging API has not been used in project 1', /désactivée/],
    ["Permission 'cloudmessaging.messages.create' denied", /pas le droit/],
  ]) {
    const { gone, retry, reason } = diagnose({ code: 'app/invalid-credential', message });
    assert.deepEqual([gone, retry], [false, false], message);
    assert.match(reason, expected);
  }
});

test('coupe les messages interminables', () => {
  const { reason } = diagnose({ code: 'messaging/invalid-argument', message: 'x'.repeat(5_000) });
  assert.equal(reason, `${'x'.repeat(300)} (messaging/invalid-argument)`);
});

test("l'assistant distingue un refus de Google d'une panne", () => {
  for (const [error, expected] of [
    [{ code: 400, message: 'invalid_grant: Invalid JWT Signature.' }, /^Google refuse cette clé : /],
    [{ code: 'ENOTFOUND', message: 'getaddrinfo' }, /^Google ne répond pas/],
    [{ code: 'app/network-timeout' }, /^Google ne répond pas/],
    [{ code: 'messaging/installation-id-not-registered' }, /ne reconnaît pas encore/],
  ]) {
    const shown = explain(error, 'cette clé');
    assert.equal(shown.getStatus(), 400);
    assert.match(shown.message, expected);
  }
});
