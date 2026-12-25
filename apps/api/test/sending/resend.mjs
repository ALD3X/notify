import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  addDevice,
  admin,
  clearAlerts,
  db,
  fakes,
  mailsTo,
  pushes,
  send,
  settled,
} from '../service.mjs';
import { sendMail, stateOf, whileStopped } from './setup.mjs';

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
