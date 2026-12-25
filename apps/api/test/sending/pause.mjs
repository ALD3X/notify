import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  admin,
  clearAlerts,
  eventually,
  mails,
  mailsTo,
  removeRules,
  services,
  settled,
} from '../service.mjs';
import { sendMail, stateOf, whileStopped } from './setup.mjs';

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
