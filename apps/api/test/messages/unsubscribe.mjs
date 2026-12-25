import assert from 'node:assert/strict';
import { test } from 'node:test';
import { eventually, mailsTo, request, settled, statuses } from '../service.mjs';
import { app1, mail } from './setup.mjs';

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
