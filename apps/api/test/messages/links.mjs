import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addDevice,
  admin,
  db,
  eventually,
  keys,
  pushes,
  request,
  send,
  settled,
} from '../service.mjs';
import { stateOf, write } from './setup.mjs';

// --- Liens ------------------------------------------------------------------------------

test("le push emporte l'adresse de la page à ouvrir", async () => {
  const push = { title: 'Colis', body: 'En route' };
  assert.equal((await write('colis', { push, link: ' /commandes/{{num}} ' })).status, 204);
  const saved = (await admin('GET', '/apps/app1')).body.messages.find((m) => m.event === 'colis');
  assert.equal(saved.link, '/commandes/{{num}}');

  await addDevice('app1', 'lien', 'ok-lien');
  await send('app1', { userId: 'lien', event: 'colis', data: { num: 'a/b' } });
  await settled('lien');
  const { data } = pushes.find((p) => p.ids.includes('ok-lien')).messages[0];
  assert.equal(data.link, '/commandes/a%2Fb');

  // Sans lien, rien ne change pour les apps.
  await write('colis', { push });
  await send('app1', { userId: 'lien', event: 'colis', idempotencyKey: 'sans-lien' });
  const sent = await eventually(() => pushes.filter((p) => p.ids.includes('ok-lien'))[1]);
  assert.deepEqual(Object.keys(sent.messages[0].data), ['event', 'notificationId']);
});

test("un lien inutilisable est refusé, ou signalé s'il vient de l'app", async () => {
  const push = { title: 'Colis', body: 'En route' };
  const { status, body } = await write('colis', { push, link: 'javascript:alert({{num}})' });
  assert.equal(status, 400);
  assert.match(body.message, /^Le lien commence par \//);

  await write('colis', { push, link: '{{adresse}}' });
  await send('app1', { userId: 'lien', event: 'colis', data: { adresse: 'www.a.fr' } });
  const { rows } = (await admin('GET', '/alerts?app=app1')).body;
  assert.match(
    rows.find((a) => a.key === 'blanks').detail,
    /^Pour « colis », il manque dans data : une adresse valable pour le lien\./,
  );
  assert.equal((await stateOf('lien')).link, '/commandes/a%2Fb');
  await request('DELETE', '/users', { key: keys.app1, body: { userId: 'lien' } });
  const left = await db.query("SELECT count(*)::int FROM notifications WHERE link IS NOT NULL");
  assert.equal(left.rows[0].count, 0, "le lien s'efface avec le reste du contenu");
});
