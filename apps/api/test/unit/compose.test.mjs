import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toSlack, toTeams, toWebhook } from '../../dist/alerts/compose-chat.js';
import { toEmail, toPush } from '../../dist/alerts/compose.js';

const now = new Date('2026-12-24T12:00:00Z');
const notice = (more = {}) => ({
  id: 'a1',
  kind: 'opened',
  app: 'boutique',
  level: 'critical',
  title: 'Plus aucun email ne part',
  detail: 'Les 5 derniers ont échoué.',
  count: 1,
  openedAt: new Date('2026-12-24T11:15:00Z'),
  resolvedAt: null,
  resolvedBy: null,
  ...more,
});
const url = 'https://notifications.exemple.fr';

test("l'objet dit le niveau, l'app et le problème", () => {
  const subject = (...notices) => toEmail(notices, url, now).subject;
  assert.equal(subject(notice()), '[Critique] boutique : Plus aucun email ne part');
  assert.equal(
    subject(notice({ app: null, title: 'Redis ne répond pas' })),
    '[Critique] Service de notifications : Redis ne répond pas',
  );
  assert.equal(
    subject(notice({ kind: 'reminder' })),
    '[Toujours en cours, critique] boutique : Plus aucun email ne part',
  );
  assert.equal(subject(notice({ kind: 'resolved' })), '[Résolue] boutique : Plus aucun email ne part');
});

test('plusieurs alertes tiennent dans un message, les plus graves en premier', () => {
  const notices = [
    notice({ id: 'a1', level: 'warn', app: 'agenda' }),
    notice({ id: 'a2', level: 'critical' }),
    notice({ id: 'a3', kind: 'resolved', level: 'critical', app: 'colocation' }),
  ];
  const { subject, text } = toEmail(notices, url, now);
  assert.equal(subject, '[Critique] 3 alertes : boutique, agenda, colocation');
  const order = ['Critique, boutique', 'Avertissement, agenda', 'Résolue, colocation'];
  const at = order.map((label) => text.indexOf(label));
  assert.deepEqual(at.toSorted((a, b) => a - b), at);
  assert.ok(at[0] >= 0);
});

test("une alerte ouverte puis réglée ne s'annonce qu'une fois, par sa fin", () => {
  const end = { kind: 'resolved', resolvedAt: now, resolvedBy: 'lea@exemple.fr' };
  const { text } = toEmail([notice(), notice(end)], url, now);
  assert.ok(!text.includes('Critique, boutique'));
  assert.match(text, /Terminée au bout de 45 min, par lea@exemple\.fr\./);
});

test("une panne générale ne fait pas un message interminable", () => {
  const notices = Array.from({ length: 40 }, (_, i) => notice({ id: `a${i}`, app: `app${i}` }));
  const { subject, text } = toEmail(notices, url, now);
  assert.equal(subject, '[Critique] 40 alertes : app0, app1, app2…');
  assert.equal(text.match(/Critique, app/g).length, 10);
  assert.match(text, /Et 30 de plus/);
});

test("le texte d'une app ne peut rien ajouter à la page ni au salon", () => {
  const evil = notice({ title: '<img src=x onerror=alert(1)>', detail: '<!channel> <http://x|ici> & fin' });
  const { html } = toEmail([evil], url, now);
  assert.ok(!html.includes('<img'));
  const { text } = toSlack([evil], url, now);
  assert.ok(!text.includes('<!channel>'));
  assert.match(text, /&lt;!channel&gt; &lt;http:\/\/x\|ici&gt; &amp; fin/);
  assert.match(text, /<https:\/\/notifications\.exemple\.fr\/alerts\/a1\|&lt;img/);
});

test('chaque format mène à la bonne page', () => {
  const push = toPush([notice()], url, now);
  assert.deepEqual(
    { ...push, body: push.body.split('\n')[0] },
    { title: 'Critique, boutique', body: 'Plus aucun email ne part', tag: 'a1', path: '/alerts/a1' },
  );
  assert.equal(toPush([notice(), notice({ id: 'a2' })], url, now).path, '/alerts');

  const card = toTeams([notice()], url, now);
  assert.equal(card.type, 'message');
  assert.equal(card.attachments[0].contentType, 'application/vnd.microsoft.card.adaptive');
  assert.equal(card.attachments[0].content.actions[0].url, `${url}/alerts/a1`);
  // Sans adresse du dashboard, un message sans lien vaut mieux qu'un lien cassé.
  assert.deepEqual(toTeams([notice()], null, now).attachments[0].content.actions, []);
  assert.ok(!toEmail([notice()], null, now).html.includes('href'));

  assert.deepEqual(toWebhook([notice()], url).alerts[0], {
    id: 'a1',
    app: 'boutique',
    level: 'critical',
    title: 'Plus aucun email ne part',
    detail: 'Les 5 derniers ont échoué.',
    count: 1,
    openedAt: new Date('2026-12-24T11:15:00Z'),
    resolvedAt: null,
    resolvedBy: null,
    event: 'opened',
    url: `${url}/alerts/a1`,
  });
});

test('les répétitions et la durée sont dites en clair', () => {
  const text = (more) => toEmail([notice(more)], url, now).text;
  assert.match(text({ count: 14 }), /Signalée 14 fois\./);
  assert.match(text({ kind: 'reminder' }), /En cours depuis 45 min\./);
  const days = { kind: 'reminder', openedAt: new Date('2026-12-20T12:00:00Z') };
  assert.match(text(days), /En cours depuis 4 jours\./);
});
