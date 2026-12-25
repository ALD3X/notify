import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';
import { promisify } from 'node:util';
import { admin, base, eventually, keys, secrets, settled } from '../service.mjs';
import { app1, BELL, choose, inbox, mail, ring, write } from './setup.mjs';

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
