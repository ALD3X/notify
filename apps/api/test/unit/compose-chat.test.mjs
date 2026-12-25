import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toSlack, toTeams, toWebhook } from '../../dist/alerts/compose-chat.js';
import { toEmail, toPush } from '../../dist/alerts/compose.js';
import { notice, now, url } from './notice.mjs';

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
