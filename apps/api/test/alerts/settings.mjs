import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  clearAlerts,
  db,
  eventually,
  openAlerts,
  past,
  problems,
  send,
  services,
  settled,
} from '../service.mjs';

test('un réglage refusé alerte dès le premier message, et se ferme quand un autre part', async () => {
  await clearAlerts();
  await db.query("DELETE FROM notifications WHERE created_at > now() - interval '1 day'");
  await send('app1', { userId: 'refus1', email: 'refuse-alerte@exemple.fr' });
  await settled('refus1');
  await eventually(async () => (await problems()).length, "l'alerte");
  assert.deepEqual(await problems(), [['app1', 'refused:email', 'error']]);
  const [alert] = await openAlerts();
  assert.match(alert.detail, /Unverified sender \(from\)\. Vérifiez l'adresse de l'expéditeur/);

  await services.watcher.check();
  assert.equal((await problems()).length, 1, 'rien ne prouve encore que ce soit réglé');
  // L'échec en série a la même cause : une seule alerte suffit.
  await past('app1', 'failed', 5, { error: 'SendGrid 403 : Unverified sender (from)' });
  await services.watcher.check();
  assert.deepEqual(await problems(), [['app1', 'refused:email', 'error']]);

  await send('app1', { userId: 'repart1', email: 'repart@exemple.fr' });
  await settled('repart1');
  await services.watcher.check();
  assert.ok(!(await problems()).some(([, key]) => key === 'refused:email'));
});

test('la file arrêtée, les rejets et les plaintes se voient aussi', async () => {
  await clearAlerts();
  await db.query("DELETE FROM notifications WHERE created_at > now() - interval '1 day'");
  await past('app1', 'queued', 3, { minutes: 6 });
  await services.watcher.check();
  assert.deepEqual(await problems(), [[null, 'waiting', 'critical']]);
  assert.match((await openAlerts())[0].detail, /^3 messages attendent, le plus ancien depuis 6 minutes\. Rien n'est parti/);

  // Des messages partent encore : c'est un retard, pas un arrêt.
  await clearAlerts();
  await past('app2', 'sent', 1);
  await services.watcher.check();
  assert.deepEqual(await problems(), []);
  await past('app1', 'queued', 1, { minutes: 20 });
  await services.watcher.check();
  assert.deepEqual(await problems(), [[null, 'waiting', 'warn']]);

  await db.query("DELETE FROM notifications WHERE created_at > now() - interval '1 day'");
  await clearAlerts();
  await past('app1', 'sent', 180, { fate: 'delivered', minutes: 60 });
  await past('app1', 'sent', 12, { fate: 'rejected', minutes: 60 });
  await past('app2', 'sent', 50, { fate: 'delivered', minutes: 60 });
  await past('app2', 'sent', 3, { fate: 'delivered', complained: true, minutes: 60 });
  await services.watcher.check();
  assert.deepEqual((await problems()).sort(), [['app1', 'bounces', 'warn'], ['app2', 'complaints', 'warn']]);
  const bounces = (await openAlerts()).find((a) => a.key === 'bounces');
  assert.match(bounces.detail, /^12 sur 192 en 24 heures \(6,3 %\)/);
  await db.query("DELETE FROM notifications WHERE created_at > now() - interval '1 day'");
});
