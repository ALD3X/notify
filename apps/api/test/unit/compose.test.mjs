import assert from 'node:assert/strict';
import { test } from 'node:test';
import { toEmail } from '../../dist/alerts/compose.js';
import { notice, now, url } from './notice.mjs';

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
