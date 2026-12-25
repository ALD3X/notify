import assert from 'node:assert/strict';
import { generateKeyPairSync, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { db, emailOf, mailsTo, request, send, settled, webhook } from '../service.mjs';

test('suit un email après son départ grâce au webhook de SendGrid', async () => {
  await send('app1', { userId: 'suivi1', email: 'suivi1@exemple.fr' });
  await send('app1', { userId: 'suivi2', email: 'suivi2@exemple.fr' });
  await settled('suivi1');
  await settled('suivi2');
  const [one, two] = [await emailOf('suivi1'), await emailOf('suivi2')];
  // SendGrid renvoie cet identifiant à la racine de chaque événement.
  assert.deepEqual(mailsTo('suivi1@exemple.fr')[0].custom_args, { notification_id: one.id });

  const at = 1_800_000_000;
  const event = (id, type, extra) => ({
    event: type,
    timestamp: at,
    notification_id: id,
    email: 'x@exemple.fr',
    ...extra,
  });
  const events = [
    event(one.id, 'delivered'),
    event(one.id, 'open', { timestamp: at + 60, sg_machine_open: true }),
    event(one.id, 'open', { timestamp: at + 90, sg_machine_open: false }),
    event(one.id, 'click', { timestamp: at + 95 }),
    event(two.id, 'bounce', { bounce_classification: 'Invalid Address', type: 'bounce' }),
    event(randomUUID(), 'delivered'), // une notification inconnue
    event(undefined, 'delivered'), // un email envoyé par un autre outil
    event('pas-un-uuid', 'delivered'),
    event(one.id, 'processed'),
  ];
  assert.equal(await webhook(events), 204);
  assert.equal(await webhook(events.map((e) => ({ ...e, timestamp: at + 500 }))), 204);

  const tracked = await emailOf('suivi1');
  const seconds = (date) => date && date.getTime() / 1000 - at;
  assert.deepEqual(
    ['delivered_at', 'opened_at', 'clicked_at', 'rejected_at'].map((c) => seconds(tracked[c])),
    [0, 90, 95, null],
  );
  const rejected = await emailOf('suivi2');
  assert.equal(rejected.reject_reason, 'Invalid Address');
  assert.equal(rejected.delivered_at, null);
  assert.equal(rejected.status, 'sent');

  // Sans la bonne signature, rien n'est lu.
  const forged = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey;
  assert.equal(await webhook(events, { key: forged }), 401);
  assert.equal(await webhook(events, { alter: (body) => `${body} ` }), 401);
  assert.equal((await request('POST', '/webhooks/sendgrid', { body: events })).status, 401);
});

test("un email livré n'est pas renvoyé, même si SendGrid n'avait pas confirmé l'envoi", async () => {
  await send('app1', { userId: 'suivi3', email: 'coupure-fixe-suivi@exemple.fr' });
  for (let i = 0; i < 50 && !(await emailOf('suivi3'))?.error; i++) await sleep(100);
  const { id, status } = await emailOf('suivi3');
  assert.equal(status, 'queued');
  await webhook([{ event: 'delivered', timestamp: 1_800_000_000, notification_id: id }]);
  await sleep(1_500); // le nouvel essai aurait lieu au bout d'une seconde
  const after = await emailOf('suivi3');
  assert.deepEqual([after.status, after.error], ['sent', null]);
  assert.equal(mailsTo('coupure-fixe-suivi@exemple.fr').length, 1);
});

test('le webhook reste fermé sans clé et refuse une clé illisible', async () => {
  const { TrackingService } = await import('../../dist/tracking.service.js');
  const { SENDGRID_WEBHOOK_KEY } = process.env;
  try {
    delete process.env.SENDGRID_WEBHOOK_KEY;
    assert.equal(new TrackingService(db).enabled, false);
    process.env.SENDGRID_WEBHOOK_KEY = 'nimporte-quoi';
    assert.throws(() => new TrackingService(db), /SENDGRID_WEBHOOK_KEY/);
  } finally {
    process.env.SENDGRID_WEBHOOK_KEY = SENDGRID_WEBHOOK_KEY;
  }
});
