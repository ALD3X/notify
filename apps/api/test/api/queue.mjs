import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  addDevice,
  cli,
  db,
  keys,
  pushes,
  request,
  saveKeyFile,
  send,
  services,
  settled,
} from '../service.mjs';

test('chaque app a ses appareils et sa clé Firebase, remplaçable à chaud', async () => {
  await addDevice('app1', 'u7', 'ok-app1-u7');
  await addDevice('app2', 'u7', 'ok-app2-u7');
  await send('app2', { userId: 'u7' });
  await settled('u7');
  let calls = pushes.filter((p) => p.ids.some((t) => t.endsWith('u7')));
  assert.deepEqual(calls.map((c) => [c.project, c.ids]), [['app2-prod', ['ok-app2-u7']]]);

  saveKeyFile('app2', 'app2-nouveau');
  await send('app2', { userId: 'u7' });
  await sleep(500);
  calls = pushes.filter((p) => p.ids.some((t) => t.endsWith('u7')));
  assert.equal(calls.at(-1).project, 'app2-nouveau');
});

test('remet en file un message perdu par Redis et efface les vieux contenus', async () => {
  const insert = (userId, status, age) =>
    db.query(
      `INSERT INTO notifications
         (app_id, user_id, event, channel, idempotency_key, recipient, title, body, status, created_at)
       VALUES ('app1', $1, 'order.shipped', 'email', $1, $1 || '@exemple.fr', 'Objet', 'Corps', $2,
         now() - $3::interval)`,
      [userId, status, age],
    );
  await insert('perdu', 'queued', '5 minutes');
  await insert('vieux', 'sent', '31 days');
  await insert('recent', 'sent', '29 days');
  await services.maintenance.requeue();
  assert.equal((await settled('perdu')).email.status, 'sent');

  await services.maintenance.purge();
  const { rows } = await db.query(
    "SELECT user_id, recipient, body FROM notifications WHERE user_id IN ('vieux', 'recent') ORDER BY 1",
  );
  assert.deepEqual(rows, [
    { user_id: 'recent', recipient: 'recent@exemple.fr', body: 'Corps' },
    { user_id: 'vieux', recipient: null, body: '' },
  ]);
});

test('le dashboard demande une session valide', async () => {
  const email = 'autre@exemple.fr';
  const password = cli('add-user', email);
  const login = (body) => request('POST', '/admin/login', { body });

  assert.equal((await request('GET', '/admin/stats')).status, 401);
  assert.equal((await login({ email, password: 'faux' })).status, 401);
  const { status, body } = await login({ email: 'Autre@Exemple.fr', password });
  assert.equal(status, 200);

  const session = body.token;
  assert.partialDeepStrictEqual((await request('GET', '/admin/session', { session })).body, {
    email,
    admin: true, // un accès créé en ligne de commande peut tout faire
    createApps: true,
    timezone: 'Europe/Paris',
  });
  assert.equal((await request('GET', '/admin/stats', { session })).status, 200);
  assert.equal((await request('GET', '/admin/stats?period=12', { session })).status, 400);
  await request('POST', '/admin/logout', { session });
  assert.equal((await request('GET', '/admin/stats', { session })).status, 401);

  // Une clé d'API d'app ne donne accès ni au dashboard, ni à la gestion des apps.
  for (const path of ['/admin/stats', '/admin/apps', '/admin/apps/app1']) {
    assert.equal((await request('GET', path, { key: keys.app1 })).status, 401, path);
    assert.equal((await request('GET', path)).status, 401, path);
  }
});
