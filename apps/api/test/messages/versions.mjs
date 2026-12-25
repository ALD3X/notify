import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admin, db, statuses } from '../service.mjs';
import { write } from './setup.mjs';

// --- Versions et copie ------------------------------------------------------------------

test("chaque état d'un message se retrouve, même après sa suppression", async () => {
  const path = '/apps/app1/messages/suivi';
  const versions = async () => (await admin('GET', `${path}/versions`)).body;
  await write('suivi', { email: { title: 'Un', body: 'a' } });
  await write('suivi', { email: { title: 'Un', body: 'a' } }); // rien n'a changé
  await write('suivi', { email: { title: 'Deux', body: 'a' }, push: { title: 'P', body: 'p' }, link: '/x' });
  await write('suivi', { email: { title: 'Deux', body: 'b', format: 'text' }, anytime: true });
  const [last, second, first] = await versions();
  assert.deepEqual(
    [last, second, first].map((v) => v.changes),
    [["contenu de l'email", 'push', 'page à ouvrir', 'horaires'], ["objet de l'email", 'push', 'page à ouvrir'], []],
  );
  assert.equal(last.savedBy, 'moi@exemple.fr');
  assert.equal((await versions()).length, 3);

  const before = (await admin('GET', `${path}/versions/${second.id}`)).body;
  assert.deepEqual(before, {
    anytime: false,
    link: '/x',
    label: null,
    group: null,
    email: { title: 'Deux', body: 'a', format: 'html', button: null },
    push: { title: 'P', body: 'p' },
    inbox: null,
  });
  await admin('DELETE', path);
  await write('suivi', before);
  assert.deepEqual((await versions())[0].changes, last.changes);

  assert.deepEqual(
    await statuses(
      admin('GET', `${path}/versions/999999`),
      admin('GET', `/apps/app2/messages/suivi/versions/${second.id}`),
      admin('GET', `${path}/versions/un`),
    ),
    [404, 404, 400],
  );
});

test("un message d'avant les versions garde son état d'origine, et les plus vieux s'effacent", async () => {
  const path = '/apps/app1/messages/ancien';
  await db.query("INSERT INTO templates (app_id, event, channel, title, body) VALUES ('app1', 'ancien', 'email', 'Avant', 'a')");
  await write('ancien', { email: { title: 'Après', body: 'a' } });
  const [, origin] = (await admin('GET', `${path}/versions`)).body;
  assert.equal(origin.savedBy, null);
  assert.equal((await admin('GET', `${path}/versions/${origin.id}`)).body.email.title, 'Avant');

  for (let i = 0; i < 52; i++) await write('ancien', { email: { title: `Essai ${i}`, body: 'a' } });
  const kept = (await admin('GET', `${path}/versions`)).body;
  assert.equal(kept.length, 50);
  assert.equal((await admin('GET', `${path}/versions/${kept[0].id}`)).body.email.title, 'Essai 51');
});
