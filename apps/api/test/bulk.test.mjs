// Pièces jointes, envoi à plusieurs personnes, regroupement et mesures.
import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fakeMicrosoft, CLIENT_ID, SECRET, TENANT } from './microsoft.mjs';
import {
  addDevice, admin, db, emailOf, eventually, keys, mails, mailsTo, pushes, request, send, services, settled, start,
} from './service.mjs';

const microsoft = await fakeMicrosoft();
Object.assign(process.env, { MICROSOFT_LOGIN_URL: microsoft.url, MICROSOFT_GRAPH_URL: microsoft.url });
start(6);
after(() => microsoft.close());

const b64 = (text) => Buffer.from(text).toString('base64');
const pdf = (size = 9) => ({ filename: 'devis-é 12.pdf', content: b64('%PDF-1.7 '.padEnd(size, 'x')) });
const batch = (body, key = keys.app1) => request('POST', '/notify/batch', { key, body: { event: 'order.shipped', ...body } });

test('un email part avec ses pièces jointes, gardées une fois et effacées ensuite', async () => {
  const files = [pdf(), { filename: 'note.bin', content: b64('abc'), contentType: 'application/x-note' }];
  assert.equal((await send('app1', { userId: 'pj', email: 'pj@exemple.fr', attachments: files })).status, 202);
  assert.equal((await settled('pj')).email.status, 'sent');
  assert.deepEqual(mailsTo('pj@exemple.fr')[0].attachments, [
    { content: files[0].content, type: 'application/pdf', filename: 'devis-é 12.pdf', disposition: 'attachment' },
    { content: files[1].content, type: 'application/x-note', filename: 'note.bin', disposition: 'attachment' },
  ]);
  await send('app1', { userId: 'pj2', email: 'pj2@exemple.fr', attachments: files });
  assert.equal((await db.query('SELECT FROM files')).rowCount, 2);
  await settled('pj2');
  const { rows } = (await admin('GET', '/notifications?app=app1&search=pj&channel=email')).body;
  assert.deepEqual(rows[0].files, ['devis-é 12.pdf', 'note.bin']);

  // En échec, il garde ses fichiers pour un renvoi. Parti, non.
  await send('app1', { userId: 'refuse', email: 'refuse@exemple.fr', attachments: [pdf(20)] });
  await settled('refuse');
  await db.query("UPDATE files SET created_at = now() - interval '2 hours'");
  await services.maintenance.purge();
  const { rows: left } = await db.query('SELECT length(data) AS size FROM files');
  assert.deepEqual(left, [{ size: 20 }]);
  assert.deepEqual((await admin('GET', '/notifications?app=app1&search=pj&channel=email')).body.rows[0].files.length, 2);
});

test('un fichier faux, trop gros ou mal nommé est refusé avant tout envoi', async () => {
  const attempt = (attachments, more) =>
    send('app1', { userId: 'faux', email: 'faux@exemple.fr', attachments, ...more });
  for (const [attachments, expected] of [
    [[{ filename: 'x.pdf', content: 'pas du base64 !' }], /n'est pas en base64/],
    [[{ filename: '../x.pdf', content: 'YQ==' }], /ni \/ ni caractère spécial/],
    [[{ filename: 'x\r\n.pdf', content: 'YQ==' }], /ni \/ ni caractère spécial/],
    [[pdf(5 * 1024 * 1024 + 1)], /dépassent 5 Mo/],
    [Array(11).fill(pdf()), /10 pièces jointes au plus/],
  ]) {
    const { status, body } = await attempt(attachments);
    assert.equal(status, 400);
    assert.match(String(body.message), expected);
  }
  assert.equal((await attempt([pdf(5 * 1024 * 1024)])).status, 202);
  const stranger = await request('POST', '/notify', { key: 'ntf_x', body: { x: 'y'.repeat(3e6) } });
  assert.equal(stranger.status, 401, 'refusé avant de lire son contenu');
});

test('par Microsoft 365, la pièce jointe voyage aussi', async () => {
  const expiresOn = new Date(Date.now() + 1e10).toISOString().slice(0, 10);
  assert.equal((await admin('PUT', '/microsoft', { tenant: TENANT, clientId: CLIENT_ID, secret: SECRET, expiresOn })).status, 204);
  await admin('PUT', '/apps/app1/senders', { senders: ['support@dvgroup.fr'] });
  const from = 'support@dvgroup.fr';
  await send('app1', { userId: 'ms', email: 'ms@exemple.fr', from, attachments: [pdf()] });
  assert.equal((await settled('ms')).email.status, 'sent');
  const mail = microsoft.mails.find((m) => m.to.includes('ms@exemple.fr'));
  assert.match(JSON.stringify(mail), new RegExp(pdf().content));
  const big = await send('app1', { userId: 'ms2', email: 'ms2@exemple.fr', from, attachments: [pdf(3e6)] });
  assert.match(String(big.body.message), /2 Mo, la limite par Microsoft 365/);
});

test('un seul appel sert plusieurs personnes, et ne double rien s’il est rejoué', async () => {
  await addDevice('app1', 'b0', 'ok-b0');
  const recipients = Array.from({ length: 250 }, (_, i) => ({
    userId: `b${i}`,
    email: i === 1 ? undefined : `b${i}@exemple.fr`,
    data: { num: i },
  }));
  const call = { idempotencyKey: 'lot', data: { prénom: '<Léa>', num: 'x' }, recipients, attachments: [pdf(30)] };
  const { status, body } = await batch(call);
  assert.equal(status, 202);
  assert.equal(body.results.length, 250);
  assert.deepEqual(body.results.map((r) => r.userId), recipients.map((r) => r.userId));
  assert.equal(body.results[1].channels.find((c) => c.channel === 'email').status, 'skipped');
  await settled('b249');
  const [mail] = mailsTo('b249@exemple.fr');
  assert.equal(mail.subject, 'Colis 249');
  assert.match(mail.content[1].value, /&lt;Léa&gt;/);
  assert.equal(mail.attachments[0].content, pdf(30).content);

  const again = await batch(call);
  assert.deepEqual(again.body.results[5].channels.map((c) => c.id), body.results[5].channels.map((c) => c.id));
  assert.equal((await db.query("SELECT FROM notifications WHERE user_id ~ '^b\\d' ")).rowCount, 499);
  assert.equal(mailsTo('b249@exemple.fr').length, 1);

  for (const [wrong, expected] of [
    [{ recipients: [recipients[0], recipients[0]] }, /deux fois/],
    [{ recipients: [{ userId: 'c1', email: 'x' }] }, /adresse de recipients/],
    [{ recipients: [] }, /recipients/],
    [{ recipients: Array(1001).fill({ userId: 'c' }) }, /1 000 personnes au plus/],
  ]) {
    const refused = await batch({ idempotencyKey: 'faux', ...wrong });
    assert.equal(refused.status, 400);
    assert.match(String(refused.body.message), expected);
  }
  assert.equal((await batch({ ...call, event: 'inconnu' })).status, 422);
  const canceled = await request('DELETE', '/notify', { key: keys.app1, body: { idempotencyKey: 'lot:b3' } });
  assert.equal(canceled.status, 200);
});

test('un refus ne vaut que pour la personne qui refuse', async () => {
  await admin('PUT', '/apps/app1/messages/promo', {
    label: 'Promotions',
    email: { title: 'Promo', body: '<p>x</p>' },
  });
  await request('PUT', '/preferences', { key: keys.app1, body: { userId: 'non', event: 'promo', channel: 'email', accepted: false } });
  const { body } = await batch({
    event: 'promo',
    idempotencyKey: 'promo',
    recipients: ['non', 'oui'].map((userId) => ({ userId, email: `${userId}@exemple.fr` })),
  });
  assert.deepEqual(body.results.map((r) => r.channels[0].status), ['refused', 'queued']);
});

const comment = (userId, texte, more = {}) =>
  send('app1', { userId, email: `${userId}@exemple.fr`, event: 'commentaire', data: { texte, projet: 'Site', num: texte }, ...more });
const sends = async (userId, channel) =>
  (await db.query('SELECT * FROM notifications WHERE user_id = $1 AND channel = $2 ORDER BY created_at, id', [userId, channel])).rows;
/** Le délai est passé : le groupe part. */
const release = async (userId) => {
  const { rows } = await db.query(
    "UPDATE notifications SET due_at = now() WHERE user_id = $1 AND status = 'queued' RETURNING id, channel, due_at AS \"dueAt\"",
    [userId],
  );
  await services.notify.relaunch(rows);
  await settled(userId);
};

test('ce qui arrive en peu de temps part en un seul message', async () => {
  const message = {
    link: '/projets/{{num}}',
    group: { minutes: 10, title: '{{nombre}} commentaires sur {{projet}}' },
    email: { title: 'Commentaire {{texte}}', body: 'x', format: 'text', button: null },
    push: { title: 'Commentaire', body: '{{texte}}' },
    inbox: { title: 'Commentaire', body: '{{texte}}' },
  };
  await admin('PUT', '/apps/app1/style', { color: '#17223e', footer: '', siteUrl: 'https://app1.fr', replyTo: null });
  assert.equal((await admin('PUT', '/apps/app1/messages/commentaire', message)).status, 204);
  assert.deepEqual((await admin('GET', '/apps/app1')).body.messages.find((m) => m.event === 'commentaire').group, message.group);
  const { events } = (await request('GET', '/events', { key: keys.app1 })).body;
  assert.deepEqual(events.find((e) => e.event === 'commentaire').variables.sort(), ['num', 'projet', 'texte']);

  await addDevice('app1', 'g', 'ok-g');
  const first = await comment('g', 'un');
  const due = new Date(first.body.find((c) => c.channel === 'email').dueAt) - Date.now();
  assert.ok(due > 9 * 60_000 && due <= 10 * 60_000);
  assert.equal(first.body.find((c) => c.channel === 'inbox').status, 'sent', 'la cloche ne dérange pas');
  await comment('g', '**deux**](x) <b>');
  await comment('g', 'trois');
  await comment('g', 'urgent', { ttl: 60 }); // périssable : il part seul
  await comment('g', 'avec un fichier', { attachments: [pdf()] });
  await comment('g', 'pour un autre', { email: 'autre-g@exemple.fr' });
  await eventually(() => mailsTo('g@exemple.fr').length === 2);
  const waiting = (await sends('g', 'email')).filter((n) => n.status === 'queued' && n.recipient === 'g@exemple.fr');
  assert.equal(new Set(waiting.map((n) => n.due_at.getTime())).size, 1, 'tous à la même heure');

  await release('g');
  const all = mailsTo('g@exemple.fr');
  assert.equal(all.length, 3);
  const grouped = all.find((m) => m.subject === '3 commentaires sur Site');
  const [text, html] = grouped.content.map((c) => c.value);
  assert.match(text, /- Commentaire un \(https:\/\/app1\.fr\/projets\/un\)/);
  assert.match(html, /<li[^>]*><a href="https:\/\/app1\.fr\/projets\/trois"[^>]*>Commentaire trois<\/a><\/li>/);
  assert.match(html, /Commentaire \*\*deux\*\*\]\(x\) &lt;b&gt;/, 'une valeur reste du texte');
  assert.equal(mailsTo('autre-g@exemple.fr')[0].subject, 'Commentaire pour un autre', 'seul, il garde son texte');
  const push = pushes.filter((p) => p.ids[0] === 'ok-g').map((p) => p.messages[0].notification);
  assert.ok(push.some((n) => n.title === '5 commentaires sur Site' && n.body.startsWith('un\n')), JSON.stringify(push));

  const rows = (await sends('g', 'email')).filter((n) => n.group_count === 3 || n.status === 'grouped');
  assert.deepEqual(rows.map((n) => n.status).sort(), ['grouped', 'grouped', 'sent']);
  const { totals } = (await admin('GET', '/stats?period=today&app=app1')).body;
  assert.equal(totals.email, (await db.query("SELECT FROM notifications WHERE app_id = 'app1' AND channel = 'email' AND status = 'sent'")).rowCount);
  const log = (await admin('GET', '/notifications?app=app1&state=grouped&channel=email')).body.rows;
  assert.equal(log.length, 2);
});

test('un groupe qui échoue repart entier, sans avaler les suivants', async () => {
  await comment('panne-g', 'un');
  await comment('panne-g', 'deux');
  await release('panne-g');
  const mail = mailsTo('panne-g@exemple.fr');
  assert.equal(mail.length, 2, 'un échec, puis un nouvel essai');
  assert.deepEqual(mail.map((m) => m.subject), Array(2).fill('2 commentaires sur Site'));
  await comment('panne-g', 'trois');
  const last = (await sends('panne-g', 'email')).at(-1);
  assert.ok(last.status === 'queued' && last.due_at > new Date(Date.now() + 9 * 60_000), 'un nouveau groupe');
});

test('le regroupement se règle par message, et ses versions le savent', async () => {
  const wrong = await admin('PUT', '/apps/app1/messages/cloche', {
    group: { minutes: 5, title: 'x' },
    inbox: { title: 'a', body: 'b' },
  });
  assert.match(String(wrong.body.message), /Seuls un email ou un push/);
  await admin('PUT', '/apps/app1/messages/commentaire', { push: { title: 'Commentaire', body: '{{texte}}' }, link: null });
  const versions = (await admin('GET', '/apps/app1/messages/commentaire/versions')).body;
  assert.ok(versions[0].changes.includes('regroupement'));
  // Ceux qui attendaient encore partent chacun de leur côté.
  await db.query('DELETE FROM notifications WHERE user_id = $1', ['panne-g']);
});

test('les mesures suivent les envois', async () => {
  const text = await services.metrics.read();
  assert.match(text, /notify_settled_total\{app="app1",channel="email",status="sent"\} \d+/);
  assert.match(text, /notify_delay_seconds_count\{channel="email"\} \d+/);
  assert.match(text, /notify_retries_total\{channel="email"\} [1-9]/);
  assert.match(text, /notify_waiting\{channel="push"\} \d/);
  assert.match(text, /notify_open_alerts\{level="critical"\} 0/);
  assert.doesNotMatch(text, /@exemple/);
});
