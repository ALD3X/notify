import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { admin, keys, mailsTo, request, settled } from '../service.mjs';
import { always, closed, mail, stateOf } from './setup.mjs';

test("un envoi programmé part à la date demandée, et s'annule d'ici là", async () => {
  const at = new Date(Date.now() + 1_500);
  const { body } = await mail('rappel', { sendAt: at.toISOString() });
  assert.equal(body[0].dueAt, at.toISOString());
  await sleep(700);
  assert.deepEqual(mailsTo('rappel@exemple.fr'), []);
  await settled('rappel');
  const sent = await stateOf('rappel');
  assert.ok(sent.sent_at >= at && sent.sent_at - at < 3_000, `parti ${sent.sent_at - at} ms après`);

  const cancel = async (idempotencyKey, key = keys.app1) =>
    (await request('DELETE', '/notify', { key, body: { idempotencyKey } })).body;
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
  const idempotencyKey = randomUUID();
  await mail('annule', { sendAt: tomorrow, idempotencyKey });
  assert.deepEqual(await cancel(idempotencyKey, keys.app2), { canceled: 0 }, 'une autre app');
  assert.deepEqual(await cancel(idempotencyKey), { canceled: 1 });
  assert.deepEqual(await cancel(idempotencyKey), { canceled: 0 });
  assert.equal((await stateOf('annule')).error, "Annulé par l'app");
  // Redemandé avec la même clé, il reste annulé.
  assert.equal((await mail('annule', { idempotencyKey })).body[0].status, 'canceled');

  // La durée d'intérêt court à partir de la date demandée.
  await mail('duree', { sendAt: tomorrow, ttl: 600 });
  const { expires_at, send_at } = await stateOf('duree');
  assert.equal(expires_at - send_at, 600_000);

  // Une date passée n'attend pas. Une date sans fuseau ou trop lointaine est refusée.
  assert.equal((await mail('hier', { sendAt: '2026-01-01T09:00:00Z' })).body[0].dueAt, undefined);
  assert.equal((await settled('hier')).email.status, 'sent');
  const refused = async (sendAt) => (await mail('x', { sendAt })).status;
  assert.equal(await refused('2027-01-04T09:00:00'), 400);
  assert.equal(await refused('demain'), 400);
  assert.equal(await refused('2199-01-01T09:00:00Z'), 400);
  assert.equal(await refused('2027-13-45T09:00:00Z'), 400);
});

test('un essai depuis le dashboard part à toute heure', async () => {
  await closed();
  const { body } = await admin('POST', '/apps/app1/messages/mail/test', { email: 'essai@exemple.fr' });
  assert.deepEqual(body.results, [{ channel: 'email', status: 'sent', error: null }]);
  await always();
});

test('les horaires impossibles sont refusés, et minuit est la fin de la journée', async () => {
  const set = async (from, to) => (await admin('PUT', '/apps/app1/hours', { from, to })).status;
  assert.equal(await set('18:00', '08:00'), 400);
  assert.equal(await set('08:00', '08:00'), 400);
  assert.equal(await set('08:00', null), 400);
  assert.equal(await set('8h', '18h'), 400);
  assert.equal(await set('12:00', '00:00'), 204);
  assert.deepEqual((await admin('GET', '/apps/app1')).body.hours, { from: '12:00', to: '24:00' });
  assert.equal((await admin('PUT', '/apps/inconnue/hours', { from: null, to: null })).status, 404);
  await always();
});
