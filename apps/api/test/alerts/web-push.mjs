import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  admin,
  clearAlerts,
  db,
  eventually,
  joinAs,
  on,
  openAlerts,
  removeRules,
  role,
} from '../service.mjs';
import { addRule, browser, report } from './setup.mjs';

test("les alertes arrivent par push dans le navigateur, sans passer par Firebase", async () => {
  await clearAlerts();
  await removeRules();
  const { body: empty } = await admin('GET', '/account/devices');
  assert.match(empty.publicKey, /^[\w-]{87}$/);
  assert.deepEqual(empty.devices, []);
  assert.equal((await admin('GET', '/account/devices')).body.publicKey, empty.publicKey);
  const { rows } = await db.query('SELECT push_private_key FROM settings');
  assert.ok(rows[0].push_private_key.length > 32, 'la clé privée est chiffrée');

  const laptop = browser('portable');
  const add = (name, subscription) => admin('POST', '/account/devices', { name, ...subscription });
  const created = await add('Chrome sur Mac', laptop.subscription);
  assert.equal(created.status, 201);
  const { body: listed } = await admin('GET', '/account/devices');
  assert.deepEqual(listed.devices.map(({ id, name }) => [id, name]), [[created.body.id, 'Chrome sur Mac']]);
  assert.deepEqual(laptop.received, [
    { title: 'Alertes activées', body: 'Les alertes arriveront ici.', tag: 'bienvenue', path: '/alerts' },
  ]);

  // L'adresse vient du navigateur : elle ne doit pas faire appeler n'importe quoi par l'API.
  for (const endpoint of ['http://169.254.169.254/latest', 'https://interne.exemple.fr/x', 'https://evil-googleapis.com/x']) {
    const refused = await add('x', { ...laptop.subscription, endpoint });
    assert.deepEqual(
      [refused.status, refused.body.message],
      [400, 'Le service de push de ce navigateur est inconnu.'],
    );
  }
  const down = await add('x', browser('panne').subscription);
  assert.equal(down.body.message, "Le push d'essai n'est pas parti : fcm.googleapis.com a répondu 503 indisponible.");

  await addRule({ name: 'Push', users: ['moi@exemple.fr'], byPush: true });
  await report('app1', { level: 'critical', title: 'Panne du site', detail: 'Erreur 500' });
  await eventually(() => laptop.received.length === 2, 'le push');
  const [alert] = await openAlerts();
  assert.deepEqual(laptop.received[1], {
    title: 'Critique, app1',
    body: 'Panne du site\nErreur 500',
    tag: alert.id,
    path: `/alerts/${alert.id}`,
  });

  // Un navigateur désabonné est oublié, sans empêcher les autres de recevoir.
  const { rows: added } = await db.query(
    `INSERT INTO alert_devices (email, name, endpoint, p256dh, auth)
     SELECT email, 'Ancien', 'https://fcm.googleapis.com/fcm/send/parti', p256dh, auth FROM alert_devices
     RETURNING id`,
  );
  await report('app2', { level: 'critical', title: 'Autre panne' });
  await eventually(() => laptop.received.length === 3, 'le push suivant');
  const devices = async () => (await admin('GET', '/account/devices')).body.devices;
  await eventually(async () => (await devices()).every((d) => d.id !== added[0].id), "l'oubli");

  const [mine] = await devices();
  const someone = await joinAs('curieuse@exemple.fr', await role('Curieuse', [on('app1', 'read')]));
  await someone('DELETE', `/account/devices/${mine.id}`);
  assert.equal((await devices()).length, 1, "on ne retire que ses propres navigateurs");
  await admin('DELETE', `/account/devices/${mine.id}`);
  assert.deepEqual(await devices(), []);
});
