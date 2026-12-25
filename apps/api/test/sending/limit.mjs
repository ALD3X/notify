import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admin, clearAlerts, db, past, problems, raised, settled } from '../service.mjs';
import { sendMail } from './setup.mjs';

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
