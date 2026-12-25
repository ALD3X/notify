// Les alertes : ce qui les ouvre, qui elles préviennent, comment elles se ferment.
import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, hkdfSync, randomBytes, randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import {
  admin,
  app,
  base,
  callsTo,
  clearAlerts,
  db,
  eventually,
  joinAs,
  keys,
  mailsTo,
  on,
  openAlerts,
  past,
  problems,
  removeRules,
  request,
  role,
  send,
  services,
  session,
  settled,
  start,
  statuses,
  webhook,
  websites,
  worldUrl,
} from './service.mjs';

start(11);

/** Un navigateur abonné aux push : ses clés, et de quoi lire ce qu'il reçoit. */
const browsers = new Map();
function browser(path) {
  const ecdh = createECDH('prime256v1');
  const p256dh = ecdh.generateKeys();
  const auth = randomBytes(16);
  const endpoint = `https://fcm.googleapis.com/fcm/send/${path}`;
  browsers.set(endpoint, { ecdh, p256dh, auth, received: [] });
  return {
    subscription: { endpoint, p256dh: p256dh.toString('base64url'), auth: auth.toString('base64url') },
    received: browsers.get(endpoint).received,
  };
}

/** Le service de push du navigateur. Déchiffre comme lui, d'après la RFC 8291. */
websites['https://fcm.googleapis.com/'] = async function pushService(url, { headers, body, redirect }) {
  assert.equal(redirect, 'manual', "suivre une redirection sortirait des adresses permises");
  const path = String(url).split('/').at(-1);
  if (path.startsWith('parti')) return new Response('', { status: 410 });
  if (path.startsWith('panne')) return new Response('indisponible', { status: 503 });
  assert.match(headers.Authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/);
  const { ecdh, p256dh, auth, received } = browsers.get(String(url));
  const bytes = Buffer.from(body);
  const salt = bytes.subarray(0, 16);
  const sender = bytes.subarray(21, 21 + bytes[20]);
  const sealed = bytes.subarray(21 + bytes[20]);
  const derive = (key, salt, info, length) =>
    Buffer.from(hkdfSync('sha256', key, salt, Buffer.concat(info), length));
  const secret = derive(ecdh.computeSecret(sender), auth, [Buffer.from('WebPush: info\0'), p256dh, sender], 32);
  const key = derive(secret, salt, [Buffer.from('Content-Encoding: aes128gcm\0')], 16);
  const nonce = derive(secret, salt, [Buffer.from('Content-Encoding: nonce\0')], 12);
  const decipher = createDecipheriv('aes-128-gcm', key, nonce).setAuthTag(sealed.subarray(-16));
  const clear = Buffer.concat([decipher.update(sealed.subarray(0, -16)), decipher.final()]);
  received.push(JSON.parse(clear.subarray(0, clear.lastIndexOf(2)).toString()));
  return new Response('', { status: 201 });
};

const report = (appId, body) => request('POST', '/alerts', { key: keys[appId], body });
const alertMails = (to) =>
  mailsTo(to).filter((m) => m.categories[0] === 'alertes').map((m) => m.subject);
/** Laisse passer deux tours complets, pour vérifier que rien ne part. */
const settle = async () => {
  for (let i = 0; i < 2; i++) {
    await sleep(100);
    await services.dispatcher.run();
  }
};
const rule = (more) => ({
  name: 'Règle',
  active: true,
  level: 'warn',
  everywhere: true,
  service: false,
  apps: [],
  afterMinutes: 0,
  repeatMinutes: null,
  roles: [],
  users: [],
  byEmail: false,
  byPush: false,
  channels: [],
  ...more,
});
async function addRule(more) {
  const { status, body } = await admin('POST', '/alerting/rules', rule(more));
  assert.equal(status, 201, JSON.stringify(body));
  return body.id;
}
test("une app signale un problème, et ses répétitions n'en font qu'une alerte", async () => {
  await clearAlerts();
  const problem = { level: 'warn', key: 'paiement', title: 'Paiement lent', detail: '4 s' };
  assert.equal((await report('app1', problem)).status, 202);
  await report('app1', { ...problem, level: 'error', title: 'Paiement en panne' });
  await report('app1', { ...problem, title: 'Paiement encore lent' });
  await report('app2', problem); // la même clé, mais une autre app

  const alerts = await openAlerts();
  assert.deepEqual(
    alerts.map(({ app, level, title, count }) => [app, level, title, count]),
    [
      ['app1', 'error', 'Paiement encore lent', 3], // le plus haut niveau atteint
      ['app2', 'warn', 'Paiement lent', 1],
    ],
  );
  const settle = (appId, key) => request('POST', '/alerts/resolve', { key: keys[appId], body: { key } });
  assert.equal((await settle('app2', 'paiement')).status, 204);
  assert.equal((await settle('app2', 'inconnue')).status, 204);
  assert.deepEqual((await openAlerts()).map((a) => a.app), ['app1']);
  await report('app2', problem);
  const ids = (await admin('GET', '/alerts?state=resolved')).body.rows.map((a) => a.id);
  assert.ok(!(await openAlerts()).some((a) => ids.includes(a.id)), 'un nouveau problème, une nouvelle alerte');

  // Une app ne remplace pas une alerte du service en reprenant sa clé.
  await db.query(`INSERT INTO alerts (app_id, key, reported, level, title, detail)
    VALUES ('app1', 'limit', false, 'critical', 'Envois suspendus', '')`);
  await report('app1', { level: 'log', key: 'limit', title: 'Tout va bien' });
  await settle('app1', 'limit');
  const [kept] = (await openAlerts()).filter((a) => a.key === 'limit');
  assert.deepEqual([kept.title, kept.reported], ['Envois suspendus', false]);

  for (const [body, message] of [
    [{ title: 'x' }, 'level vaut log, warn, error, critical'],
    [{ level: 'error', title: ' ' }, 'title est vide'],
    [{ level: 'fatal', title: 'x' }, 'level vaut log, warn, error, critical'],
  ]) {
    const refused = await report('app1', body);
    assert.deepEqual([refused.status, refused.body.message], [400, [message]]);
  }
  assert.equal((await request('POST', '/alerts', { key: 'faux', body: problem })).status, 401);
});

test("une app qui signale tout et n'importe quoi ne noie pas les autres alertes", async () => {
  await clearAlerts();
  for (let i = 0; i < 105; i++) await report('app1', { level: 'warn', title: `Commande ${i} ratée` });
  await report('app1', { level: 'error', title: 'Commande 3 ratée' }); // déjà ouverte
  const alerts = await openAlerts();
  assert.equal(alerts.length, 101);
  const rest = alerts.find((a) => a.key === 'trop-d-alertes');
  assert.equal(rest.count, 5);
  assert.match(rest.detail, /La dernière : Commande 104 ratée/);
  assert.equal(alerts[0].title, 'Commande 3 ratée');
});

test("chacun voit les alertes des apps qu'il peut lire, et les traite s'il peut les modifier", async () => {
  await clearAlerts();
  await report('app1', { level: 'error', title: 'Dans app1' });
  await report('app2', { level: 'log', title: 'Dans app2' });
  await db.query(`INSERT INTO alerts (key, reported, level, title, detail)
    VALUES ('redis', false, 'critical', 'Redis ne répond pas', '')`);

  const reader = await joinAs('veilleur@exemple.fr', await role('Veille app1', [on('app1', 'read')]));
  const writer = await joinAs('agent@exemple.fr', await role('Agent app1', [on('app1', 'write')]));
  const everywhere = await joinAs('tout@exemple.fr', await role('Tout voir', [on(null, 'read')]));
  const titles = async (call) => (await openAlerts(call)).map((a) => a.title);
  assert.deepEqual(await titles(reader), ['Dans app1']);
  assert.deepEqual(await titles(everywhere), ['Redis ne répond pas', 'Dans app1', 'Dans app2']);
  const waiting = async (call) => (await call('GET', '/session')).body.waitingAlerts;
  assert.equal(await waiting(everywhere), 2); // une simple info n'attend personne
  assert.equal(await waiting(reader), 1);

  const [redis, mine, other] = await openAlerts();
  assert.deepEqual((await openAlerts(reader)).map((a) => a.canChange), [false]);
  assert.deepEqual((await openAlerts(writer)).map((a) => a.canChange), [true]);
  const act = (call, alert, action) => call('POST', `/alerts/${alert.id}/${action}`);
  assert.deepEqual(
    await statuses(
      reader('GET', `/alerts/${mine.id}`),
      reader('GET', `/alerts/${other.id}`),
      writer('GET', `/alerts/${redis.id}`),
      act(reader, mine, 'acknowledge'),
      act(everywhere, redis, 'resolve'),
      act(writer, other, 'resolve'),
      act(writer, mine, 'acknowledge'),
    ),
    [200, 404, 404, 403, 403, 404, 204],
  );
  assert.equal((await openAlerts(reader))[0].acknowledgedBy, 'agent@exemple.fr');
  assert.equal(await waiting(reader), 0);

  // Plus grave que ce qui avait été pris en charge : quelqu'un doit la reprendre.
  await report('app1', { level: 'critical', title: 'Dans app1' });
  assert.equal((await openAlerts(reader))[0].acknowledgedBy, null);
  assert.equal((await act(writer, mine, 'resolve')).status, 204);
  assert.deepEqual(await titles(reader), []);
  const [done] = (await reader('GET', '/alerts?state=resolved&app=app1')).body.rows;
  assert.deepEqual([done.title, done.resolvedBy], ['Dans app1', 'agent@exemple.fr']);
});

test('une alerte prévient les bonnes personnes, une seule fois, puis dit quand c’est fini', async () => {
  await clearAlerts();
  const { body: before } = await admin('GET', '/alerting');
  assert.deepEqual(
    before.rules.map(({ name, level, everywhere, byEmail }) => ({ name, level, everywhere, byEmail })),
    [{ name: 'Erreurs, pour les administrateurs', level: 'error', everywhere: true, byEmail: true }],
  );

  // Sans expéditeur, aucun email d'alerte ne part.
  await report('app1', { level: 'error', title: 'Trop tôt' });
  await settle();
  assert.deepEqual(alertMails('moi@exemple.fr'), []);
  await clearAlerts();
  const settings = { senderName: 'Alertes', senderEmail: 'alertes@exemple.fr', dashboardUrl: 'https://notif.exemple.fr/' };
  assert.equal((await admin('PUT', '/alerting/settings', settings)).status, 204);

  const support = await role('Support', [on('app1', 'read')]);
  await joinAs('support@exemple.fr', support);
  await joinAs('ailleurs@exemple.fr', await role('Ailleurs', [on('app2', 'read')]));
  await addRule({
    name: 'Support app1',
    everywhere: false,
    apps: ['app1', 'app2'],
    roles: [support],
    users: ['support@exemple.fr', 'ailleurs@exemple.fr'], // déjà visée par son rôle
    byEmail: true,
  });

  await report('app1', { level: 'warn', key: 'stock', title: 'Stock bas', detail: '3 <restants>' });
  const [mail] = await eventually(() => {
    const found = mailsTo('support@exemple.fr');
    return found.length && found;
  }, "l'email du support");
  assert.equal(mail.subject, '[Avertissement] app1 : Stock bas');
  assert.deepEqual(mail.from, { email: 'alertes@exemple.fr', name: 'Alertes' });
  assert.deepEqual(mail.content.map((c) => c.type), ['text/plain', 'text/html']);
  assert.match(mail.content[1].value, /3 &lt;restants&gt;/);
  const [alert] = await openAlerts();
  assert.match(mail.content[1].value, new RegExp(`https://notif.exemple.fr/alerts/${alert.id}`));

  await report('app1', { level: 'warn', key: 'stock', title: 'Stock bas' });
  await settle();
  assert.equal(alertMails('support@exemple.fr').length, 1, 'une répétition ne dérange pas');
  // Elle n'a pas le droit de lire app1 : la règle ne le lui montre pas.
  assert.deepEqual(alertMails('ailleurs@exemple.fr'), []);
  assert.deepEqual(alertMails('moi@exemple.fr'), [], 'un avertissement est sous le seuil des administrateurs');

  await report('app1', { level: 'critical', key: 'stock', title: 'Stock vide' });
  await eventually(() => alertMails('moi@exemple.fr').length, "l'email des administrateurs");
  await eventually(() => alertMails('support@exemple.fr').length === 2, "l'aggravation");
  assert.deepEqual(alertMails('moi@exemple.fr'), ['[Critique] app1 : Stock vide']);
  assert.equal(alertMails('support@exemple.fr')[1], '[Aggravée, critique] app1 : Stock vide');

  await admin('POST', `/alerts/${alert.id}/resolve`);
  await eventually(() => alertMails('support@exemple.fr').length === 3, 'la fin');
  assert.equal(alertMails('support@exemple.fr')[2], '[Résolue] app1 : Stock vide');
  await settle();
  assert.equal(alertMails('moi@exemple.fr').length, 1, 'qui ferme une alerte le sait déjà');

  const { body: details } = await admin('GET', `/alerts/${alert.id}`);
  const known = ['moi@exemple.fr', 'support@exemple.fr', 'ailleurs@exemple.fr'];
  assert.deepEqual(
    details.deliveries
      .filter((d) => known.includes(d.target))
      .map((d) => [d.kind, d.via, d.target, Boolean(d.sentAt)])
      .sort(),
    [
      ['opened', 'email', 'moi@exemple.fr', true],
      ['opened', 'email', 'support@exemple.fr', true],
      ['raised', 'email', 'support@exemple.fr', true],
      ['resolved', 'email', 'support@exemple.fr', true],
    ],
  );
});

test("une personne dont l'accès est retiré n'apprend plus rien", async () => {
  await clearAlerts();
  await removeRules();
  const support = await role('Support de passage', [on('app1', 'read')]);
  await joinAs('passage@exemple.fr', support);
  await addRule({ name: 'Passage', roles: [support], users: ['moi@exemple.fr'], byEmail: true });
  const start = alertMails('moi@exemple.fr').length;
  await report('app1', { level: 'error', key: 'court', title: 'Souci court' });
  await eventually(() => alertMails('passage@exemple.fr').length, "l'email");
  assert.equal((await admin('DELETE', '/users/passage@exemple.fr')).status, 204);
  await request('POST', '/alerts/resolve', { key: keys.app1, body: { key: 'court' } });
  await eventually(() => alertMails('moi@exemple.fr').length === start + 2, 'la fin, pour qui reste');
  await settle();
  assert.equal(alertMails('passage@exemple.fr').length, 1);
});

test("une règle peut attendre, puis relancer tant que personne ne s'en occupe", async () => {
  await clearAlerts();
  await removeRules();
  await addRule({ name: 'Astreinte', afterMinutes: 15, repeatMinutes: 30, users: ['moi@exemple.fr'], byEmail: true });
  const start = alertMails('moi@exemple.fr').length;
  const sent = () => alertMails('moi@exemple.fr').slice(start);

  await report('app1', { level: 'error', title: 'Import en panne' });
  await settle();
  assert.deepEqual(sent(), []);
  await db.query("UPDATE alerts SET opened_at = now() - interval '16 minutes'");
  await settle();
  assert.deepEqual(sent(), ['[Erreur] app1 : Import en panne']);

  const later = (minutes) =>
    db.query('UPDATE alert_notices SET sent_at = sent_at - make_interval(mins => $1)', [minutes]);
  await later(29);
  await settle();
  assert.equal(sent().length, 1);
  await later(1);
  await settle();
  await later(30);
  await settle();
  assert.deepEqual(sent().slice(1), Array(2).fill('[Toujours en cours, erreur] app1 : Import en panne'));

  const [alert] = await openAlerts();
  await admin('POST', `/alerts/${alert.id}/acknowledge`);
  await later(60);
  await settle();
  assert.equal(sent().length, 3, "quelqu'un s'en occupe : plus de relance");

  // Prise en charge avant la fin du délai : la règle n'a plus à prévenir.
  await clearAlerts();
  await report('app1', { level: 'error', title: 'Vite réglé' });
  await admin('POST', `/alerts/${(await openAlerts())[0].id}/acknowledge`);
  await db.query("UPDATE alerts SET opened_at = now() - interval '1 hour'");
  await settle();
  assert.equal(sent().length, 3);
});

test('Teams, Slack et les autres outils reçoivent leur format, et leur adresse reste secrète', async () => {
  await clearAlerts();
  await removeRules();
  const add = async (name, kind, path) =>
    (await admin('POST', '/alerting/channels', { name, kind, url: worldUrl(path) })).body.id;
  const channels = [
    await add('Astreinte', 'teams', '/teams/secret-1'),
    await add('Dev', 'slack', '/slack/secret-2'),
    await add('Suivi', 'webhook', '/outil/secret-3'),
    await add('En panne', 'slack', '/panne/secret-4'),
  ];
  const everything = JSON.stringify((await admin('GET', '/alerting')).body);
  const { rows: stored } = await db.query('SELECT * FROM alert_channels');
  assert.ok(!/secret-\d/.test(everything), "l'adresse ne ressort pas de l'API");
  assert.ok(!stored.some((c) => c.url.includes('secret')), "l'adresse est chiffrée en base");
  assert.equal(stored[0].host, new URL(worldUrl('/')).host);

  assert.equal((await admin('POST', `/alerting/channels/${channels[0]}/test`)).status, 204);
  assert.match(JSON.stringify(callsTo('/teams/secret-1')), /Ceci est un essai/);
  const failed = await admin('POST', `/alerting/channels/${channels[3]}/test`);
  assert.equal(failed.status, 400);
  assert.match(failed.body.message, /^L'essai n'est pas parti : 127\.0\.0\.1:\d+ a répondu 500 réponse du salon\.$/);

  await addRule({ name: 'Partout', channels });
  await report('app1', { level: 'error', title: 'Panne A' });
  await report('app2', { level: 'critical', title: 'Panne B' });
  await eventually(() => callsTo('/outil/secret-3').length, 'le webhook');
  await eventually(() => callsTo('/teams/secret-1').length === 2 && callsTo('/slack/secret-2').length, 'les salons');

  // Deux alertes au même instant ne font qu'un message.
  assert.deepEqual(callsTo('/outil/secret-3')[0].alerts.map((a) => a.title), ['Panne B', 'Panne A']);
  assert.equal(callsTo('/slack/secret-2').length, 1);
  assert.match(callsTo('/slack/secret-2')[0].text, /^\*Critique, app2\*\n<https:\/\/notif\.exemple\.fr\/alerts\//);
  const card = callsTo('/teams/secret-1')[1].attachments[0].content;
  assert.deepEqual([card.type, card.body.length], ['AdaptiveCard', 2]);

  // Le salon en panne n'empêche pas les autres. Il sera réessayé, et l'erreur se voit.
  const [critical] = await openAlerts();
  const { body } = await eventually(async () => {
    const alert = await admin('GET', `/alerts/${critical.id}`);
    return alert.body.deliveries.some((d) => d.error) && alert;
  }, "l'erreur du salon en panne");
  const broken = body.deliveries.find((d) => d.target === 'En panne');
  assert.match(broken.error, /a répondu 500/);
  assert.equal(broken.sentAt, null);
  const before = callsTo('/panne/secret-4').length;
  await settle();
  assert.equal(callsTo('/panne/secret-4').length, before, 'pas avant 30 secondes');
  await db.query('UPDATE alert_deliveries SET due_at = now() WHERE sent_at IS NULL');
  await settle();
  assert.equal(callsTo('/panne/secret-4').length, before + 1);
  const listed = (await admin('GET', '/alerting')).body.channels;
  assert.match(listed.find((c) => c.name === 'En panne').lastError, /500/);
  assert.equal(listed.find((c) => c.name === 'Dev').lastError, null);

  const wrong = await admin('POST', '/alerting/channels', { name: 'x', kind: 'teams', url: 'ftp://x' });
  assert.deepEqual(
    [wrong.status, wrong.body.message],
    [400, ["Cette adresse n'est pas valide. Elle commence par https://."]],
  );
  for (const id of channels) await admin('DELETE', `/alerting/channels/${id}`);
});

test("les alertes arrivent par push dans le navigateur, sans passer par Firebase", async () => {
  await clearAlerts();
  await removeRules();
  const { body: empty } = await admin('GET', '/account/devices');
  assert.match(empty.publicKey, /^[\w-]{87}$/);
  assert.deepEqual(empty.devices, []);
  assert.equal((await admin('GET', '/account/devices')).body.publicKey, empty.publicKey);
  const { rows } = await db.query('SELECT push_private_key FROM settings');
  assert.ok(rows[0].push_private_key.length > 32, 'la clé privée est chiffrée');

  const laptop = browser('portable');
  const add = (name, subscription) => admin('POST', '/account/devices', { name, ...subscription });
  const created = await add('Chrome sur Mac', laptop.subscription);
  assert.equal(created.status, 201);
  const { body: listed } = await admin('GET', '/account/devices');
  assert.deepEqual(listed.devices.map(({ id, name }) => [id, name]), [[created.body.id, 'Chrome sur Mac']]);
  assert.deepEqual(laptop.received, [
    { title: 'Alertes activées', body: 'Les alertes arriveront ici.', tag: 'bienvenue', path: '/alerts' },
  ]);

  // L'adresse vient du navigateur : elle ne doit pas faire appeler n'importe quoi par l'API.
  for (const endpoint of ['http://169.254.169.254/latest', 'https://interne.exemple.fr/x', 'https://evil-googleapis.com/x']) {
    const refused = await add('x', { ...laptop.subscription, endpoint });
    assert.deepEqual(
      [refused.status, refused.body.message],
      [400, 'Le service de push de ce navigateur est inconnu.'],
    );
  }
  const down = await add('x', browser('panne').subscription);
  assert.equal(down.body.message, "Le push d'essai n'est pas parti : fcm.googleapis.com a répondu 503 indisponible.");

  await addRule({ name: 'Push', users: ['moi@exemple.fr'], byPush: true });
  await report('app1', { level: 'critical', title: 'Panne du site', detail: 'Erreur 500' });
  await eventually(() => laptop.received.length === 2, 'le push');
  const [alert] = await openAlerts();
  assert.deepEqual(laptop.received[1], {
    title: 'Critique, app1',
    body: 'Panne du site\nErreur 500',
    tag: alert.id,
    path: `/alerts/${alert.id}`,
  });

  // Un navigateur désabonné est oublié, sans empêcher les autres de recevoir.
  const { rows: added } = await db.query(
    `INSERT INTO alert_devices (email, name, endpoint, p256dh, auth)
     SELECT email, 'Ancien', 'https://fcm.googleapis.com/fcm/send/parti', p256dh, auth FROM alert_devices
     RETURNING id`,
  );
  await report('app2', { level: 'critical', title: 'Autre panne' });
  await eventually(() => laptop.received.length === 3, 'le push suivant');
  const devices = async () => (await admin('GET', '/account/devices')).body.devices;
  await eventually(async () => (await devices()).every((d) => d.id !== added[0].id), "l'oubli");

  const [mine] = await devices();
  const someone = await joinAs('curieuse@exemple.fr', await role('Curieuse', [on('app1', 'read')]));
  await someone('DELETE', `/account/devices/${mine.id}`);
  assert.equal((await devices()).length, 1, "on ne retire que ses propres navigateurs");
  await admin('DELETE', `/account/devices/${mine.id}`);
  assert.deepEqual(await devices(), []);
});

test('une règle qui ne préviendrait personne est refusée, avec une explication', async () => {
  const refuse = async (more, message) => {
    const { status, body } = await admin('POST', '/alerting/rules', rule(more));
    assert.deepEqual([status, [body.message].flat()], [400, [message]]);
  };
  const me = { users: ['moi@exemple.fr'], byEmail: true };
  await refuse({ ...me, name: ' ' }, 'Donnez un nom à la règle.');
  await refuse({ ...me, everywhere: false }, 'Choisissez les apps que cette règle surveille.');
  await refuse({}, 'Choisissez qui prévenir : des personnes, ou un salon.');
  await refuse({ ...me, byEmail: false }, 'Choisissez comment prévenir ces personnes : email ou push.');
  assert.equal((await admin('POST', '/alerting/rules', rule({ ...me, afterMinutes: 7 }))).status, 400);

  await removeRules();
  const id = await addRule({ ...me, name: 'Première version' });
  // Une personne partie ou une app supprimée entre-temps est simplement ignorée.
  const next = { ...me, name: 'Seconde version', everywhere: false, service: true, apps: ['app2', 'disparue'] };
  assert.equal((await admin('PUT', `/alerting/rules/${id}`, rule({ ...next, repeatMinutes: 60 }))).status, 204);
  const [saved] = (await admin('GET', '/alerting')).body.rules;
  assert.deepEqual(saved, { id, ...rule({ ...next, apps: ['app2'], repeatMinutes: 60 }) });
  assert.equal((await admin('PUT', `/alerting/rules/${randomUUID()}`, rule(me))).status, 404);
  assert.equal((await admin('DELETE', `/alerting/rules/${randomUUID()}`)).status, 404);

  // L'essai par email ne va qu'à la personne qui le demande.
  const start = alertMails('moi@exemple.fr').length;
  assert.equal((await admin('POST', '/alerting/settings/test')).status, 204);
  assert.deepEqual(alertMails('moi@exemple.fr').slice(start), ['[Info] Service de notifications : Ceci est un essai']);
});

test('le service repère lui-même les pannes, puis constate leur fin', async () => {
  await clearAlerts();
  await removeRules();
  await db.query("UPDATE notifications SET created_at = created_at - interval '2 days', sent_at = sent_at - interval '2 days'");
  const { check } = services.watcher;
  const watch = check.bind(services.watcher);
  await watch();
  assert.deepEqual(await problems(), []);

  // Quatre échecs de suite peuvent venir de quatre mauvaises adresses, cinq non.
  await past('app1', 'failed', 4, { error: 'SendGrid 400 : x' });
  await watch();
  assert.deepEqual(await problems(), []);
  await past('app1', 'failed', 1, { error: 'SendGrid 400 : x' });
  await past('app2', 'sent', 40, { channel: 'push' });
  await past('app2', 'failed', 6, { channel: 'push', minutes: 5, error: 'détail (messaging/invalid-argument)' });
  await watch();
  assert.deepEqual(await problems(), [
    ['app1', 'failures:email', 'critical'],
    ['app2', 'failures:push', 'error'],
  ]);
  const [dead, rate] = await openAlerts();
  assert.equal(dead.title, 'Plus aucun email ne part');
  assert.equal(dead.detail, 'Les 5 derniers ont échoué. Cause : SendGrid 400 : x');
  assert.match(rate.detail, /^6 échecs sur 46 envois en 15 minutes\. Cause la plus fréquente : détail/);
  await watch();
  assert.equal((await openAlerts())[0].count, 1, 'revoir le même problème ne le compte pas deux fois');

  // Dix minutes sans le revoir, et l'alerte se ferme. Pas avant, pour ne pas clignoter.
  await db.query("UPDATE notifications SET created_at = created_at - interval '20 minutes' WHERE app_id = 'app1'");
  await past('app1', 'sent', 1, { minutes: 0 });
  await db.query("UPDATE alerts SET last_at = now() - interval '9 minutes' WHERE app_id = 'app1'");
  await watch();
  assert.equal((await problems()).length, 2);
  await db.query("UPDATE alerts SET last_at = now() - interval '11 minutes' WHERE app_id = 'app1'");
  await watch();
  assert.deepEqual(await problems(), [['app2', 'failures:push', 'error']]);
  const [closed] = (await admin('GET', '/alerts?state=resolved')).body.rows;
  assert.deepEqual([closed.key, closed.resolvedBy], ['failures:email', null]);
});

test('un réglage refusé alerte dès le premier message, et se ferme quand un autre part', async () => {
  await clearAlerts();
  await db.query("DELETE FROM notifications WHERE created_at > now() - interval '1 day'");
  await send('app1', { userId: 'refus1', email: 'refuse-alerte@exemple.fr' });
  await settled('refus1');
  await eventually(async () => (await problems()).length, "l'alerte");
  assert.deepEqual(await problems(), [['app1', 'refused:email', 'error']]);
  const [alert] = await openAlerts();
  assert.match(alert.detail, /Unverified sender \(from\)\. Vérifiez l'adresse de l'expéditeur/);

  await services.watcher.check();
  assert.equal((await problems()).length, 1, 'rien ne prouve encore que ce soit réglé');
  // L'échec en série a la même cause : une seule alerte suffit.
  await past('app1', 'failed', 5, { error: 'SendGrid 403 : Unverified sender (from)' });
  await services.watcher.check();
  assert.deepEqual(await problems(), [['app1', 'refused:email', 'error']]);

  await send('app1', { userId: 'repart1', email: 'repart@exemple.fr' });
  await settled('repart1');
  await services.watcher.check();
  assert.ok(!(await problems()).some(([, key]) => key === 'refused:email'));
});

test('la file arrêtée, les rejets et les plaintes se voient aussi', async () => {
  await clearAlerts();
  await db.query("DELETE FROM notifications WHERE created_at > now() - interval '1 day'");
  await past('app1', 'queued', 3, { minutes: 6 });
  await services.watcher.check();
  assert.deepEqual(await problems(), [[null, 'waiting', 'critical']]);
  assert.match((await openAlerts())[0].detail, /^3 messages attendent, le plus ancien depuis 6 minutes\. Rien n'est parti/);

  // Des messages partent encore : c'est un retard, pas un arrêt.
  await clearAlerts();
  await past('app2', 'sent', 1);
  await services.watcher.check();
  assert.deepEqual(await problems(), []);
  await past('app1', 'queued', 1, { minutes: 20 });
  await services.watcher.check();
  assert.deepEqual(await problems(), [[null, 'waiting', 'warn']]);

  await db.query("DELETE FROM notifications WHERE created_at > now() - interval '1 day'");
  await clearAlerts();
  await past('app1', 'sent', 180, { fate: 'delivered', minutes: 60 });
  await past('app1', 'sent', 12, { fate: 'rejected', minutes: 60 });
  await past('app2', 'sent', 50, { fate: 'delivered', minutes: 60 });
  await past('app2', 'sent', 3, { fate: 'delivered', complained: true, minutes: 60 });
  await services.watcher.check();
  assert.deepEqual((await problems()).sort(), [['app1', 'bounces', 'warn'], ['app2', 'complaints', 'warn']]);
  const bounces = (await openAlerts()).find((a) => a.key === 'bounces');
  assert.match(bounces.detail, /^12 sur 192 en 24 heures \(6,3 %\)/);
  await db.query("DELETE FROM notifications WHERE created_at > now() - interval '1 day'");
});

test("une demande d'envoi refusée se voit, puisque l'app ne regarde pas toujours la réponse", async () => {
  await clearAlerts();
  await send('app1', { userId: 'x', event: 'order.refunded' });
  await send('app1', { userId: 'x', event: 'order.refunded' });
  await send('app2', { userId: 'x', email: 'pas une adresse' });
  await eventually(async () => (await openAlerts()).length === 2, 'les deux alertes');
  const [unknown, refused] = await openAlerts();
  assert.deepEqual(
    [unknown.app, unknown.key, unknown.level, unknown.title],
    ['app1', 'unknown-event', 'error', "Aucun message n'est écrit pour l'événement « order.refunded »"],
  );
  assert.deepEqual([refused.app, refused.key, refused.level], ['app2', 'refused:call', 'warn']);
  assert.match(refused.detail, /Réponse donnée à l'app : email must be an email\.$/);
  // Une clé inconnue ne désigne aucune app.
  await request('POST', '/notify', { key: 'faux', body: {} });
  assert.equal((await openAlerts()).length, 2);

  // Écrire le message règle le problème.
  const message = (title) => ({ email: { title, body: '<p>x</p>' } });
  await admin('PUT', '/apps/app1/messages/order.refunded', message('Remboursement {{num}}'));
  assert.deepEqual((await openAlerts()).map((a) => a.app), ['app2']);

  // Accepté cette fois, mais avec un blanc à la place du numéro.
  const refund = (data) => send('app1', { userId: 'x', email: 'x@exemple.fr', event: 'order.refunded', data });
  await refund({ num: 42 });
  assert.equal((await openAlerts()).length, 1);
  await refund({ numero: 42 });
  const blanks = (await openAlerts()).find((a) => a.key === 'blanks');
  assert.match(blanks.detail, /^Pour « order\.refunded », il manque dans data : « num »\./);
  await admin('PUT', '/apps/app1/messages/order.refunded', message('Remboursement'));
  assert.deepEqual((await openAlerts()).map((a) => a.app), ['app2']);
  await admin('DELETE', '/apps/app1/messages/order.refunded');

  // L'autre se ferme faute de nouvelles, sans qu'on sache si l'app est corrigée.
  await db.query("UPDATE alerts SET last_at = now() - interval '25 hours'");
  await services.watcher.check();
  assert.deepEqual(await openAlerts(), []);
  const { rows } = (await admin('GET', '/alerts?state=resolved')).body;
  assert.deepEqual(
    rows.map((a) => [a.key, a.forgotten]).sort(),
    [['blanks', false], ['refused:call', true], ['unknown-event', false]],
  );
});

test('une app qui se tait à une heure où elle parle toujours se remarque', async () => {
  await clearAlerts();
  const weeks = (n) => ({ minutes: n * 7 * 24 * 60 + 60 });
  await db.query("DELETE FROM notifications WHERE app_id = 'app2'");
  await past('app2', 'sent', 30, weeks(1));
  await past('app2', 'sent', 30, weeks(2));
  await past('app2', 'sent', 19, weeks(3));
  await services.watcher.check();
  assert.deepEqual(await problems(), [], 'trop peu la troisième semaine pour en faire une habitude');
  await past('app2', 'sent', 1, weeks(3));
  await services.watcher.check();
  assert.deepEqual(await problems(), [['app2', 'silence', 'warn']]);
  assert.match((await openAlerts())[0].detail, /^Rien depuis 7 jours, alors qu'elle en demande chaque semaine/);

  // La nuit, elle se tait toujours : ce n'est pas pour autant réglé.
  await db.query("DELETE FROM notifications WHERE app_id = 'app2' AND created_at < now() - interval '20 days'");
  await db.query("UPDATE alerts SET last_at = now() - interval '10 hours'");
  await services.watcher.check();
  assert.equal((await problems()).length, 1);
  await send('app2', { userId: 'reveil', email: 'reveil@exemple.fr' });
  await services.watcher.check();
  assert.deepEqual(await problems(), []);
  await settled('reveil');
  await db.query("DELETE FROM notifications WHERE app_id = 'app2'");
});

test("une alerte sans nouvelles se ferme sans déranger, les plus graves attendent une semaine", async () => {
  await clearAlerts();
  await removeRules();
  await addRule({ name: 'Tout', users: ['moi@exemple.fr'], byEmail: true });
  await report('app1', { level: 'warn', title: 'Petit souci' });
  await report('app1', { level: 'error', title: 'Gros souci' });
  const count = () => alertMails('moi@exemple.fr').length;
  const start = count();
  await eventually(() => count() > start, 'les emails');
  await settle();
  const sent = count();
  const age = (days) => db.query('UPDATE alerts SET last_at = now() - make_interval(days => $1)', [days]);
  await age(2);
  await services.watcher.check();
  assert.deepEqual((await openAlerts()).map((a) => a.title), ['Gros souci']);
  await age(8);
  await services.watcher.check();
  assert.deepEqual(await openAlerts(), []);
  await settle();
  assert.equal(count(), sent);
});

test("un signe de vie part chaque minute, sauf quand le service est en panne", async () => {
  process.env.HEARTBEAT_URL = worldUrl('/battement');
  await clearAlerts();
  await services.watcher.check();
  assert.equal(callsTo('/battement').length, 1);
  await db.query("UPDATE notifications SET sent_at = sent_at - interval '1 hour'");
  await past('app1', 'queued', 1, { minutes: 6 });
  await services.watcher.check();
  assert.equal(callsTo('/battement').length, 1);
  await db.query("DELETE FROM notifications WHERE status = 'queued'");
  await clearAlerts();

  // Une recherche en erreur n'arrête pas les autres, mais ne passe pas pour une bonne santé.
  const { rejections } = services.trackingChecks;
  services.trackingChecks.rejections = async () => {
    throw new Error('trop long');
  };
  await db.query("DELETE FROM notifications WHERE created_at > now() - interval '1 day'");
  await past('app1', 'failed', 5, { error: 'x' });
  await services.watcher.check();
  services.trackingChecks.rejections = rejections;
  assert.deepEqual(await problems(), [['app1', 'failures:email', 'critical']]);
  assert.equal(callsTo('/battement').length, 1);
  delete process.env.HEARTBEAT_URL;
  await db.query("DELETE FROM notifications WHERE created_at > now() - interval '1 day'");
  await clearAlerts();
});
