import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { registered, request, serviceAccount } from '../service.mjs';
import { firebaseOf, pushApp, saveKey, setUp, webPushConfig, webPushKey } from './setup.mjs';

test("l'assistant enregistre l'app dans Firebase, et reprend ce qui y est déjà", async () => {
  const project = 'assistant-prod';
  registered.push(
    { project, platform: 'WEB', appId: 'web-0', displayName: 'autre site' },
    { project, platform: 'ANDROID', appId: 'android-0', namespace: 'fr.exemple.deja' },
    { project, platform: 'IOS', appId: 'ios-0', namespace: 'fr.exemple.deja' },
  );
  const added = () => registered.slice(before).map((a) => [a.platform, a.displayName, a.namespace]);
  const before = registered.length;

  await pushApp('assistant');
  assert.match((await setUp('assistant', 'apps', { web: true })).body.message, /Aucune clé Firebase/);
  await saveKey('assistant', serviceAccount(project));
  const wanted = { web: true, android: 'fr.exemple.deja', ios: 'fr.exemple.app' };
  assert.equal((await setUp('assistant', 'apps', wanted)).status, 204);
  assert.deepEqual(added(), [
    ['WEB', 'assistant', undefined],
    ['IOS', 'assistant', 'fr.exemple.app'],
  ]);
  const { apps } = await firebaseOf('assistant');
  const web = apps.find((a) => a.platform === 'web');
  assert.deepEqual(JSON.parse(web.config), {
    apiKey: 'AIza-public',
    projectId: project,
    messagingSenderId: '1',
    appId: registered[before].appId,
  });
  assert.deepEqual(
    apps.filter((a) => a !== web).sort((a, b) => (a.platform < b.platform ? -1 : 1)),
    [
      { platform: 'android', identifier: 'fr.exemple.deja', config: 'fichier de fr.exemple.deja' },
      { platform: 'ios', identifier: 'fr.exemple.app', config: 'fichier de fr.exemple.app' },
    ],
  );

  // Relancé avec moins d'appareils : rien n'est créé en double, les autres sont oubliés.
  await setUp('assistant', 'apps', { web: true });
  assert.equal(added().length, 2);
  assert.deepEqual((await firebaseOf('assistant')).apps, [web]);

  for (const [body, expected] of [
    [{ web: false, android: 'boutique' }, /package Android ressemble/],
    [{ web: false, ios: 'fr exemple' }, /bundle ID/],
  ]) {
    const { status, body: answer } = await setUp('assistant', 'apps', body);
    assert.equal(status, 400);
    assert.match([answer.message].flat().join(), expected);
  }
});

test('le navigateur reçoit ses réglages, une fois la clé Web Push donnée', async () => {
  const missing = await webPushConfig('assistant');
  assert.deepEqual([missing.status, /assistant du dashboard/.test(missing.body.message)], [404, true]);

  for (const [key, expected] of [
    [randomBytes(32).toString('base64url'), /clé privée/],
    [webPushKey.slice(0, 60), /incomplète/],
    [randomBytes(65).fill(1).toString('base64url'), /incomplète/],
    [`${webPushKey.slice(0, 40)} ${webPushKey.slice(40)}`, /incomplète/],
  ]) {
    const { status, body } = await setUp('assistant', 'web-push-key', { key });
    assert.equal(status, 400);
    assert.match(body.message, expected);
  }
  assert.equal((await setUp('assistant', 'web-push-key', { key: ` ${webPushKey}\n` })).status, 204);

  const { body } = await webPushConfig('assistant');
  assert.deepEqual([body.vapidKey, body.firebase.projectId], [webPushKey, 'assistant-prod']);
  assert.equal((await request('GET', '/devices/config')).status, 401);
});
