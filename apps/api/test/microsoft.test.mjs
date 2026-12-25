// Les emails qui partent d'une boîte Microsoft 365 : celle d'une personne, ou une adresse partagée.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { CLIENT_ID, fakeMicrosoft, OBJECT_ID, SECRET, TENANT } from './microsoft.mjs';
import {
  addDevice,
  admin,
  clearAlerts,
  db,
  emailOf,
  eventually,
  joinAs,
  keys,
  mailsTo,
  on,
  openAlerts,
  problems,
  removeRules,
  request,
  role,
  send,
  services,
  settled,
  start,
} from './service.mjs';

const microsoft = await fakeMicrosoft();
process.env.MICROSOFT_LOGIN_URL = microsoft.url;
process.env.MICROSOFT_GRAPH_URL = microsoft.url;
start(8);
after(() => microsoft.close());

const day = (days) => new Date(Date.now() + days * 86_400_000).toISOString().slice(0, 10);
const registration = { tenant: TENANT, clientId: CLIENT_ID, secret: SECRET, expiresOn: day(180) };
const link = async () => (await admin('GET', '/microsoft')).body.link;
const open = (appId, ...senders) => admin('PUT', `/apps/${appId}/senders`, { senders });
/** Demande un email depuis cette boîte. */
const write = (from, userId, more = {}) =>
  send('app1', { userId, email: `${userId}@exemple.fr`, from, ...more });
const from = (mailbox) => microsoft.mails.filter((mail) => mail.mailbox === mailbox);

test("sans Microsoft 365, une app ne peut pas choisir son expéditeur", async () => {
  await removeRules();
  await clearAlerts();
  assert.deepEqual((await admin('GET', '/microsoft')).body, {
    link: null,
    canSave: true,
    dryRun: false,
    apps: [
      { id: 'app1', senders: [], sender: null },
      { id: 'app2', senders: [], sender: null },
    ],
  });
  const { status, body } = await write('lea@dvgroup.fr', 'trop-tot');
  assert.equal(status, 409);
  assert.match(body.message, /auquel le service de notifications n'est pas relié/);
  assert.deepEqual(await problems(), [['app1', 'refused:call', 'warn']]);
  assert.equal(await emailOf('trop-tot'), undefined, 'rien n’est enregistré');
});

test("l'inscription est vérifiée chez Microsoft, puis gardée chiffrée", async () => {
  const refused = async (change) => {
    const { status, body } = await admin('PUT', '/microsoft', { ...registration, ...change });
    assert.equal(status, 400);
    return [body.message].flat().join(' ');
  };
  assert.match(await refused({ secret: 'faux' }), /le secret est faux/);
  assert.match(await refused({ tenant: 'autre.fr' }), /cet annuaire n'existe pas/);
  assert.match(await refused({ clientId: 'pas-un-id' }), /L'ID d'application est une suite de 36/);
  assert.match(await refused({ expiresOn: '2027-02-31' }), /Indiquez la date d'expiration/);
  assert.match(await refused({ expiresOn: day(-1) }), /déjà passée/);
  assert.match(await refused({ secret: undefined }), /Collez la valeur du secret/);
  assert.equal(await link(), null);

  assert.equal((await admin('PUT', '/microsoft', registration)).status, 204);
  const saved = await link();
  assert.partialDeepStrictEqual(saved, {
    tenant: TENANT,
    clientId: CLIENT_ID,
    objectId: OBJECT_ID,
    everywhere: false,
    testedAt: null,
    expiresOn: day(180),
    savedBy: 'moi@exemple.fr',
  });
  assert.doesNotMatch(JSON.stringify(saved), new RegExp(SECRET));
  const { rows } = await db.query('SELECT secret FROM microsoft');
  assert.equal(rows[0].secret.includes(SECRET), false, 'illisible en base');

  // Corriger la date ne demande pas de retrouver le secret, que Microsoft ne montre qu'une fois.
  assert.equal(
    (await admin('PUT', '/microsoft', { ...registration, secret: '', expiresOn: day(90) })).status,
    204,
  );
  assert.equal((await link()).expiresOn, day(90));
  const { body: history } = await admin('GET', '/history');
  assert.deepEqual([history.rows[0].action, history.rows[0].target], ['microsoft.save', TENANT]);
});

test("seul un administrateur ouvre des adresses à une app", async () => {
  const writer = await joinAs('dev@exemple.fr', await role('Dev', [on('app1', 'read', 'write', 'delete')]));
  assert.equal((await writer('PUT', '/apps/app1/senders', { senders: ['@dvgroup.fr'] })).status, 403);
  assert.equal((await writer('GET', '/microsoft')).status, 403);

  for (const wrong of ['dvgroup.fr', 'lea@', 'lea@dvgroup', 'Léa <lea@dvgroup.fr>', 'a@b.fr,c@d.fr']) {
    assert.equal((await open('app1', wrong)).status, 400, wrong);
  }
  assert.equal((await open('app1', 'Support@DVGroup.fr', 'support@dvgroup.fr')).status, 204);
  const { body } = await writer('GET', '/apps/app1');
  assert.deepEqual([body.senders, body.provider, body.microsoft], [['support@dvgroup.fr'], 'sendgrid', true]);
});

test('une adresse qui n’est pas ouverte est refusée, sans la nommer dans l’alerte', async () => {
  await clearAlerts();
  const { status, body } = await write('lea@dvgroup.fr', 'refusee');
  assert.equal(status, 403);
  assert.match(body.message, /n'a pas le droit d'écrire depuis lea@dvgroup\.fr/);
  assert.equal(await emailOf('refusee'), undefined);
  const [alert] = await openAlerts();
  assert.deepEqual([alert.app, alert.key, alert.level], ['app1', 'refused:sender', 'error']);
  assert.doesNotMatch(alert.title + alert.detail, /lea@/);
  assert.equal((await write('pas une adresse', 'refusee')).status, 400);

  assert.equal((await open('app1', 'support@dvgroup.fr', '@dvgroup.fr')).status, 204);
  assert.deepEqual(await problems(), [['app1', 'refused:call', 'warn']], "l'autre est réglée");
});

test("l'email part de la boîte de la personne, et le push reste celui de l'app", async () => {
  await admin('PUT', '/apps/app1/style', { color: '#17223e', footer: '', replyTo: 'aide@app1.fr' });
  await addDevice('app1', 'client', 'ok-client');
  const { status } = await write('Lea@DVGroup.fr', 'client');
  assert.equal(status, 202);
  const { email, push } = await settled('client');
  assert.deepEqual([email.status, push.status], ['sent', 'sent']);
  const [mail] = from('lea@dvgroup.fr');
  assert.partialDeepStrictEqual(mail, {
    from: 'lea@dvgroup.fr',
    to: 'client@exemple.fr',
    subject: 'Colis 42',
    replyTo: undefined, // la réponse revient à Léa
  });
  assert.match(mail.html, /<p>Léa<\/p>/);
  assert.equal(mailsTo('client@exemple.fr').length, 0, 'rien par SendGrid');

  const { rows } = (await admin('GET', '/notifications?app=app1&search=client')).body;
  const byChannel = Object.fromEntries(rows.map((row) => [row.channel, [row.via, row.sender]]));
  assert.deepEqual(byChannel, { email: ['microsoft', 'lea@dvgroup.fr'], push: [null, null] });

  // On retrouve aussi ce qu'une personne a envoyé.
  const { body: byLea } = await admin('GET', '/notifications?app=app1&search=LEA@dvgroup.fr');
  assert.deepEqual(byLea.rows.map((row) => [row.userId, row.channel]), [['client', 'email']]);

  // Sans from, rien ne change.
  await send('app1', { userId: 'habituel', email: 'habituel@exemple.fr' });
  await settled('habituel');
  assert.equal(mailsTo('habituel@exemple.fr').length, 1);
});

test('un même jeton sert à tous les emails', async () => {
  const before = microsoft.tokens.length;
  await Promise.all(['j1', 'j2', 'j3'].map((user) => write(`${user}@dvgroup.fr`, user)));
  await Promise.all(['j1', 'j2', 'j3'].map(settled));
  assert.equal(microsoft.tokens.length, before);

  // Révoqué avant l'heure, il est remplacé sans perdre l'email.
  microsoft.revoked.add(microsoft.tokens.at(-1).token);
  await write('j4@dvgroup.fr', 'j4');
  assert.equal((await settled('j4')).email.status, 'sent');
  assert.equal((await emailOf('j4')).attempts, 1);
  assert.equal(microsoft.tokens.length, before + 1);
});

test("l'expéditeur d'une app peut être une adresse partagée", async () => {
  const sender = (senderEmail, provider) =>
    admin('PATCH', '/apps/app2', { senderName: 'Support', senderEmail, provider });
  const refused = await sender('support@dvgroup.fr', 'microsoft');
  assert.equal(refused.status, 400);
  assert.match(refused.body.message, /un administrateur doit d'abord lui ouvrir cette adresse/);

  await open('app2', 'support@dvgroup.fr');
  assert.equal((await sender('Support@dvgroup.fr', 'microsoft')).status, 204);
  await send('app2', { userId: 'partage', email: 'partage@exemple.fr' });
  assert.equal((await settled('partage')).email.status, 'sent');
  assert.equal(from('support@dvgroup.fr').at(-1).from, 'Support <Support@dvgroup.fr>');
  assert.deepEqual((await admin('GET', '/microsoft')).body.apps[1], {
    id: 'app2',
    senders: ['support@dvgroup.fr'],
    sender: 'Support@dvgroup.fr',
  });

  const closing = await open('app2');
  assert.equal(closing.status, 409);
  assert.match(closing.body.message, /Changez d'abord son expéditeur/);
  // Un ancien dashboard ne connaît pas provider : il ne change que l'adresse.
  assert.equal((await sender('autre@dvgroup.fr')).status, 400);
  assert.equal((await sender('no-reply@app2.fr', 'sendgrid')).status, 204);
  assert.equal((await open('app2')).status, 204);
});

test('une boîte envoie à son rythme, sans retarder les autres', async () => {
  const usual = services.microsoft.step;
  services.microsoft.step = 0.6;
  const start = Date.now();
  for (let i = 0; i < 7; i++) await write('masse@dvgroup.fr', `masse${i}`);
  await write('calme@dvgroup.fr', 'calme');
  await send('app1', { userId: 'sendgrid', email: 'sendgrid@exemple.fr' });
  await Promise.all([settled('calme'), settled('sendgrid')]);
  assert.ok(from('masse@dvgroup.fr').length < 7, 'les autres sont déjà partis');
  await eventually(() => from('masse@dvgroup.fr').length === 7, 'tous les emails de cette boîte');
  const sent = from('masse@dvgroup.fr').map((mail) => mail.at - start);
  assert.ok(sent[3] < 600, `quatre à la suite : ${sent}`);
  assert.ok(sent[6] >= 1_700, `puis un toutes les 0,6 s : ${sent}`);
  const { rows } = await db.query("SELECT max(attempts) FROM notifications WHERE user_id LIKE 'masse_'");
  await settled('masse6');
  assert.equal(rows[0].max <= 1, true, "attendre son tour n'est pas un échec");
  services.microsoft.step = usual;
});

test('une saturation chez Microsoft fait attendre la boîte, puis tout repart', async () => {
  await write('saturee@dvgroup.fr', 'sature');
  assert.equal((await settled('sature')).email.status, 'sent');
  const [refused, sent] = microsoft.calls.filter((call) => call.mailbox === 'saturee@dvgroup.fr');
  assert.ok(sent.at - refused.at >= 900, `${sent.at - refused.at} ms d'attente`);
});

test('une boîte refusée échoue tout de suite, et alerte sans la nommer', async () => {
  await clearAlerts();
  await write('fermee@dvgroup.fr', 'ferme');
  const { email } = await settled('ferme');
  assert.equal(email.status, 'failed');
  assert.match(email.error, /ne laisse pas le service écrire depuis cette boîte/);
  const alerts = await openAlerts();
  assert.deepEqual(alerts.map(({ app, key, level }) => [app, key, level]), [['app1', 'refused:mailbox', 'error']]);
  assert.doesNotMatch(JSON.stringify(alerts), /fermee@/);
  const { rows } = (await admin('GET', '/notifications?app=app1&search=ferme')).body;
  assert.equal(rows.find((row) => row.channel === 'email').sender, 'fermee@dvgroup.fr', 'le journal le dit');

  // Un autre email peut partir : cela ne dit rien de cette boîte.
  await write('support@dvgroup.fr', 'apres');
  await settled('apres');
  await services.watcher.check();
  assert.deepEqual(await problems(), [['app1', 'refused:mailbox', 'error']]);
});

test('un secret expiré fait attendre les emails jusqu’au nouveau', async () => {
  await clearAlerts();
  microsoft.secret = 'nouveau~secret';
  microsoft.revoked.add(microsoft.tokens.at(-1).token);
  await write('lea@dvgroup.fr', 'patient');
  const [alert] = await eventually(async () => {
    const alerts = await openAlerts();
    return alerts.length && alerts;
  }, "l'alerte");
  assert.deepEqual([alert.app, alert.key, alert.level], [null, 'refused:microsoft', 'critical']);
  assert.match(alert.detail, /le secret est faux/);
  assert.equal((await emailOf('patient')).status, 'queued');

  const renewed = { ...registration, secret: 'nouveau~secret' };
  assert.equal((await admin('PUT', '/microsoft', renewed)).status, 204);
  assert.deepEqual(await problems(), [], 'réglée par le nouveau secret');
  assert.equal((await settled('patient')).email.status, 'sent');
});

test("l'essai part vraiment, vers la personne qui le demande", async () => {
  const run = (from) => admin('POST', '/microsoft/test', { from });
  assert.equal((await link()).testedAt, null);
  const refused = await run('fermee@dvgroup.fr');
  assert.equal(refused.status, 400);
  assert.match(refused.body.message, /ne laisse pas le service écrire depuis cette boîte/);
  assert.equal((await link()).testedAt, null);

  assert.equal((await run('Support@dvgroup.fr')).status, 204);
  assert.partialDeepStrictEqual(from('support@dvgroup.fr').at(-1), {
    to: 'moi@exemple.fr',
    subject: 'Essai de Microsoft 365',
  });
  const { testedAt } = await link();
  assert.ok(Date.now() - new Date(testedAt).getTime() < 5_000);
  await admin('PUT', '/microsoft', { ...registration, secret: 'nouveau~secret' });
  assert.equal((await link()).testedAt, testedAt, 'un nouveau secret garde les boîtes ouvertes');

  // Il relit aussi les droits : ils ont pu changer chez Microsoft.
  microsoft.roles = ['Mail.Send'];
  await run('support@dvgroup.fr');
  assert.equal((await link()).everywhere, true);
  microsoft.roles = undefined;
  await run('support@dvgroup.fr');
  assert.equal((await link()).everywhere, false);
});

test('les statistiques mettent à part les emails sans suivi', async () => {
  const { body } = await admin('GET', '/stats?app=app1');
  const { rows } = await db.query(
    `SELECT count(*) FILTER (WHERE via = 'microsoft')::int AS microsoft, count(*)::int AS email
     FROM notifications WHERE app_id = 'app1' AND channel = 'email' AND status = 'sent'`,
  );
  assert.partialDeepStrictEqual(body.totals, { ...rows[0], backup: 0 });
  assert.ok(rows[0].microsoft > 0 && rows[0].microsoft < rows[0].email);
  assert.equal(body.events.find((e) => e.channel === 'email').microsoft, rows[0].microsoft);
});

test('surveille la fin de la clé, et les boîtes qui ne suivent pas', async () => {
  await clearAlerts();
  const expires = async (days, expected) => {
    await db.query('UPDATE microsoft SET expires_on = $1', [day(days)]);
    await services.watcher.check();
    assert.deepEqual(await problems(), expected, `dans ${days} jours`);
  };
  await expires(60, []);
  await expires(29, [[null, 'microsoft-key', 'warn']]);
  await expires(5, [[null, 'microsoft-key', 'error']]);
  await expires(-1, [[null, 'microsoft-key', 'error']]);
  assert.equal((await openAlerts())[0].title, 'Le secret de Microsoft 365 a expiré');
  const renewed = { ...registration, secret: 'nouveau~secret' };
  await admin('PUT', '/microsoft', renewed);
  assert.deepEqual(await problems(), []);

  // Des emails attendent leur tour depuis vingt minutes, pendant que d'autres partent.
  const waiting = (sender, app) =>
    db.query(
      `INSERT INTO notifications (app_id, user_id, event, channel, idempotency_key, title, body, sender, created_at)
       SELECT $2, 'attente' || n, 'e', 'email', gen_random_uuid(), '', '', $1, now() - interval '20 minutes'
       FROM generate_series(1, 40) AS n`,
      [sender, app],
    );
  await waiting('support@dvgroup.fr', 'app1');
  await write('lea@dvgroup.fr', 'mouvement');
  await settled('mouvement');
  await services.watcher.check();
  assert.deepEqual(await problems(), [['app1', 'mailbox', 'warn']], 'pas « du retard » en plus');
  await waiting(null, 'app2');
  await services.watcher.check();
  assert.deepEqual((await problems()).map(([, key]) => key).sort(), ['mailbox', 'waiting']);
  await db.query("DELETE FROM notifications WHERE user_id LIKE 'attente%'");
});

test("l'adresse d'une personne s'efface avec le reste", async () => {
  await request('DELETE', '/users', { key: keys.app1, body: { userId: 'client' } });
  const { rows } = await db.query("SELECT sender FROM notifications WHERE user_id LIKE 'effacé-%'");
  assert.ok(rows.length > 0 && rows.every((row) => row.sender === null));

  await db.query("UPDATE notifications SET created_at = now() - interval '31 days' WHERE user_id = 'j1'");
  await db.query("UPDATE mailboxes SET next_at = now() - interval '1 minute' WHERE address = 'j1@dvgroup.fr'");
  await services.maintenance.purge();
  assert.equal((await emailOf('j1')).sender, null);
  const mailboxes = await db.query("SELECT FROM mailboxes WHERE address = 'j1@dvgroup.fr'");
  assert.equal(mailboxes.rowCount, 0);
});

test('en simulation, une app se développe sans Microsoft, mais avec les mêmes refus', async (t) => {
  t.after(() => (process.env.DRY_RUN = 'false'));
  assert.equal((await admin('DELETE', '/microsoft')).status, 204);
  assert.equal(await link(), null);
  assert.equal((await write('lea@dvgroup.fr', 'sans')).status, 409);
  process.env.DRY_RUN = 'true';
  const sent = microsoft.mails.length;
  assert.equal((await write('lea@dvgroup.fr', 'simule')).status, 202);
  assert.equal((await settled('simule')).email.status, 'sent');
  assert.equal((await emailOf('simule')).via, 'microsoft');
  assert.equal(microsoft.mails.length, sent);
  assert.equal((await write('lea@ailleurs.fr', 'simule2')).status, 403);
  // L'alerte s'enregistre après la réponse : sans l'attendre, elle arriverait dans le test suivant.
  await eventually(async () => (await openAlerts()).some((a) => a.key === 'refused:sender'), "l'alerte");
});

test("sans inscription, l'expéditeur Microsoft d'une app attend et alerte", async () => {
  await clearAlerts();
  await db.query(
    `UPDATE apps SET email_provider = 'microsoft', email_from = 'support@dvgroup.fr',
       senders = '{support@dvgroup.fr}' WHERE id = 'app2'`,
  );
  await send('app2', { userId: 'orphelin', email: 'orphelin@exemple.fr' });
  await eventually(async () => (await openAlerts()).length, "l'alerte");
  const [alert] = await openAlerts();
  assert.deepEqual([alert.key, alert.level], ['refused:microsoft', 'critical']);
  assert.match(alert.detail, /n'est pas relié au service/);
  assert.equal((await emailOf('orphelin')).status, 'queued');
  await admin('PUT', '/microsoft', { ...registration, secret: 'nouveau~secret' });
  assert.equal((await settled('orphelin')).email.status, 'sent');
  await sleep(50);
});
