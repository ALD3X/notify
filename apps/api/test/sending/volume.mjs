import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  admin,
  clearAlerts,
  db,
  joinAs,
  on,
  openAlerts,
  past,
  problems,
  role,
  services,
  settled,
  statuses,
} from '../service.mjs';
import { sendMail } from './setup.mjs';

test("une suspension oubliée et un volume inhabituel se signalent", async () => {
  await clearAlerts();
  await db.query("DELETE FROM notifications WHERE created_at > now() - interval '1 day'");
  await admin('POST', '/apps/app1/pause');
  await sendMail('app1', 'qui-attend');
  await services.watcher.check();
  assert.deepEqual(await problems(), []);
  await db.query("UPDATE apps SET paused_at = now() - interval '3 hours' WHERE id = 'app1'");
  await services.watcher.check();
  assert.deepEqual(await problems(), [['app1', 'paused', 'warn']]);
  assert.match((await openAlerts())[0].detail, /^1 message attend\. La suspension dure depuis 3 heures\.$/);
  await admin('POST', '/apps/app1/resume');
  assert.deepEqual(await problems(), []);
  await settled('qui-attend');
  // Demandé il y a trois heures, mais libre de partir depuis un instant : pas un retard.
  await past('app1', 'queued', 1, { minutes: 180 });
  await services.watcher.check();
  assert.deepEqual(await problems(), []);
  await db.query("DELETE FROM notifications WHERE status = 'queued'");

  // Trois fois l'heure la plus chargée du mois, et pas avant.
  await db.query("DELETE FROM notifications WHERE app_id = 'app2'");
  await past('app2', 'sent', 200);
  await db.query(`UPDATE notifications SET created_at = date_trunc('hour', now()) - interval '71 hours'
    WHERE app_id = 'app2'`);
  await past('app2', 'sent', 550);
  await services.watcher.check();
  assert.deepEqual(await problems(), []);
  await past('app2', 'sent', 60);
  await services.watcher.check();
  assert.deepEqual(await problems(), [['app2', 'volume', 'warn']]);
  assert.match((await openAlerts())[0].detail, /^610 en une heure, contre 200 au plus/);
  await clearAlerts();

  // Le même message, trente fois de suite à la même personne.
  await db.query("DELETE FROM notifications WHERE app_id = 'app2'");
  await past('app2', 'sent', 40);
  await services.watcher.check();
  assert.deepEqual(await problems(), []);
  await db.query("UPDATE notifications SET user_id = 'harcelee' WHERE app_id = 'app2'");
  await services.watcher.check();
  assert.deepEqual(await problems(), [['app2', 'repeats', 'warn']]);
  const [repeats] = await openAlerts();
  assert.match(repeats.detail, /^« e » a été demandé 40 fois pour elle en une heure/);
  assert.doesNotMatch(JSON.stringify(repeats), /harcelee/);
  await db.query("DELETE FROM notifications WHERE app_id = 'app2'");
  await clearAlerts();
});

test('suspendre, limiter ou renvoyer demande de pouvoir modifier l’app', async () => {
  const reader = await joinAs('passive@exemple.fr', await role('Passive', [on('app1', 'read')]));
  assert.deepEqual(
    await statuses(
      reader('POST', '/apps/app1/pause'),
      reader('POST', '/apps/app1/resume'),
      reader('POST', '/apps/app1/discard'),
      reader('PUT', '/apps/app1/limit', { limit: 1 }),
      reader('POST', '/apps/app1/resend', {}),
    ),
    Array(5).fill(403),
  );
});
