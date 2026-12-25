// Ce qu'une app envoie : quand, à quoi ça ressemble, et où ça mène.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { promisify } from 'node:util';
import {
  addDevice,
  admin,
  app,
  base,
  db,
  eventually,
  fakes,
  joinAs,
  keys,
  mailsTo,
  on,
  pushes,
  request,
  role,
  secrets,
  send,
  services,
  settled,
  start,
  statuses,
} from './service.mjs';
import { fakeSmtp } from './smtp.mjs';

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

// --- Habillage des emails ---------------------------------------------------------------

/** Une image PNG réduite à son en-tête, le seul que le service lit. */
function png(width, height) {
  const file = Buffer.alloc(24);
  Buffer.from('89504e470d0a1a0a', 'hex').copy(file);
  file.writeUInt32BE(width, 16);
  file.writeUInt32BE(height, 20);
  return file.toString('base64');
}
const STYLE = { color: '#AA272B', footer: 'DVGroup', siteUrl: 'https://boutique.fr/', replyTo: 'aide@boutique.fr' };
const dress = (style) => admin('PUT', '/apps/app1/style', { ...STYLE, ...style });
const TEXT = { title: 'Colis {{num}}', body: 'Bonjour **{{nom}}**', format: 'text', button: 'Suivre' };

test("un email en texte simple part habillé, avec le logo et l'adresse de réponse", async () => {
  // Le bouton a besoin d'une page, et une page a besoin de son site.
  const alone = await write('habille', { email: TEXT });
  assert.deepEqual([alone.status, alone.body.message], [400, 'Le bouton a besoin d’une page à ouvrir.']);
  const lost = await write('habille', { email: TEXT, link: '/colis/{{num}}' });
  assert.deepEqual([lost.status, lost.body.link], [400, '/apps/app1/settings/style']);

  const logo = png(400, 100);
  assert.equal((await dress({ logo })).status, 204);
  assert.equal((await write('habille', { email: TEXT, link: '/colis/{{num}}' })).status, 204);
  const saved = (await admin('GET', '/apps/app1')).body;
  assert.deepEqual(saved.messages.find((m) => m.event === 'habille').email, TEXT);
  assert.deepEqual(
    { ...saved.style, logo: Boolean(saved.style.logo) },
    { color: '#aa272b', footer: 'DVGroup', siteUrl: 'https://boutique.fr', replyTo: 'aide@boutique.fr', logo: true },
  );

  const data = { num: 7, nom: '<Léa>' };
  await mail('habit', { event: 'habille', data });
  await settled('habit');
  const [sent] = mailsTo('habit@exemple.fr');
  assert.deepEqual(sent.reply_to, { email: 'aide@boutique.fr' });
  assert.equal(sent.subject, 'Colis 7');
  assert.deepEqual(sent.content.map((c) => c.type), ['text/plain', 'text/html']);
  const [text, html] = sent.content.map((c) => c.value);
  assert.equal(text, 'Bonjour <Léa>\n\nSuivre : https://boutique.fr/colis/7\n\n--\nDVGroup');
  assert.match(html, /<strong>&lt;Léa&gt;<\/strong>/);
  assert.match(html, /<img src="cid:logo" alt="app1" width="200" height="50"/);
  assert.deepEqual(sent.attachments, [
    { content: logo, type: 'image/png', filename: 'logo.png', disposition: 'inline', content_id: 'logo' },
  ]);

  // L'aperçu montre exactement ce qui part, à l'image près.
  const preview = await admin('POST', '/apps/app1/preview', { email: TEXT, link: '/colis/{{num}}', data });
  assert.equal(preview.status, 200);
  assert.deepEqual([preview.body.email.title, preview.body.email.text, preview.body.push], ['Colis 7', text, null]);
  assert.equal(preview.body.email.html, html.replace('cid:logo', `data:image/png;base64,${logo}`));
});

test('un nouveau logo remplace tout de suite l’ancien', async () => {
  const last = async (userId) => {
    await mail(userId, { event: 'habille', data: { num: 1, nom: 'x' } });
    await settled(userId);
    return mailsTo(`${userId}@exemple.fr`)[0];
  };
  await dress({ color: '#112233' }); // sans logo dans l'appel : il ne change pas
  assert.equal((await last('logo1')).attachments.length, 1);
  const logo = png(60, 60);
  await dress({ logo });
  assert.equal((await last('logo2')).attachments[0].content, logo);
  await dress({ logo: null });
  const bare = await last('logo3');
  assert.equal(bare.attachments, undefined);
  assert.match(bare.content[1].value, />app1<\/strong>/);
});

test("l'aperçu montre un habillage avant de l'enregistrer", async () => {
  const preview = async (style) =>
    (await admin('POST', '/apps/app1/preview', { email: TEXT, style: { ...STYLE, ...style } })).body;
  const logo = png(100, 50);
  const { email } = await preview({ color: '#00ff00', logo });
  assert.match(email.html, /border-top:4px solid #00ff00/);
  assert.ok(email.html.includes(`data:image/png;base64,${logo}`));
  assert.doesNotMatch((await preview({ logo: null })).email.html, /<img/);
  assert.equal((await admin('GET', '/apps/app1')).body.style.color, '#aa272b', 'rien ne s’enregistre');

  // Un message à moitié écrit s'affiche quand même.
  const draft = await admin('POST', '/apps/app1/preview', {
    email: { title: '', body: '' },
    push: { title: '{{a}}', body: '' },
    link: '/x/{{a}}',
    data: { a: 'é' },
  });
  assert.deepEqual(draft.body.push, { title: 'é', body: '', link: '/x/%C3%A9' });
  assert.equal(draft.body.inbox, null);
  assert.equal(draft.body.email.html, '');
});

test("un habillage impossible est refusé, et un lecteur n'y touche pas", async () => {
  const refused = async (style) => {
    const { status, body } = await dress(style);
    assert.equal(status, 400);
    return body.message;
  };
  assert.match(await refused({ logo: Buffer.from('<svg/>').toString('base64') }), /PNG ou JPEG/);
  assert.match(await refused({ logo: Buffer.alloc(100_001).toString('base64') }), /100 Ko au plus/);
  assert.match(String(await refused({ color: 'rouge' })), /comme #3ea2f7/);
  assert.match(String(await refused({ siteUrl: 'https://boutique.fr/fr' })), /s'arrête avant/);
  assert.match(String(await refused({ siteUrl: 'boutique.fr' })), /s'arrête avant/);
  assert.match(String(await refused({ replyTo: 'aide' })), /adresse de réponse/);
  assert.equal((await admin('PUT', '/apps/inconnue/style', STYLE)).status, 404);

  const reader = await joinAs('lecteur-style@exemple.fr', await role('Lecteur du style', [on('app1', 'read')]));
  assert.deepEqual(
    await statuses(
      reader('PUT', '/apps/app1/style', STYLE),
      reader('POST', '/apps/app1/preview', { email: TEXT }),
      reader('POST', '/apps/app2/preview', { email: TEXT }),
    ),
    [403, 200, 403],
  );
});

test("un email en HTML part tel quel, avec une version texte", async () => {
  await write('brut', { email: { title: 'Brut', body: '<h1>Bonjour</h1><p>{{nom}}</p>' } });
  await mail('brut', { event: 'brut', data: { nom: '<Léa>' } });
  await settled('brut');
  const [sent] = mailsTo('brut@exemple.fr');
  assert.equal(sent.content[1].value, '<h1>Bonjour</h1><p>&lt;Léa&gt;</p>');
  assert.match(sent.content[0].value, /^BONJOUR\n+<Léa>$/);
});

// --- Versions et copie ------------------------------------------------------------------

test("chaque état d'un message se retrouve, même après sa suppression", async () => {
  const path = '/apps/app1/messages/suivi';
  const versions = async () => (await admin('GET', `${path}/versions`)).body;
  await write('suivi', { email: { title: 'Un', body: 'a' } });
  await write('suivi', { email: { title: 'Un', body: 'a' } }); // rien n'a changé
  await write('suivi', { email: { title: 'Deux', body: 'a' }, push: { title: 'P', body: 'p' }, link: '/x' });
  await write('suivi', { email: { title: 'Deux', body: 'b', format: 'text' }, anytime: true });
  const [last, second, first] = await versions();
  assert.deepEqual(
    [last, second, first].map((v) => v.changes),
    [["contenu de l'email", 'push', 'page à ouvrir', 'horaires'], ["objet de l'email", 'push', 'page à ouvrir'], []],
  );
  assert.equal(last.savedBy, 'moi@exemple.fr');
  assert.equal((await versions()).length, 3);

  const before = (await admin('GET', `${path}/versions/${second.id}`)).body;
  assert.deepEqual(before, {
    anytime: false,
    link: '/x',
    label: null,
    group: null,
    email: { title: 'Deux', body: 'a', format: 'html', button: null },
    push: { title: 'P', body: 'p' },
    inbox: null,
  });
  await admin('DELETE', path);
  await write('suivi', before);
  assert.deepEqual((await versions())[0].changes, last.changes);

  assert.deepEqual(
    await statuses(
      admin('GET', `${path}/versions/999999`),
      admin('GET', `/apps/app2/messages/suivi/versions/${second.id}`),
      admin('GET', `${path}/versions/un`),
    ),
    [404, 404, 400],
  );
});

test("un message d'avant les versions garde son état d'origine, et les plus vieux s'effacent", async () => {
  const path = '/apps/app1/messages/ancien';
  await db.query("INSERT INTO templates (app_id, event, channel, title, body) VALUES ('app1', 'ancien', 'email', 'Avant', 'a')");
  await write('ancien', { email: { title: 'Après', body: 'a' } });
  const [, origin] = (await admin('GET', `${path}/versions`)).body;
  assert.equal(origin.savedBy, null);
  assert.equal((await admin('GET', `${path}/versions/${origin.id}`)).body.email.title, 'Avant');

  for (let i = 0; i < 52; i++) await write('ancien', { email: { title: `Essai ${i}`, body: 'a' } });
  const kept = (await admin('GET', `${path}/versions`)).body;
  assert.equal(kept.length, 50);
  assert.equal((await admin('GET', `${path}/versions/${kept[0].id}`)).body.email.title, 'Essai 51');
});

test("les messages passent d'un environnement à l'autre, après comparaison", async () => {
  // app1 joue l'accp, app2 la prod.
  const at = (event, message) => admin('PUT', `/apps/app2/messages/${event}`, message);
  const same = { email: { title: 'Pareil', body: 'a' } };
  await write('pareil', same);
  await at('pareil', same);
  await at('prod-seule', same);
  await at('suivi', { email: { title: 'Vieux', body: 'a' } });
  await dress({ logo: png(10, 10), footer: 'Copié' });

  const file = (await admin('GET', '/apps/app1/export')).body;
  assert.equal(file.type, 'notify-messages');
  assert.deepEqual(file.style, { color: '#aa272b', footer: 'Copié', logo: png(10, 10) });
  const compare = async () => (await admin('POST', '/apps/app2/import/compare', { file })).body;
  const { from, messages, others, style } = await compare();
  const state = (list, event) => list.find((m) => m.event === event);
  assert.deepEqual([from, others, style], ['app1', ['prod-seule'], true]);
  assert.deepEqual(state(messages, 'pareil'), { event: 'pareil', state: 'same', changes: [] });
  assert.equal(state(messages, 'suivi').state, 'changed');
  assert.deepEqual(state(messages, 'habille'), { event: 'habille', state: 'new', changes: [] });

  // app2 n'a pas d'adresse de site, et un bouton en a besoin : rien ne passe.
  const load = (events, more = {}) =>
    admin('POST', '/apps/app2/import', { file, events, style: true, ...more });
  const refused = await load(['suivi', 'habille']);
  assert.deepEqual([refused.status, refused.body.link], [400, '/apps/app2/settings/style']);
  const app2 = async () => (await admin('GET', '/apps/app2')).body;
  assert.equal((await app2()).messages.find((m) => m.event === 'suivi').email.title, 'Vieux');
  assert.equal((await app2()).style.footer, '');

  await admin('PUT', '/apps/app2/style', { color: '#000000', footer: '', siteUrl: 'https://prod.fr', replyTo: 'a@prod.fr' });
  assert.deepEqual((await load(['suivi', 'habille'])).body, { count: 2 });
  const { style: after, messages: imported } = await app2();
  assert.deepEqual(after, { color: '#aa272b', footer: 'Copié', siteUrl: 'https://prod.fr', replyTo: 'a@prod.fr', logo: true });
  assert.deepEqual(state(imported, 'suivi'), state(file.messages, 'suivi'));
  assert.ok(state(imported, 'prod-seule'));
  assert.equal(state(imported, 'code'), undefined, 'pas choisi');
  const again = await compare();
  assert.deepEqual([state(again.messages, 'suivi').state, again.style], ['same', false]);
  const { rows: past } = (await admin('GET', '/history?app=app2')).body;
  assert.deepEqual([past[0].action, past[0].target, past[0].detail], ['message.import', '2', 'habille, suivi, habillage des emails']);
  // L'import se défait message par message.
  const [, before] = (await admin('GET', '/apps/app2/messages/suivi/versions')).body;
  assert.equal((await admin('GET', `/apps/app2/messages/suivi/versions/${before.id}`)).body.email.title, 'Vieux');
});

test("un fichier étranger ou trafiqué est refusé", async () => {
  const file = (await admin('GET', '/apps/app1/export')).body;
  const compare = async (more) =>
    admin('POST', '/apps/app2/import/compare', { file: { ...file, ...more } });
  const other = await compare({ type: 'autre' });
  assert.deepEqual([other.status, other.body.message], [400, ["Ce fichier ne vient pas de l'export des messages."]]);
  assert.equal((await compare({ messages: [{ event: '../x', email: { title: 'a', body: 'b' } }] })).status, 400);
  assert.equal((await compare({ messages: [{ event: 'x', email: { title: '', body: 'b' } }] })).status, 400);
  assert.equal((await compare({ style: { color: 'rouge', footer: '' } })).status, 400);

  // Un gros fichier passe ici, mais pas ailleurs.
  const big = { event: 'gros', email: { title: 'a', body: 'x'.repeat(190_000) } };
  assert.equal((await compare({ messages: Array.from({ length: 10 }, (_, i) => ({ ...big, event: `gros${i}` })) })).status, 200);
  assert.equal((await send('app1', { userId: 'x', data: { a: 'x'.repeat(8_500_000) } })).status, 413);

  const reader = await joinAs('lecteur-copie@exemple.fr', await role('Lecteur de copie', [on('app1', 'read')]));
  assert.deepEqual(
    await statuses(
      reader('GET', '/apps/app1/export'),
      reader('GET', '/apps/app2/export'),
      reader('POST', '/apps/app1/import/compare', { file }),
      reader('POST', '/apps/app1/import', { file, events: [], style: false }),
      reader('GET', '/apps/app1/messages/suivi/versions'),
    ),
    [200, 403, 403, 403, 200],
  );
});

// --- Préférences des personnes ----------------------------------------------------------

const PROMO = { email: { title: 'Promo', body: 'Moins cher', format: 'text' }, push: { title: 'Promo', body: 'x' }, label: ' Promotions ' };
const app1 = (method, path, body) => request(method, path, { key: keys.app1, body });
const choose = (userId, channel, accepted, event = 'promo') =>
  app1('PUT', '/preferences', { userId, event, channel, accepted });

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

test("un email facultatif permet de se désinscrire sans se connecter", async () => {
  await mail('will', { event: 'promo' });
  await settled('will');
  const [sent] = mailsTo('will@exemple.fr');
  const [, page] = sent.content[0].value.match(/choisir ses notifications : (\S+)$/);
  assert.match(page, /^https:\/\/notif\.exemple\.fr\/preferences\/[\w-]+$/);
  assert.ok(sent.content[1].value.includes(`href="${page}"`));
  assert.deepEqual(sent.headers, {
    'List-Unsubscribe': `<${page}/unsubscribe>`,
    'List-Unsubscribe-Post': 'List-Unsubscribe=One-Click',
  });
  // Rien dans le lien ne dit qui est la personne.
  const token = page.split('/').at(-1);
  assert.doesNotMatch(Buffer.from(token, 'base64url').toString('latin1'), /will|promo|app1/);

  const open = (method = 'GET', path = '', body) => request(method, `/public/preferences/${token}${path}`, { body });
  const { status, body } = await open();
  assert.equal(status, 200);
  assert.deepEqual([body.name, body.event, body.preferences.map((p) => p.label)], ['app1', 'promo', ['Promotions']]);
  const channels = async () => (await open()).body.preferences[0].channels;
  assert.deepEqual(await channels(), { email: true, push: true }, 'ouvrir la page ne désinscrit pas');
  assert.equal((await open('POST', '/unsubscribe')).status, 204);
  assert.deepEqual(await channels(), { email: false, push: true });
  const choices = [{ event: 'promo', channel: 'email', accepted: true }, { event: 'promo', channel: 'push', accepted: false }];
  assert.equal((await open('PUT', '', { choices })).status, 204);
  assert.deepEqual(await channels(), { email: true, push: false });

  const other = `${token.slice(0, -2)}AA`;
  assert.deepEqual(
    await statuses(
      request('GET', `/public/preferences/${other}`),
      request('POST', `/public/preferences/${other}/unsubscribe`),
      request('GET', '/public/preferences/x'),
      open('PUT', '', { choices: [{ event: 'obligatoire', channel: 'email', accepted: false }] }),
    ),
    [404, 404, 404, 422],
  );

  // Un email obligatoire n'a ni lien ni en-tête.
  await mail('will', { event: 'obligatoire' });
  const plain = await eventually(() => mailsTo('will@exemple.fr')[1]);
  assert.equal(plain.headers, undefined);
  // L'app peut mener à la même page, depuis ses réglages.
  const { url } = (await app1('GET', '/preferences?userId=will')).body;
  const mine = await request('GET', `/public/preferences/${url.split('/').at(-1)}`);
  assert.deepEqual([mine.body.event, mine.body.preferences.length], [null, 1]);
});

// --- Cloche -----------------------------------------------------------------------------

const BELL = { title: 'Colis {{num}}', body: '<b>{{num}}</b> en route' };
const inbox = async (userId, before) =>
  (await app1('GET', `/inbox?userId=${userId}${before ? `&before=${before}` : ''}`)).body;
const ring = (userId, more = {}) =>
  send('app1', { userId, event: 'cloche', data: { num: 1 }, ...more });

test("un message est dans la cloche dès la demande, jusqu'à ce qu'il soit lu", async () => {
  await write('cloche', { inbox: BELL, link: '/colis/{{num}}' });
  await closed(); // la cloche n'a pas d'horaires
  const { body } = await ring('vera');
  assert.deepEqual(body.map(({ channel, status, dueAt }) => [channel, status, dueAt]), [['inbox', 'sent', undefined]]);
  const { unread, items, next } = await inbox('vera');
  assert.deepEqual([unread, next], [1, null]);
  const [{ id, at, ...item }] = items;
  assert.deepEqual(item, { event: 'cloche', title: 'Colis 1', body: '<b>1</b> en route', link: '/colis/1', read: false });
  assert.ok(Date.now() - new Date(at) < 5_000);
  assert.deepEqual((await inbox('autre')).items, []);

  const read = (userId, ids) => app1('POST', '/inbox/read', { userId, ids });
  await read('autre', [id]); // le message d'une autre personne
  assert.equal((await inbox('vera')).unread, 1);
  assert.equal((await read('vera', [id])).status, 204);
  const after = await inbox('vera');
  assert.deepEqual([after.unread, after.items[0].read], [0, true]);
  await ring('vera');
  await ring('vera');
  assert.equal((await inbox('vera')).unread, 2);
  await read('vera');
  assert.equal((await inbox('vera')).unread, 0);
  await always();

  // Il compte à part : ni envoi, ni délai.
  const { totals, events } = (await admin('GET', '/stats?app=app1&period=7')).body;
  assert.deepEqual([totals.inbox, totals.read], [3, 3]);
  const row = events.find((e) => e.event === 'cloche');
  assert.deepEqual([row.channel, row.sent, row.read, row.median], ['inbox', 3, 3, null]);
  const log = (await admin('GET', '/notifications?app=app1&channel=inbox&period=7')).body.rows;
  assert.ok(log.length === 3 && log.every((r) => r.readAt));

  assert.deepEqual(
    await statuses(
      app1('GET', '/inbox'),
      app1('GET', '/inbox?userId=vera&before=x'),
      app1('POST', '/inbox/read', { userId: 'vera', ids: ['x'] }),
      request('GET', '/inbox?userId=vera'),
    ),
    [400, 400, 400, 401],
  );
});

test("la cloche se lit page par page, sans ce qui est périmé ou effacé", async () => {
  for (let i = 1; i <= 23; i++) await ring('ugo', { data: { num: i } });
  await ring('ugo', { data: { num: 'périmé' }, ttl: 1 });
  await db.query("UPDATE notifications SET body = '' WHERE user_id = 'ugo' AND title = 'Colis 2'");
  await sleep(1_100);
  const first = await inbox('ugo');
  assert.deepEqual([first.items.length, first.items[0].title, first.unread], [20, 'Colis 23', 22]);
  const second = await inbox('ugo', first.next);
  assert.deepEqual([second.items.map((i) => i.title), second.next], [['Colis 3', 'Colis 1'], null]);
  await app1('DELETE', '/users', { userId: 'ugo' });
  assert.deepEqual((await inbox('ugo')).items, []);
});

test("un message programmé ou suspendu n'entre dans la cloche qu'à son heure", async () => {
  const sendAt = new Date(Date.now() + 1_000).toISOString();
  const { body } = await ring('tom', { sendAt });
  assert.deepEqual([body[0].status, body[0].dueAt], ['queued', sendAt]);
  assert.deepEqual((await inbox('tom')).items, []);
  await eventually(async () => (await inbox('tom')).unread === 1, 'le message programmé');

  await admin('POST', '/apps/app1/pause');
  assert.equal((await ring('tom')).body[0].status, 'queued');
  assert.equal((await inbox('tom')).unread, 1);
  await admin('POST', '/apps/app1/resume');
  await eventually(async () => (await inbox('tom')).unread === 2, 'la reprise');

  // Il s'annule et se refuse comme les autres.
  const idempotencyKey = randomUUID();
  await ring('tom', { sendAt: new Date(Date.now() + 60_000).toISOString(), idempotencyKey });
  assert.deepEqual((await app1('DELETE', '/notify', { idempotencyKey })).body, { canceled: 1 });
  await write('cloche', { inbox: BELL, label: 'Colis' });
  assert.equal((await choose('tom', 'inbox', false, 'cloche')).status, 204);
  assert.equal((await ring('tom')).body[0].status, 'refused');
  assert.equal((await inbox('tom')).unread, 2);
});

test('un message part par les trois canaux, chacun avec son texte', async () => {
  const saved = { email: { title: 'E', body: 'e' }, push: { title: 'P', body: 'p' }, inbox: { title: 'C', body: 'c' } };
  await write('partout', saved);
  const { body } = await mail('sam', { event: 'partout' });
  assert.deepEqual(body.map((r) => r.channel).sort(), ['email', 'inbox', 'push']);
  await settled('sam');
  assert.deepEqual((await inbox('sam')).items.map((i) => i.body), ['c']);
  const { body: preview } = await admin('POST', '/apps/app1/preview', { ...saved, link: '/x' });
  assert.deepEqual([preview.push, preview.inbox], [{ title: 'P', body: 'p', link: '/x' }, { title: 'C', body: 'c', link: '/x' }]);
  assert.equal((await write('partout', { inbox: { title: '', body: 'c' } })).status, 400);
});

// --- Client typé ------------------------------------------------------------------------

test("une app vérifie ses appels d'après les messages du dashboard", async () => {
  const { events } = (await app1('GET', '/events')).body;
  const of = (event) => events.find((e) => e.event === event);
  assert.deepEqual(of('habille'), { event: 'habille', channels: ['email'], variables: ['num', 'nom'] });
  assert.deepEqual(of('cloche'), { event: 'cloche', channels: ['inbox'], variables: ['num'] });
  await write('chiffres', { push: { title: '{{2024}}', body: '{{été}} {{2024}}' }, link: '/{{page}}' });

  const file = join(secrets, 'notify-events.d.ts');
  const types = (...args) =>
    promisify(execFile)(process.execPath, ['../../client/notify-types.mjs', file, ...args], {
      env: { ...process.env, NOTIFY_URL: base, NOTIFY_API_KEY: keys.app1 },
    });
  await assert.rejects(types('--check'), (e) => /n'est plus à jour/.test(e.stderr));
  await types();
  const written = readFileSync(file, 'utf8');
  assert.match(written, /  'chiffres': \{\n    channels: 'push';\n    data: \{ '2024': NotifyValue; été: NotifyValue; page: NotifyValue \};/);
  assert.match(written, /  'mail': \{\n    channels: 'email';\n    data: \{\};/);
  // Prettier ne doit pas faire croire à un changement.
  writeFileSync(file, written.replaceAll("'", '"').replaceAll('\n', '\r\n'));
  assert.match((await types('--check')).stdout, /est à jour/);
  await write('chiffres', { push: { title: 'x', body: '{{autre}}' } });
  await assert.rejects(types('--check'), (e) => /n'est plus à jour/.test(e.stderr));
  await assert.rejects(
    promisify(execFile)(process.execPath, ['../../client/notify-types.mjs', file], {
      env: { ...process.env, NOTIFY_URL: base, NOTIFY_API_KEY: 'x' },
    }),
    (e) => /notify 401/.test(e.stderr),
  );
});

// --- Serveur de secours -----------------------------------------------------------------

test('SendGrid en panne, les emails partent par le secours, et une alerte le dit', async () => {
  const smtp = await fakeSmtp();
  process.env.SMTP_URL = smtp.url;
  fakes.down = true;
  try {
    await mail('rose');
    assert.equal((await settled('rose')).email.status, 'sent');
    assert.match(smtp.mails[0], /^To: rose@exemple\.fr$/m);
    const { via, error } = (await admin('GET', '/notifications?app=app1&search=rose&period=7')).body.rows[0];
    assert.deepEqual([via, error], ['smtp', 'SendGrid 503 : en panne']);
    await services.watcher.check();
    const alert = async (key) =>
      (await admin('GET', '/alerts')).body.rows.find((a) => a.key === key);
    assert.match((await alert('fallback')).detail, /^1 en 5 minutes\. Cause : SendGrid 503 : en panne\./);
    assert.equal(await alert('backup'), undefined);

    // Le secours tombe à son tour : le message attend, et l'équipe est prévenue.
    smtp.close();
    const { closeBackup } = await import('../dist/smtp.js');
    closeBackup();
    process.env.SMTP_URL = 'smtp://127.0.0.1:1';
    await mail('paul');
    const waiting = await eventually(async () => (await stateOf('paul')).error, 'le premier échec');
    assert.match(waiting, /^SendGrid 503 : en panne\. Serveur de secours : .*ECONNREFUSED/);
    assert.equal((await stateOf('paul')).status, 'queued');
    services.mailChecks.backupChecked = 0;
    await services.watcher.check();
    assert.match((await alert('backup')).detail, /Vérifiez SMTP_URL/);
  } finally {
    fakes.down = false;
    delete process.env.SMTP_URL;
    smtp.close();
  }
  assert.equal((await settled('paul')).email.status, 'sent');
  assert.equal((await stateOf('paul')).via, null);
});
