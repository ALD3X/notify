import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  addDevice,
  admin,
  db,
  eventually,
  keys,
  mailsTo,
  pushes,
  request,
  services,
} from '../service.mjs';
import { comment, pdf, release, sends } from './setup.mjs';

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
