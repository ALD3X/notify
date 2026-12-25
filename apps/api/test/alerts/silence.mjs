import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  callsTo,
  clearAlerts,
  db,
  eventually,
  openAlerts,
  past,
  problems,
  removeRules,
  send,
  services,
  settled,
  worldUrl,
} from '../service.mjs';
import { addRule, alertMails, report, settle } from './setup.mjs';

test('une app qui se tait à une heure où elle parle toujours se remarque', async () => {
  await clearAlerts();
  const weeks = (n) => ({ minutes: n * 7 * 24 * 60 + 60 });
  await db.query("DELETE FROM notifications WHERE app_id = 'app2'");
  await past('app2', 'sent', 30, weeks(1));
  await past('app2', 'sent', 30, weeks(2));
  await past('app2', 'sent', 19, weeks(3));
  await services.watcher.check();
  assert.deepEqual(await problems(), [], 'trop peu la troisième semaine pour en faire une habitude');
  await past('app2', 'sent', 1, weeks(3));
  await services.watcher.check();
  assert.deepEqual(await problems(), [['app2', 'silence', 'warn']]);
  assert.match((await openAlerts())[0].detail, /^Rien depuis 7 jours, alors qu'elle en demande chaque semaine/);

  // La nuit, elle se tait toujours : ce n'est pas pour autant réglé.
  await db.query("DELETE FROM notifications WHERE app_id = 'app2' AND created_at < now() - interval '20 days'");
  await db.query("UPDATE alerts SET last_at = now() - interval '10 hours'");
  await services.watcher.check();
  assert.equal((await problems()).length, 1);
  await send('app2', { userId: 'reveil', email: 'reveil@exemple.fr' });
  await services.watcher.check();
  assert.deepEqual(await problems(), []);
  await settled('reveil');
  await db.query("DELETE FROM notifications WHERE app_id = 'app2'");
});

test("une alerte sans nouvelles se ferme sans déranger, les plus graves attendent une semaine", async () => {
  await clearAlerts();
  await removeRules();
  await addRule({ name: 'Tout', users: ['moi@exemple.fr'], byEmail: true });
  await report('app1', { level: 'warn', title: 'Petit souci' });
  await report('app1', { level: 'error', title: 'Gros souci' });
  const count = () => alertMails('moi@exemple.fr').length;
  const start = count();
  await eventually(() => count() > start, 'les emails');
  await settle();
  const sent = count();
  const age = (days) => db.query('UPDATE alerts SET last_at = now() - make_interval(days => $1)', [days]);
  await age(2);
  await services.watcher.check();
  assert.deepEqual((await openAlerts()).map((a) => a.title), ['Gros souci']);
  await age(8);
  await services.watcher.check();
  assert.deepEqual(await openAlerts(), []);
  await settle();
  assert.equal(count(), sent);
});

test("un signe de vie part chaque minute, sauf quand le service est en panne", async () => {
  process.env.HEARTBEAT_URL = worldUrl('/battement');
  await clearAlerts();
  await services.watcher.check();
  assert.equal(callsTo('/battement').length, 1);
  await db.query("UPDATE notifications SET sent_at = sent_at - interval '1 hour'");
  await past('app1', 'queued', 1, { minutes: 6 });
  await services.watcher.check();
  assert.equal(callsTo('/battement').length, 1);
  await db.query("DELETE FROM notifications WHERE status = 'queued'");
  await clearAlerts();

  // Une recherche en erreur n'arrête pas les autres, mais ne passe pas pour une bonne santé.
  const { rejections } = services.trackingChecks;
  services.trackingChecks.rejections = async () => {
    throw new Error('trop long');
  };
  await db.query("DELETE FROM notifications WHERE created_at > now() - interval '1 day'");
  await past('app1', 'failed', 5, { error: 'x' });
  await services.watcher.check();
  services.trackingChecks.rejections = rejections;
  assert.deepEqual(await problems(), [['app1', 'failures:email', 'critical']]);
  assert.equal(callsTo('/battement').length, 1);
  delete process.env.HEARTBEAT_URL;
  await db.query("DELETE FROM notifications WHERE created_at > now() - interval '1 day'");
  await clearAlerts();
});
