import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admin, joinAs, on, role, send, statuses } from '../service.mjs';
import { dress, png, write } from './setup.mjs';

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
