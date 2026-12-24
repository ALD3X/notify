// Ce qu'une app envoie : quand, à quoi ça ressemble, et où ça mène.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  addDevice,
  admin,
  app,
  db,
  eventually,
  joinAs,
  keys,
  mailsTo,
  on,
  pushes,
  request,
  role,
  send,
  services,
  settled,
  start,
  statuses,
} from './service.mjs';

start(14);

const mail = (userId, more = {}) =>
  send('app1', { userId, email: `${userId}@exemple.fr`, event: 'mail', ...more });
const stateOf = async (userId) =>
  (await db.query('SELECT * FROM notifications WHERE user_id = $1', [userId])).rows[0];
const write = (event, message) => admin('PUT', `/apps/app1/messages/${event}`, message);

// --- Horaires et envois programmés ------------------------------------------------------

const EMAIL = { title: 'Bonjour', body: '<p>x</p>' };
const always = () => admin('PUT', '/apps/app1/hours', { from: null, to: null });
/** Des horaires où il est trop tôt ou trop tard, quelle que soit l'heure du test. */
async function closed() {
  const { rows } = await db.query(
    "SELECT extract(hour FROM now() AT TIME ZONE 'Europe/Paris') < 12 AS morning",
  );
  const hours = rows[0].morning ? { from: '20:00', to: '21:00' } : { from: '01:00', to: '02:00' };
  assert.equal((await admin('PUT', '/apps/app1/hours', hours)).status, 204);
  return hours;
}

test('une nouvelle app envoie de 8 h à 18 h, heure de Paris', async () => {
  await admin('POST', '/apps', { id: 'neuve', senderName: '', senderEmail: 'a@neuve.fr' });
  assert.deepEqual((await admin('GET', '/apps/neuve')).body.hours, { from: '08:00', to: '18:00' });

  const { opening } = await import('../dist/schedule.js');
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

test("un message que la fermeture surprend dans la file repart à l'ouverture", async () => {
  const { getQueueToken } = await import('@nestjs/bullmq');
  const queue = app.get(getQueueToken('email'));
  await queue.pause();
  await mail('surpris');
  // Directement en base : par l'API, les messages en attente seraient replacés.
  await db.query(
    `UPDATE apps SET opens_at = o, closes_at = o + interval '1 minute'
     FROM (SELECT CASE WHEN extract(hour FROM now() AT TIME ZONE 'Europe/Paris') < 12
       THEN time '20:00' ELSE time '01:00' END AS o) AS t WHERE id = 'app1'`,
  );
  await queue.resume();
  const held = await eventually(async () => {
    const row = await stateOf('surpris');
    return row.due_at > new Date() && row;
  }, 'la mise en attente');
  assert.deepEqual([held.status, held.error, held.attempts], ['queued', null, 0]);
  assert.deepEqual(mailsTo('surpris@exemple.fr'), []);

  // Redis perd tout : il est remis en file, toujours pour l'ouverture.
  await queue.obliterate({ force: true });
  await db.query("UPDATE notifications SET created_at = now() - interval '5 minutes' WHERE user_id = 'surpris'");
  await services.maintenance.requeue();
  const [job] = await queue.getDelayed();
  assert.equal(job.id, held.id);
  assert.ok(Math.abs(job.timestamp + job.delay - held.due_at) < 2_000);

  // Une personne peut l'envoyer sans attendre, si elle peut modifier l'app.
  const reader = await joinAs('lectrice@exemple.fr', await role('Lectrice', [on('app1', 'read')]));
  assert.deepEqual(
    await statuses(
      reader('POST', `/apps/app1/sends/${held.id}/now`),
      reader('PUT', '/apps/app1/hours', { from: null, to: null }),
      admin('POST', `/apps/app2/sends/${held.id}/now`), // pas son app : sans effet
    ),
    [403, 403, 204],
  );
  assert.equal((await stateOf('surpris')).status, 'queued');
  await admin('POST', `/apps/app1/sends/${held.id}/now`);
  assert.equal((await settled('surpris')).email.status, 'sent');
  await always();
});

test('un message sans intérêt à la prochaine ouverture ne part pas, et l’app le sait', async () => {
  await closed();
  const { body } = await mail('presse', { ttl: 60 });
  assert.equal(body[0].status, 'canceled');
  const { status, error } = await stateOf('presse');
  assert.deepEqual([status, error], ['canceled', 'Périmé avant la prochaine ouverture des envois']);
  await always();
});

test("un envoi programmé part à la date demandée, et s'annule d'ici là", async () => {
  const at = new Date(Date.now() + 1_500);
  const { body } = await mail('rappel', { sendAt: at.toISOString() });
  assert.equal(body[0].dueAt, at.toISOString());
  await sleep(700);
  assert.deepEqual(mailsTo('rappel@exemple.fr'), []);
  await settled('rappel');
  const sent = await stateOf('rappel');
  assert.ok(sent.sent_at >= at && sent.sent_at - at < 3_000, `parti ${sent.sent_at - at} ms après`);

  const cancel = async (idempotencyKey, key = keys.app1) =>
    (await request('DELETE', '/notify', { key, body: { idempotencyKey } })).body;
  const tomorrow = new Date(Date.now() + 86_400_000).toISOString();
  const idempotencyKey = randomUUID();
  await mail('annule', { sendAt: tomorrow, idempotencyKey });
  assert.deepEqual(await cancel(idempotencyKey, keys.app2), { canceled: 0 }, 'une autre app');
  assert.deepEqual(await cancel(idempotencyKey), { canceled: 1 });
  assert.deepEqual(await cancel(idempotencyKey), { canceled: 0 });
  assert.equal((await stateOf('annule')).error, "Annulé par l'app");
  // Redemandé avec la même clé, il reste annulé.
  assert.equal((await mail('annule', { idempotencyKey })).body[0].status, 'canceled');

  // La durée d'intérêt court à partir de la date demandée.
  await mail('duree', { sendAt: tomorrow, ttl: 600 });
  const { expires_at, send_at } = await stateOf('duree');
  assert.equal(expires_at - send_at, 600_000);

  // Une date passée n'attend pas. Une date sans fuseau ou trop lointaine est refusée.
  assert.equal((await mail('hier', { sendAt: '2026-01-01T09:00:00Z' })).body[0].dueAt, undefined);
  assert.equal((await settled('hier')).email.status, 'sent');
  const refused = async (sendAt) => (await mail('x', { sendAt })).status;
  assert.equal(await refused('2027-01-04T09:00:00'), 400);
  assert.equal(await refused('demain'), 400);
  assert.equal(await refused('2199-01-01T09:00:00Z'), 400);
  assert.equal(await refused('2027-13-45T09:00:00Z'), 400);
});

test('un essai depuis le dashboard part à toute heure', async () => {
  await closed();
  const { body } = await admin('POST', '/apps/app1/messages/mail/test', { email: 'essai@exemple.fr' });
  assert.deepEqual(body.results, [{ channel: 'email', status: 'sent', error: null }]);
  await always();
});

test('les horaires impossibles sont refusés, et minuit est la fin de la journée', async () => {
  const set = async (from, to) => (await admin('PUT', '/apps/app1/hours', { from, to })).status;
  assert.equal(await set('18:00', '08:00'), 400);
  assert.equal(await set('08:00', '08:00'), 400);
  assert.equal(await set('08:00', null), 400);
  assert.equal(await set('8h', '18h'), 400);
  assert.equal(await set('12:00', '00:00'), 204);
  assert.deepEqual((await admin('GET', '/apps/app1')).body.hours, { from: '12:00', to: '24:00' });
  assert.equal((await admin('PUT', '/apps/inconnue/hours', { from: null, to: null })).status, 404);
  await always();
});

// --- Liens ------------------------------------------------------------------------------

test("le push emporte l'adresse de la page à ouvrir", async () => {
  const push = { title: 'Colis', body: 'En route' };
  assert.equal((await write('colis', { push, link: ' /commandes/{{num}} ' })).status, 204);
  const saved = (await admin('GET', '/apps/app1')).body.messages.find((m) => m.event === 'colis');
  assert.equal(saved.link, '/commandes/{{num}}');

  await addDevice('app1', 'lien', 'ok-lien');
  await send('app1', { userId: 'lien', event: 'colis', data: { num: 'a/b' } });
  await settled('lien');
  const { data } = pushes.find((p) => p.ids.includes('ok-lien')).messages[0];
  assert.equal(data.link, '/commandes/a%2Fb');

  // Sans lien, rien ne change pour les apps.
  await write('colis', { push });
  await send('app1', { userId: 'lien', event: 'colis', idempotencyKey: 'sans-lien' });
  const sent = await eventually(() => pushes.filter((p) => p.ids.includes('ok-lien'))[1]);
  assert.deepEqual(Object.keys(sent.messages[0].data), ['event', 'notificationId']);
});

test("un lien inutilisable est refusé, ou signalé s'il vient de l'app", async () => {
  const push = { title: 'Colis', body: 'En route' };
  const { status, body } = await write('colis', { push, link: 'javascript:alert({{num}})' });
  assert.equal(status, 400);
  assert.match(body.message, /^Le lien commence par \//);

  await write('colis', { push, link: '{{adresse}}' });
  await send('app1', { userId: 'lien', event: 'colis', data: { adresse: 'www.a.fr' } });
  const { rows } = (await admin('GET', '/alerts?app=app1')).body;
  assert.match(
    rows.find((a) => a.key === 'blanks').detail,
    /^Pour « colis », il manque dans data : une adresse valable pour le lien\./,
  );
  assert.equal((await stateOf('lien')).link, '/commandes/a%2Fb');
  await request('DELETE', '/users', { key: keys.app1, body: { userId: 'lien' } });
  const left = await db.query("SELECT count(*)::int FROM notifications WHERE link IS NOT NULL");
  assert.equal(left.rows[0].count, 0, "le lien s'efface avec le reste du contenu");
});
