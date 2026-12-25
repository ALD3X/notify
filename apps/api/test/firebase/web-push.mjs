import assert from 'node:assert/strict';
import { test } from 'node:test';
import { addDevice, admin, request, send, serviceAccount, settled } from '../service.mjs';
import {
  firebaseOf,
  lastPush,
  pushApp,
  saveKey,
  setUp,
  webPushConfig,
  webPushKey,
} from './setup.mjs';

test("une autre app reprend un projet déjà relié, sans refaire les étapes", async () => {
  await pushApp('jumelle');
  const { otherProjects } = (await admin('GET', '/apps/jumelle')).body;
  assert.deepEqual(
    otherProjects.find((p) => p.project === 'assistant-prod'),
    { project: 'assistant-prod', apps: ['assistant'] },
  );
  const shared = await admin('PUT', '/apps/jumelle/firebase', { from: 'assistant' });
  assert.deepEqual([shared.status, shared.body], [200, { verified: true }]);
  await setUp('jumelle', 'apps', { web: true });

  // La même clé Web Push, mais son propre enregistrement.
  const [first, second] = [await webPushConfig('assistant'), await webPushConfig('jumelle')];
  assert.equal(second.body.vapidKey, webPushKey);
  assert.notEqual(second.body.firebase.appId, first.body.firebase.appId);

  await addDevice('jumelle', 'j1', 'ok-j1');
  await send('jumelle', { userId: 'j1' });
  assert.equal((await settled('j1')).push.status, 'sent');
  assert.equal(lastPush('j1').project, 'assistant-prod');

  // Au changement de projet, ce qui valait pour l'ancien ne sert plus.
  await saveKey('jumelle', serviceAccount('jumelle-prod'), { replaceProject: true });
  assert.deepEqual((await firebaseOf('jumelle')).apps, []);
  assert.equal((await webPushConfig('jumelle')).status, 404);
  assert.equal((await webPushConfig('assistant')).status, 200);

  const unknown = await admin('PUT', '/apps/jumelle/firebase', { from: '../secrets/app1' });
  assert.equal(unknown.status, 400);
  assert.equal((await admin('PUT', '/apps/jumelle/firebase', {})).status, 400);
});

test("le push d'essai part vraiment, même en simulation, et ses erreurs sont expliquées", async () => {
  process.env.DRY_RUN = 'true';
  try {
    assert.equal((await setUp('assistant', 'test', { fid: 'ok-essai' })).status, 204);
    assert.equal((await admin('GET', '/apps/assistant')).body.dryRun, true);
  } finally {
    process.env.DRY_RUN = 'false';
  }
  const { messages, project, dryRun } = lastPush('essai');
  assert.deepEqual([project, dryRun], ['assistant-prod', undefined]);
  assert.match(messages[0].notification.body, /assistant/);

  for (const [fid, expected] of [
    ['apns-essai', /Google refuse ce push : .*clé Web Push/],
    ['mort-essai', /ne reconnaît pas encore/],
  ]) {
    const { status, body } = await setUp('assistant', 'test', { fid });
    assert.equal(status, 400);
    assert.match(body.message, expected);
  }
  assert.equal((await setUp('assistant', 'test', {})).status, 400);
  assert.equal((await request('POST', '/admin/apps/assistant/firebase/test')).status, 401);
});
