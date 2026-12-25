// Garder la main sur les envois : suspendre, limiter, renvoyer, effacer.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  addDevice,
  admin,
  app,
  clearAlerts,
  db,
  eventually,
  fakes,
  joinAs,
  keys,
  mails,
  mailsTo,
  on,
  openAlerts,
  past,
  problems,
  raised,
  pushes,
  removeRules,
  request,
  role,
  send,
  services,
  settled,
  start,
  statuses,
} from './service.mjs';

start(10);

/** Envoie un email seul, sans push. */
const sendMail = (appId, userId, more = {}) =>
  send(appId, { userId, email: `${userId}@exemple.fr`, event: 'mail', ...more });
/** Met les files en pause le temps de préparer un test, puis les relance. */
async function whileStopped(work) {
  const { getQueueToken } = await import('@nestjs/bullmq');
  const queues = ['email', 'push'].map((name) => app.get(getQueueToken(name)));
  await Promise.all(queues.map((q) => q.pause()));
  try {
    return await work(...queues);
  } finally {
    await Promise.all(queues.map((q) => q.resume()));
  }
}
const stateOf = async (userId) =>
  (await db.query('SELECT * FROM notifications WHERE user_id = $1 ORDER BY channel', [userId])).rows;

test("un envoi en masse ne retarde pas les autres apps", async () => {
  await clearAlerts();
  await removeRules();
  for (const id of ['app1', 'app2']) {
    await admin('PUT', `/apps/${id}/messages/mail`, { email: { title: 'Bonjour', body: '<p>x</p>' } });
  }
  const start = mails.length;
  await whileStopped(async () => {
    for (let i = 0; i < 200; i++) await sendMail('app1', `masse${i}`);
    await sendMail('app2', 'pressee');
  });
  await settled('pressee');
  const position = mails.slice(start).findIndex((m) => m.to === 'pressee@exemple.fr');
  // Après les 20 premiers messages de l'autre app, et ceux qui partaient déjà.
  assert.ok(position >= 0 && position < 60, `servie en position ${position} sur 201`);
  await eventually(() => mails.length === start + 201, 'tous les envois');
});

test('une app suspendue garde ses messages, qui partent à la reprise', async () => {
  assert.equal((await admin('POST', '/apps/app1/pause')).status, 204);
  const { status, body } = await sendMail('app1', 'patiente');
  assert.deepEqual([status, body[0].status], [202, 'queued']);
  const { body: details } = await admin('GET', '/apps/app1');
  assert.deepEqual([details.pausedBy, details.waiting], ['moi@exemple.fr', 1]);
  assert.deepEqual(
    (await admin('GET', '/apps')).body.filter((a) => a.paused).map((a) => a.id),
    ['app1'],
  );
  await services.maintenance.requeue();
  await sleep(400);
  assert.deepEqual(mailsTo('patiente@exemple.fr'), []);
  // Les autres apps ne sont pas touchées.
  await sendMail('app2', 'voisine');
  assert.equal((await settled('voisine')).email.status, 'sent');

  assert.equal((await admin('POST', '/apps/app1/resume')).status, 204);
  assert.equal((await settled('patiente')).email.status, 'sent');
  assert.equal(mailsTo('patiente@exemple.fr').length, 1);
});

test("les messages d'une app suspendue peuvent être abandonnés, pas les autres", async () => {
  const early = await admin('POST', '/apps/app1/discard');
  assert.deepEqual(
    [early.status, early.body.message],
    [409, "Suspendez d'abord les envois de cette app."],
  );
  await admin('POST', '/apps/app1/pause');
  await sendMail('app1', 'oublie1');
  await sendMail('app1', 'oublie2');
  assert.deepEqual((await admin('POST', '/apps/app1/discard')).body, { count: 2 });
  await admin('POST', '/apps/app1/resume');
  await sleep(300);
  const [row] = await stateOf('oublie1');
  assert.deepEqual([row.status, row.error], ['canceled', 'Abandonné par moi@exemple.fr']);
  // Un essai déjà en cours ne le remet pas en file en échouant.
  await services.statuses.mark(row.id, 'queued', 1, 'SendGrid 503');
  assert.equal((await stateOf('oublie1'))[0].status, 'canceled');
  const { body: log } = await admin('GET', '/notifications?app=app1&state=canceled&period=today');
  assert.deepEqual(log.rows.map((r) => r.userId).sort(), ['oublie1', 'oublie2']);
  assert.deepEqual(mailsTo('oublie1@exemple.fr'), []);
});

test("au-delà de sa limite, une app est suspendue sans rien perdre, et une alerte part", async () => {
  await clearAlerts();
  for (const limit of [0, 1.5, 'x']) {
    assert.equal((await admin('PUT', '/apps/app2/limit', { limit })).status, 400);
  }
  await db.query("UPDATE notifications SET created_at = created_at - interval '2 hours' WHERE app_id = 'app2'");
  await admin('PUT', '/apps/app2/limit', { limit: 3 });
  for (let i = 0; i < 3; i++) await sendMail('app2', `limite${i}`);
  assert.deepEqual(await problems(), []);
  const answers = [];
  for (let i = 3; i < 6; i++) answers.push((await sendMail('app2', `limite${i}`)).status);
  assert.deepEqual(answers, [202, 202, 202], "l'app n'y voit que du feu");
  await raised('limit');
  assert.deepEqual(await problems(), [['app2', 'limit', 'critical']]);
  const { body } = await admin('GET', '/apps/app2');
  assert.ok(body.pausedAt);
  assert.equal(body.pausedBy, null);
  assert.equal(body.hourlyLimit, 3);

  await admin('POST', '/apps/app2/resume');
  assert.equal((await settled('limite5')).email.status, 'sent');
  assert.deepEqual(await problems(), []);
  // Le compte repart de zéro : sinon, l'app serait suspendue de nouveau aussitôt.
  for (let i = 6; i < 9; i++) await sendMail('app2', `limite${i}`);
  assert.equal((await admin('GET', '/apps/app2')).body.pausedAt, null);
  await sendMail('app2', 'limite9');
  assert.ok((await admin('GET', '/apps/app2')).body.pausedAt);
  await admin('PUT', '/apps/app2/limit', { limit: null });
  await admin('POST', '/apps/app2/resume');
  assert.equal((await settled('limite9')).email.status, 'sent');
});

test('une app suspendue qui s’emballe finit par être refusée', async () => {
  await admin('POST', '/apps/app1/pause');
  await past('app1', 'queued', 100_000);
  const refused = await sendMail('app1', 'de-trop');
  assert.equal(refused.status, 429);
  assert.match(refused.body.message, /suspendus, et trop de messages attendent déjà/);
  assert.equal((await admin('POST', '/apps/app1/discard')).body.count, 100_000);
  assert.equal((await sendMail('app1', 'de-nouveau')).status, 202);
  await db.query("DELETE FROM notifications WHERE error LIKE 'Abandonné%'");
  await admin('POST', '/apps/app1/resume');
});

test('les échecs se renvoient une fois la cause corrigée, un par un ou tous ensemble', async () => {
  await clearAlerts();
  for (const n of [1, 2, 3]) await sendMail('app1', `repare${n}`);
  await send('app1', { userId: 'repare4', email: 'repare4@exemple.fr' }); // order.shipped
  for (const n of [1, 2, 3, 4]) assert.equal((await settled(`repare${n}`)).email.status, 'failed');
  await db.query(
    "UPDATE notifications SET created_at = now() - interval '3 hours' WHERE user_id = 'repare1'",
  );
  const { body: log } = await admin('GET', '/notifications?app=app1&state=failed&period=7');
  const failed = log.rows.filter((r) => r.userId.startsWith('repare') && r.channel === 'email');
  assert.deepEqual(failed.map((r) => r.resendable), Array(4).fill(true));

  // Toujours refusé : il échoue de nouveau, au lieu d'être oublié par la file.
  const [first] = await stateOf('repare1');
  const resend = async (body) => (await admin('POST', '/apps/app1/resend', body)).body;
  assert.deepEqual(await resend({ id: first.id }), { count: 1 });
  assert.equal((await settled('repare1')).email.status, 'failed');
  assert.equal(mailsTo('repare1@exemple.fr').length, 2);

  fakes.repaired = true;
  assert.deepEqual(await resend({ id: first.id }), { count: 1 });
  assert.equal((await settled('repare1')).email.status, 'sent');
  const [sent] = await stateOf('repare1');
  assert.deepEqual([sent.attempts, sent.error], [1, null]);
  // Trois heures d'attente fausseraient le délai d'envoi affiché.
  const { body: stats } = await admin('GET', '/stats?app=app1&period=today');
  assert.ok(stats.totals.p95 < 60, `95 % en ${stats.totals.p95} s`);
  assert.deepEqual(await resend({ id: first.id }), { count: 0 }); // déjà parti

  // Un contenu effacé ou périmé ne repart pas.
  await db.query("UPDATE notifications SET body = '' WHERE user_id = 'repare2'");
  await db.query("UPDATE notifications SET expires_at = now() WHERE user_id = 'repare3'");
  await sendMail('app1', 'repare5'); // part du premier coup
  assert.deepEqual(await resend({ period: 'today', event: 'mail', search: 'repare3' }), { count: 0 });
  assert.deepEqual(await resend({ period: 'today', channel: 'email', search: 'repare4@exemple.fr' }), {
    count: 1,
  });
  assert.equal((await settled('repare4')).email.status, 'sent');
  assert.equal((await settled('repare2')).email.status, 'failed');

  // Une app ne peut pas relancer les messages d'une autre.
  await db.query("UPDATE notifications SET body = 'x', status = 'failed' WHERE user_id = 'repare2'");
  const [other] = await stateOf('repare2');
  assert.deepEqual((await admin('POST', '/apps/app2/resend', { id: other.id })).body, { count: 0 });
});

test('un message périmé ne part plus, et le push garde sa durée de vie', async () => {
  await whileStopped(async () => {
    await sendMail('app1', 'tardif', { ttl: 1 });
    await sleep(1_100);
  });
  const { email } = await settled('tardif');
  assert.deepEqual([email.status, email.error], ['canceled', 'Périmé avant de pouvoir partir']);
  assert.deepEqual(mailsTo('tardif@exemple.fr'), []);

  await addDevice('app1', 'rappel', 'ok-rappel');
  await send('app1', { userId: 'rappel', ttl: 600 });
  await settled('rappel');
  const [message] = pushes.findLast((p) => p.ids.includes('ok-rappel')).messages;
  assert.ok(message.android.ttl > 590_000 && message.android.ttl <= 600_000);
  assert.ok(Number(message.webpush.headers.TTL) <= 600);
  assert.ok(Number(message.apns.headers['apns-expiration']) * 1_000 > Date.now());
  assert.equal((await send('app1', { userId: 'x', ttl: 0 })).status, 400);
});

test("oublier un utilisateur efface tout ce qui mène à lui, sans fausser les statistiques", async () => {
  await addDevice('app1', 'partant', 'ok-partant');
  await addDevice('app2', 'partant', 'ok-partant2');
  await send('app1', { userId: 'partant', email: 'partant@exemple.fr', idempotencyKey: 'bienvenue:partant' });
  await settled('partant');
  const today = async () => (await admin('GET', '/stats?app=app1&period=today')).body.totals;
  const before = await today();

  const forget = () => request('DELETE', '/users', { key: keys.app1, body: { userId: 'partant' } });
  await whileStopped(async () => {
    await sendMail('app1', 'partant'); // encore en file au moment où il part
    assert.equal((await forget()).status, 204);
  });
  await sleep(500);
  assert.equal(mailsTo('partant@exemple.fr').length, 1);
  const { rows } = await db.query(
    "SELECT n.* FROM notifications n WHERE app_id = 'app1' AND to_jsonb(n)::text ILIKE '%partant%'",
  );
  assert.deepEqual(rows, []);
  const { rows: devices } = await db.query("SELECT app_id FROM device_tokens WHERE user_id = 'partant'");
  assert.deepEqual(devices, [{ app_id: 'app2' }], "l'autre app garde les siens");
  const after = await today();
  assert.deepEqual([after.email, after.push, after.users], [before.email, before.push, before.users]);
  assert.equal((await forget()).status, 204); // le refaire ne gêne pas
});

test('après une perte de Redis, tous les messages repartent, même par milliers', async () => {
  await whileStopped(async (queue) => {
    await past('app2', 'queued', 2_500, { minutes: 5 });
    assert.equal(await services.queues.known('email'), 0);
    await services.maintenance.requeue();
    assert.equal(await services.queues.known('email'), 2_500);
    const jobs = await queue.getJobs(['prioritized', 'waiting'], 0, 3_000);
    assert.ok(Math.max(...jobs.map((j) => j.opts.priority)) > 100, 'chacun à son rang');
    // Rien n'est perdu : un second passage n'a rien à faire.
    let calls = 0;
    const { enqueueWaiting } = services.requeues;
    services.requeues.enqueueWaiting = async () => calls++;
    await services.maintenance.requeue();
    services.requeues.enqueueWaiting = enqueueWaiting;
    assert.equal(calls, 0);
    // Un seul perdu, pendant que d'autres viennent d'arriver.
    await queue.drain();
    await db.query("DELETE FROM notifications WHERE app_id = 'app2' AND status = 'queued'");
    await past('app2', 'queued', 1, { minutes: 5 });
    for (let i = 0; i < 5; i++) await sendMail('app2', `recent${i}`);
    assert.equal(await services.queues.known('email'), 5);
    await services.maintenance.requeue();
    assert.equal(await services.queues.known('email'), 6);
    await queue.drain();
    await db.query("DELETE FROM notifications WHERE app_id = 'app2' AND status = 'queued'");
  });
});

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
