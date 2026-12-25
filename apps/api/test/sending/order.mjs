import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  addDevice,
  admin,
  db,
  keys,
  mailsTo,
  past,
  request,
  send,
  services,
  settled,
} from '../service.mjs';
import { sendMail, whileStopped } from './setup.mjs';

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
