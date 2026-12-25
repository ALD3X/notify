import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { addDevice, admin, checks, db, send, serviceAccount, settled } from '../service.mjs';
import { firebaseOf, lastPush, pushApp, saveKey } from './setup.mjs';

test("une clé Firebase déposée dans le dashboard sert dès l'envoi suivant, sans redémarrage", async () => {
  await pushApp('cles');
  await addDevice('cles', 'c1', 'ok-c1');
  await send('cles', { userId: 'c1' });
  assert.equal((await settled('c1')).push.error, 'Aucune clé Firebase valide pour cette app');
  assert.equal(await firebaseOf('cles'), null);

  const file = serviceAccount('cles-prod', 'premier');
  const saved = await saveKey('cles', file);
  assert.deepEqual([saved.status, saved.body], [200, { verified: true }]);
  assert.deepEqual(checks.at(-1), { project: 'cles-prod', dryRun: true }); // rien n'est envoyé
  await addDevice('cles', 'c2', 'ok-c2');
  await send('cles', { userId: 'c2' });
  assert.equal((await settled('c2')).push.status, 'sent');
  assert.equal(lastPush('c2').account, file.client_email);

  // Une nouvelle clé du même projet la remplace, toujours à chaud.
  const next = serviceAccount('cles-prod', 'second');
  await saveKey('cles', next);
  await addDevice('cles', 'c3', 'ok-c3');
  await send('cles', { userId: 'c3' });
  await settled('c3');
  assert.equal(lastPush('c3').account, next.client_email);

  const { addedAt, ...link } = await firebaseOf('cles');
  assert.deepEqual(link, {
    project: 'cles-prod',
    keyId: next.private_key_id,
    addedBy: 'moi@exemple.fr',
    apps: [],
    webPushKey: null,
  });
  assert.ok(Date.now() - Date.parse(addedAt) < 60_000);
  const { body: stats } = await admin('GET', '/stats?period=today');
  assert.equal(stats.apps.find((a) => a.id === 'cles').firebaseProject, 'cles-prod');
});

test("la partie secrète d'une clé Firebase ne ressort jamais et reste chiffrée en base", async () => {
  const file = serviceAccount('cles-prod');
  await saveKey('cles', file);
  const secret = file.private_key.split('\n')[5];
  for (const path of ['/apps/cles', '/apps', '/stats?period=today', '/notifications?period=today']) {
    assert.ok(!JSON.stringify((await admin('GET', path)).body).includes(secret), path);
  }
  const { rows } = await db.query("SELECT * FROM firebase_keys WHERE app_id = 'cles'");
  const stored = rows[0].private_key;
  assert.ok(!stored.includes(secret) && !stored.includes('PRIVATE KEY'));

  // Recopiée sur une autre app, ou lue avec une autre ENCRYPTION_KEY, elle ne sert à rien.
  await db.query(
    `INSERT INTO firebase_keys SELECT 'app1', project_id, client_email, key_id, private_key, added_by
     FROM firebase_keys WHERE app_id = 'cles'`,
  );
  const { FcmService } = await import('../../dist/fcm.service.js');
  const { FirebaseKeys } = await import('../../dist/firebase/keys.service.js');
  const { FirebaseKeyChanges } = await import('../../dist/firebase/key-changes.service.js');
  const open = (app) => new FcmService(new FirebaseKeys(db)).messaging(app);
  const illisible = /ENCRYPTION_KEY manque ou a changé/;
  await assert.rejects(open('app1'), illisible);
  await db.query("DELETE FROM firebase_keys WHERE app_id = 'app1'");

  const { ENCRYPTION_KEY } = process.env;
  try {
    process.env.ENCRYPTION_KEY = randomBytes(32).toString('base64');
    await assert.rejects(open('cles'), illisible);
    delete process.env.ENCRYPTION_KEY;
    assert.equal(new FirebaseKeys(db).canSave, false);
    await assert.rejects(open('cles'), illisible);
    await assert.rejects(new FirebaseKeyChanges(db).save('cles', {}, 'moi', false), /ENCRYPTION_KEY/);
    process.env.ENCRYPTION_KEY = 'trop-courte';
    assert.throws(() => new FirebaseKeys(db), /32 octets/);
  } finally {
    process.env.ENCRYPTION_KEY = ENCRYPTION_KEY;
  }
});
