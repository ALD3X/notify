// Les clés Firebase et l'assistant des push.
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import {
  addDevice,
  admin,
  app,
  base,
  checks,
  db,
  joinAs,
  keys,
  on,
  pushes,
  registered,
  request,
  role,
  secrets,
  send,
  serviceAccount,
  services,
  settled,
  start,
} from './service.mjs';

start(12);

/** Une app sans clé Firebase, avec un message push. */
async function pushApp(id) {
  const { body } = await admin('POST', '/apps', {
    id,
    senderName: id,
    senderEmail: `no-reply@${id}.fr`,
  });
  keys[id] = body.key;
  await admin('PUT', `/apps/${id}/hours`, { from: null, to: null });
  await admin('PUT', `/apps/${id}/messages/order.shipped`, {
    push: { title: 'Colis expédié', body: 'En route' },
  });
}
const saveKey = (app, file, extra) =>
  admin('PUT', `/apps/${app}/firebase`, {
    json: typeof file === 'string' ? file : JSON.stringify(file),
    ...extra,
  });
const firebaseOf = async (app) => (await admin('GET', `/apps/${app}`)).body.firebase;
const lastPush = (userId) =>
  pushes.filter((p) => p.ids.some((id) => id.endsWith(`-${userId}`))).at(-1);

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
  const { FcmService } = await import('../dist/fcm.service.js');
  const { FirebaseKeys } = await import('../dist/firebase/keys.service.js');
  const { FirebaseKeyChanges } = await import('../dist/firebase/key-changes.service.js');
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

test('un mauvais fichier est refusé avec une explication, et la clé en place reste', async () => {
  const before = await firebaseOf('cles');
  const good = serviceAccount('cles-prod');
  for (const [file, expected] of [
    ['-----BEGIN PRIVATE KEY-----\nMIG', /clé Apple \(\.p8\)/],
    ['pas du json', /\.json valide/],
    ['null', /pas une clé de compte de service/],
    [{ project_info: { project_id: 'cles-prod' }, client: [] }, /google-services\.json/],
    [{ web: { client_id: 'x' } }, /pas une clé de compte de service/],
    [{ ...good, private_key: 'abîmée' }, /abîmée/],
    [{ ...good, filler: 'x'.repeat(20_000) }, /trop gros/],
    [serviceAccount('revoque-prod'), /Google refuse cette clé : compte .* révoqué/],
    [serviceAccount('eteint-prod'), /Google refuse cette clé : l'API .* désactivée/],
  ]) {
    const { status, body } = await saveKey('cles', file, { replaceProject: true });
    assert.equal(status, 400, String(expected));
    assert.match([body.message].flat().join(), expected);
  }
  assert.deepEqual(await firebaseOf('cles'), before);

  assert.equal((await saveKey('inconnue', good)).status, 404);
  const anonymous = await request('PUT', '/admin/apps/cles/firebase', { body: { json: '{}' } });
  assert.equal(anonymous.status, 401);
});

test('changer de projet Firebase se confirme, si des appareils en dépendent', async () => {
  const other = serviceAccount('autre-projet');
  const refused = await saveKey('cles', other);
  assert.equal(refused.status, 409);
  assert.match(refused.body.message, /« autre-projet », pas de « cles-prod ».* 3 appareils/);
  assert.equal((await firebaseOf('cles')).project, 'cles-prod');

  assert.equal((await saveKey('cles', other, { replaceProject: true })).status, 200);
  assert.equal((await firebaseOf('cles')).project, 'autre-projet');

  await pushApp('neuve'); // aucun appareil : rien à perdre
  await saveKey('neuve', serviceAccount('un'));
  assert.equal((await saveKey('neuve', serviceAccount('deux'))).status, 200);
});

test('une clé déposée passe avant le fichier du serveur, qui reprend quand elle est retirée', async () => {
  const fromFile = await firebaseOf('app1');
  assert.deepEqual([fromFile.project, fromFile.addedBy, fromFile.addedAt], ['app1-prod', null, null]);

  // Google injoignable : la clé est gardée, sans être vérifiée.
  const { body } = await saveKey('app1', serviceAccount('coupure-prod'), { replaceProject: true });
  assert.deepEqual(body, { verified: false });
  await addDevice('app1', 'f1', 'ok-f1');
  await send('app1', { userId: 'f1' });
  await settled('f1');
  assert.equal(lastPush('f1').project, 'coupure-prod');

  assert.equal((await admin('DELETE', '/apps/app1/firebase')).status, 204);
  await addDevice('app1', 'f2', 'ok-f2');
  await send('app1', { userId: 'f2' });
  await settled('f2');
  assert.equal(lastPush('f2').project, 'app1-prod');
});

const setUp = (app, step, body) =>
  admin(step === 'test' ? 'POST' : 'PUT', `/apps/${app}/firebase/${step}`, body);
const webPushConfig = (app) => request('GET', '/devices/config', { key: keys[app] });
const webPushKey = Buffer.concat([Buffer.from([4]), randomBytes(64)]).toString('base64url');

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

test("l'assistant explique ce qui bloque chez Google", async () => {
  await pushApp('bloquee');
  for (const [project, expected] of [
    ['sans-droit', /pas le droit d'enregistrer/],
    ['sans-api', /Firebase Management est désactivée/],
    ['en-panne', /Google ne répond pas/],
    ['sans-reseau', /Google ne répond pas/],
    ['cle-morte', /Google refuse cette clé : compte .* révoqué/],
  ]) {
    await saveKey('bloquee', serviceAccount(project), { replaceProject: true });
    const { status, body } = await setUp('bloquee', 'apps', { web: true });
    assert.equal(status, 400, project);
    assert.match(body.message, expected);
    assert.equal(Boolean(body.link?.endsWith('project=sans-api')), project === 'sans-api');
  }
  assert.deepEqual((await firebaseOf('bloquee')).apps, []);
});

test("reprendre le projet Firebase d'une app demande de pouvoir la modifier", async () => {
  const key = JSON.stringify(serviceAccount('projet-prive'));
  await admin('PUT', '/apps/app2/firebase', { json: key, replaceProject: true });
  const permissions = [on('app1', 'write'), on('app2', 'read')];
  const call = await joinAs('curieux@exemple.fr', await role('App1 et un œil sur app2', permissions));

  const projects = (body) => body.otherProjects.map((p) => p.project);
  assert.ok(projects((await admin('GET', '/apps/app1')).body).includes('projet-prive'));
  assert.ok(!projects((await call('GET', '/apps/app1')).body).includes('projet-prive'));
  const { status, body } = await call('PUT', '/apps/app1/firebase', { from: 'app2' });
  assert.equal(status, 403);
  assert.match(body.message, /app2/);
  await admin('DELETE', '/apps/app2/firebase');
});
