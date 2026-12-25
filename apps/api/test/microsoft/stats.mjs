import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  admin,
  clearAlerts,
  db,
  emailOf,
  eventually,
  keys,
  openAlerts,
  problems,
  raised,
  request,
  send,
  services,
  settled,
} from '../service.mjs';
import { day, link, microsoft, registration, write } from './setup.mjs';

test('surveille la fin de la clé, et les boîtes qui ne suivent pas', async () => {
  await clearAlerts();
  const expires = async (days, expected) => {
    await db.query('UPDATE microsoft SET expires_on = $1', [day(days)]);
    await services.watcher.check();
    assert.deepEqual(await problems(), expected, `dans ${days} jours`);
  };
  await expires(60, []);
  await expires(29, [[null, 'microsoft-key', 'warn']]);
  await expires(5, [[null, 'microsoft-key', 'error']]);
  await expires(-1, [[null, 'microsoft-key', 'error']]);
  assert.equal((await openAlerts())[0].title, 'Le secret de Microsoft 365 a expiré');
  const renewed = { ...registration, secret: 'nouveau~secret' };
  await admin('PUT', '/microsoft', renewed);
  assert.deepEqual(await problems(), []);

  // Des emails attendent leur tour depuis vingt minutes, pendant que d'autres partent.
  const waiting = (sender, app) =>
    db.query(
      `INSERT INTO notifications (app_id, user_id, event, channel, idempotency_key, title, body, sender, created_at)
       SELECT $2, 'attente' || n, 'e', 'email', gen_random_uuid(), '', '', $1, now() - interval '20 minutes'
       FROM generate_series(1, 40) AS n`,
      [sender, app],
    );
  await waiting('support@dvgroup.fr', 'app1');
  await write('lea@dvgroup.fr', 'mouvement');
  await settled('mouvement');
  await services.watcher.check();
  assert.deepEqual(await problems(), [['app1', 'mailbox', 'warn']], 'pas « du retard » en plus');
  await waiting(null, 'app2');
  await services.watcher.check();
  assert.deepEqual((await problems()).map(([, key]) => key).sort(), ['mailbox', 'waiting']);
  await db.query("DELETE FROM notifications WHERE user_id LIKE 'attente%'");
});

test("l'adresse d'une personne s'efface avec le reste", async () => {
  await request('DELETE', '/users', { key: keys.app1, body: { userId: 'client' } });
  const { rows } = await db.query("SELECT sender FROM notifications WHERE user_id LIKE 'effacé-%'");
  assert.ok(rows.length > 0 && rows.every((row) => row.sender === null));

  await db.query("UPDATE notifications SET created_at = now() - interval '31 days' WHERE user_id = 'j1'");
  await db.query("UPDATE mailboxes SET next_at = now() - interval '1 minute' WHERE address = 'j1@dvgroup.fr'");
  await services.maintenance.purge();
  assert.equal((await emailOf('j1')).sender, null);
  const mailboxes = await db.query("SELECT FROM mailboxes WHERE address = 'j1@dvgroup.fr'");
  assert.equal(mailboxes.rowCount, 0);
});

test('en simulation, une app se développe sans Microsoft, mais avec les mêmes refus', async (t) => {
  t.after(() => (process.env.DRY_RUN = 'false'));
  assert.equal((await admin('DELETE', '/microsoft')).status, 204);
  assert.equal(await link(), null);
  assert.equal((await write('lea@dvgroup.fr', 'sans')).status, 409);
  process.env.DRY_RUN = 'true';
  const sent = microsoft.mails.length;
  assert.equal((await write('lea@dvgroup.fr', 'simule')).status, 202);
  assert.equal((await settled('simule')).email.status, 'sent');
  assert.equal((await emailOf('simule')).via, 'microsoft');
  assert.equal(microsoft.mails.length, sent);
  assert.equal((await write('lea@ailleurs.fr', 'simule2')).status, 403);
  await raised('refused:sender'); // sinon, elle arriverait dans le test suivant
});

test("sans inscription, l'expéditeur Microsoft d'une app attend et alerte", async () => {
  await clearAlerts();
  await db.query(
    `UPDATE apps SET email_provider = 'microsoft', email_from = 'support@dvgroup.fr',
       senders = '{support@dvgroup.fr}' WHERE id = 'app2'`,
  );
  await send('app2', { userId: 'orphelin', email: 'orphelin@exemple.fr' });
  await eventually(async () => (await openAlerts()).length, "l'alerte");
  const [alert] = await openAlerts();
  assert.deepEqual([alert.key, alert.level], ['refused:microsoft', 'critical']);
  assert.match(alert.detail, /n'est pas relié au service/);
  assert.equal((await emailOf('orphelin')).status, 'queued');
  await admin('PUT', '/microsoft', { ...registration, secret: 'nouveau~secret' });
  assert.equal((await settled('orphelin')).email.status, 'sent');
  await sleep(50);
});
