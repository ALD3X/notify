import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import {
  admin,
  clearAlerts,
  db,
  openAlerts,
  past,
  problems,
  removeRules,
  services,
} from '../service.mjs';
import { addRule, alertMails, rule } from './setup.mjs';

test('une règle qui ne préviendrait personne est refusée, avec une explication', async () => {
  const refuse = async (more, message) => {
    const { status, body } = await admin('POST', '/alerting/rules', rule(more));
    assert.deepEqual([status, [body.message].flat()], [400, [message]]);
  };
  const me = { users: ['moi@exemple.fr'], byEmail: true };
  await refuse({ ...me, name: ' ' }, 'Donnez un nom à la règle.');
  await refuse({ ...me, everywhere: false }, 'Choisissez les apps que cette règle surveille.');
  await refuse({}, 'Choisissez qui prévenir : des personnes, ou un salon.');
  await refuse({ ...me, byEmail: false }, 'Choisissez comment prévenir ces personnes : email ou push.');
  assert.equal((await admin('POST', '/alerting/rules', rule({ ...me, afterMinutes: 7 }))).status, 400);

  await removeRules();
  const id = await addRule({ ...me, name: 'Première version' });
  // Une personne partie ou une app supprimée entre-temps est simplement ignorée.
  const next = { ...me, name: 'Seconde version', everywhere: false, service: true, apps: ['app2', 'disparue'] };
  assert.equal((await admin('PUT', `/alerting/rules/${id}`, rule({ ...next, repeatMinutes: 60 }))).status, 204);
  const [saved] = (await admin('GET', '/alerting')).body.rules;
  assert.deepEqual(saved, { id, ...rule({ ...next, apps: ['app2'], repeatMinutes: 60 }) });
  assert.equal((await admin('PUT', `/alerting/rules/${randomUUID()}`, rule(me))).status, 404);
  assert.equal((await admin('DELETE', `/alerting/rules/${randomUUID()}`)).status, 404);

  // L'essai par email ne va qu'à la personne qui le demande.
  const start = alertMails('moi@exemple.fr').length;
  assert.equal((await admin('POST', '/alerting/settings/test')).status, 204);
  assert.deepEqual(alertMails('moi@exemple.fr').slice(start), ['[Info] Service de notifications : Ceci est un essai']);
});

test('le service repère lui-même les pannes, puis constate leur fin', async () => {
  await clearAlerts();
  await removeRules();
  await db.query("UPDATE notifications SET created_at = created_at - interval '2 days', sent_at = sent_at - interval '2 days'");
  const { check } = services.watcher;
  const watch = check.bind(services.watcher);
  await watch();
  assert.deepEqual(await problems(), []);

  // Quatre échecs de suite peuvent venir de quatre mauvaises adresses, cinq non.
  await past('app1', 'failed', 4, { error: 'SendGrid 400 : x' });
  await watch();
  assert.deepEqual(await problems(), []);
  await past('app1', 'failed', 1, { error: 'SendGrid 400 : x' });
  await past('app2', 'sent', 40, { channel: 'push' });
  await past('app2', 'failed', 6, { channel: 'push', minutes: 5, error: 'détail (messaging/invalid-argument)' });
  await watch();
  assert.deepEqual(await problems(), [
    ['app1', 'failures:email', 'critical'],
    ['app2', 'failures:push', 'error'],
  ]);
  const [dead, rate] = await openAlerts();
  assert.equal(dead.title, 'Plus aucun email ne part');
  assert.equal(dead.detail, 'Les 5 derniers ont échoué. Cause : SendGrid 400 : x');
  assert.match(rate.detail, /^6 échecs sur 46 envois en 15 minutes\. Cause la plus fréquente : détail/);
  await watch();
  assert.equal((await openAlerts())[0].count, 1, 'revoir le même problème ne le compte pas deux fois');

  // Dix minutes sans le revoir, et l'alerte se ferme. Pas avant, pour ne pas clignoter.
  await db.query("UPDATE notifications SET created_at = created_at - interval '20 minutes' WHERE app_id = 'app1'");
  await past('app1', 'sent', 1, { minutes: 0 });
  await db.query("UPDATE alerts SET last_at = now() - interval '9 minutes' WHERE app_id = 'app1'");
  await watch();
  assert.equal((await problems()).length, 2);
  await db.query("UPDATE alerts SET last_at = now() - interval '11 minutes' WHERE app_id = 'app1'");
  await watch();
  assert.deepEqual(await problems(), [['app2', 'failures:push', 'error']]);
  const [closed] = (await admin('GET', '/alerts?state=resolved')).body.rows;
  assert.deepEqual([closed.key, closed.resolvedBy], ['failures:email', null]);
});
