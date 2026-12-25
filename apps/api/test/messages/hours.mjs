import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admin, db, mailsTo, services, settled } from '../service.mjs';
import { always, closed, EMAIL, mail, write } from './setup.mjs';

test('une nouvelle app envoie de 8 h à 18 h, heure de Paris', async () => {
  await admin('POST', '/apps', { id: 'neuve', senderName: '', senderEmail: 'a@neuve.fr' });
  assert.deepEqual((await admin('GET', '/apps/neuve')).body.hours, { from: '08:00', to: '18:00' });

  const { opening } = await import('../../dist/schedule.js');
  const next = async (at, from = '08:00', to = '18:00') => {
    const { rows } = await db.query(
      `SELECT ${opening('$1::timestamptz')} AS at FROM (SELECT $2::time AS opens_at, $3::time AS closes_at) AS a`,
      [at, from, to],
    );
    return rows[0].at.toISOString();
  };
  // En hiver, Paris a une heure d'avance.
  assert.equal(await next('2026-12-25T08:00:00+01:00'), '2026-12-25T07:00:00.000Z');
  assert.equal(await next('2026-12-25T17:59:59+01:00'), '2026-12-25T16:59:59.000Z');
  assert.equal(await next('2026-12-25T07:59:59+01:00'), '2026-12-25T07:00:00.000Z');
  assert.equal(await next('2026-12-25T18:00:00+01:00'), '2026-12-26T07:00:00.000Z');
  assert.equal(await next('2026-12-31T23:30:00+01:00'), '2027-01-01T07:00:00.000Z');
  // Le passage à l'heure d'été, dans la nuit du 27 au 28 mars 2027 : il sera bien 8 h.
  assert.equal(await next('2027-03-27T20:00:00+01:00'), '2027-03-28T06:00:00.000Z');
  assert.equal(await next('2026-12-25T23:59:59+01:00', '20:00', '24:00'), '2026-12-25T22:59:59.000Z');
});

test("hors des horaires, un message attend l'ouverture, sauf s'il est urgent", async () => {
  await write('mail', { email: EMAIL });
  await write('code', { email: EMAIL, anytime: true });
  await closed();

  const { status, body } = await mail('couchetard');
  assert.equal(status, 202);
  assert.equal(body[0].status, 'queued');
  assert.ok(new Date(body[0].dueAt) > new Date());
  const urgent = (await mail('connexion', { event: 'code' })).body[0];
  assert.equal(urgent.dueAt, undefined);
  assert.equal((await settled('connexion')).email.status, 'sent');
  assert.deepEqual(mailsTo('couchetard@exemple.fr'), []);

  // Il est prévu, pas en retard : ni les statistiques ni les alertes ne s'en inquiètent.
  const { queue } = (await admin('GET', '/stats?app=app1&period=today')).body;
  assert.deepEqual([queue.waiting, queue.oldest, queue.planned, queue.next], [0, null, 1, body[0].dueAt]);
  await db.query("UPDATE notifications SET created_at = now() - interval '2 hours' WHERE user_id = 'couchetard'");
  await services.watcher.check();
  assert.deepEqual((await admin('GET', '/alerts')).body.rows, []);
  const { rows } = (await admin('GET', '/notifications?app=app1&state=queued&period=7')).body;
  assert.deepEqual(rows.map((r) => [r.userId, r.planned, r.dueAt]), [['couchetard', true, body[0].dueAt]]);

  // Si les horaires changent, il suit les nouveaux.
  await always();
  assert.equal((await settled('couchetard')).email.status, 'sent');
  const { totals } = (await admin('GET', '/stats?app=app1&period=today')).body;
  assert.ok(totals.p95 < 60, "l'attente voulue ne compte pas dans le délai d'envoi");
});
