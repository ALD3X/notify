import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admin, db, eventually, mailsTo, request, settled, statuses } from '../service.mjs';
import { app1, choose, EMAIL, mail, PROMO, write } from './setup.mjs';

test("une personne ne reçoit plus ce qu'elle a refusé, et rien d'autre ne change", async () => {
  await write('promo', PROMO);
  await write('obligatoire', { email: EMAIL });
  const list = async (userId) => (await app1('GET', `/preferences?userId=${userId}`)).body.preferences;
  const promo = async (userId) => (await list(userId)).find((p) => p.event === 'promo');
  assert.deepEqual(await promo('zoe'), { event: 'promo', label: 'Promotions', channels: { email: true, push: true } });
  assert.equal((await list('zoe')).some((p) => p.event === 'obligatoire'), false);

  assert.equal((await choose('zoe', 'email', false)).status, 204);
  assert.equal((await choose('zoe', 'email', false)).status, 204, 'une seconde fois');
  assert.deepEqual((await promo('zoe')).channels, { email: false, push: true });
  const { body } = await mail('zoe', { event: 'promo' });
  assert.deepEqual(body.map(({ channel, status }) => [channel, status]).sort(), [['email', 'refused'], ['push', 'queued']]);
  assert.equal((await settled('zoe')).push.status, 'skipped');
  assert.deepEqual(mailsTo('zoe@exemple.fr'), []);
  await mail('zoe', { event: 'obligatoire' });
  await eventually(() => mailsTo('zoe@exemple.fr').length === 1);
  // Les autres le reçoivent toujours.
  await mail('yann', { event: 'promo' });
  await settled('yann');
  assert.equal(mailsTo('yann@exemple.fr').length, 1);

  const log = (await admin('GET', '/notifications?app=app1&state=refused&period=7')).body.rows;
  assert.deepEqual(log.map((r) => [r.userId, r.channel, r.error]), [['zoe', 'email', 'La personne ne veut pas recevoir ces messages']]);
  const { events } = (await admin('GET', '/stats?app=app1&period=7')).body;
  assert.equal(events.find((e) => e.event === 'promo' && e.channel === 'email').refused, 1);

  await choose('zoe', 'email', true);
  await mail('zoe', { event: 'promo' });
  await eventually(() => mailsTo('zoe@exemple.fr').length === 2);

  // Un message redevenu obligatoire ne tient plus compte d'un ancien refus.
  await choose('zoe', 'email', false);
  await write('promo', { ...PROMO, label: null });
  await mail('zoe', { event: 'promo' });
  await eventually(() => mailsTo('zoe@exemple.fr').length === 3);
  await write('promo', PROMO);

  assert.deepEqual(
    await statuses(
      choose('zoe', 'email', false, 'obligatoire'),
      choose('zoe', 'email', false, 'inconnu'),
      choose('zoe', 'sms', false),
      app1('GET', '/preferences'),
      request('GET', '/preferences?userId=zoe'),
    ),
    [422, 422, 400, 400, 401],
  );
});

test("un refus vaut aussi pour un message déjà programmé, et s'efface avec la personne", async () => {
  const at = new Date(Date.now() + 1_200).toISOString();
  assert.equal((await mail('xena', { event: 'promo', sendAt: at })).body[0].status, 'queued');
  await choose('xena', 'email', false);
  assert.equal((await settled('xena')).email.status, 'refused');
  assert.deepEqual(mailsTo('xena@exemple.fr'), []);

  await app1('DELETE', '/users', { userId: 'xena' });
  const { rows } = await db.query("SELECT FROM opt_outs WHERE user_id = 'xena'");
  assert.equal(rows.length, 0);
});
