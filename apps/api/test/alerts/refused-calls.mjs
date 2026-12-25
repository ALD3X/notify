import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  admin,
  clearAlerts,
  db,
  eventually,
  openAlerts,
  request,
  send,
  services,
} from '../service.mjs';

test("une demande d'envoi refusée se voit, puisque l'app ne regarde pas toujours la réponse", async () => {
  await clearAlerts();
  await send('app1', { userId: 'x', event: 'order.refunded' });
  await send('app1', { userId: 'x', event: 'order.refunded' });
  await send('app2', { userId: 'x', email: 'pas une adresse' });
  await eventually(async () => (await openAlerts()).length === 2, 'les deux alertes');
  const [unknown, refused] = await openAlerts();
  assert.deepEqual(
    [unknown.app, unknown.key, unknown.level, unknown.title],
    ['app1', 'unknown-event', 'error', "Aucun message n'est écrit pour l'événement « order.refunded »"],
  );
  assert.deepEqual([refused.app, refused.key, refused.level], ['app2', 'refused:call', 'warn']);
  assert.match(refused.detail, /Réponse donnée à l'app : email must be an email\.$/);
  // Une clé inconnue ne désigne aucune app.
  await request('POST', '/notify', { key: 'faux', body: {} });
  assert.equal((await openAlerts()).length, 2);

  // Écrire le message règle le problème.
  const message = (title) => ({ email: { title, body: '<p>x</p>' } });
  await admin('PUT', '/apps/app1/messages/order.refunded', message('Remboursement {{num}}'));
  assert.deepEqual((await openAlerts()).map((a) => a.app), ['app2']);

  // Accepté cette fois, mais avec un blanc à la place du numéro.
  const refund = (data) => send('app1', { userId: 'x', email: 'x@exemple.fr', event: 'order.refunded', data });
  await refund({ num: 42 });
  assert.equal((await openAlerts()).length, 1);
  await refund({ numero: 42 });
  const blanks = (await openAlerts()).find((a) => a.key === 'blanks');
  assert.match(blanks.detail, /^Pour « order\.refunded », il manque dans data : « num »\./);
  await admin('PUT', '/apps/app1/messages/order.refunded', message('Remboursement'));
  assert.deepEqual((await openAlerts()).map((a) => a.app), ['app2']);
  await admin('DELETE', '/apps/app1/messages/order.refunded');

  // L'autre se ferme faute de nouvelles, sans qu'on sache si l'app est corrigée.
  await db.query("UPDATE alerts SET last_at = now() - interval '25 hours'");
  await services.watcher.check();
  assert.deepEqual(await openAlerts(), []);
  const { rows } = (await admin('GET', '/alerts?state=resolved')).body;
  assert.deepEqual(
    rows.map((a) => [a.key, a.forgotten]).sort(),
    [['blanks', false], ['refused:call', true], ['unknown-event', false]],
  );
});
