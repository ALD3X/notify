// Teste le service complet avec de vrais Postgres et Redis.
// Seuls SendGrid et Firebase sont simulés. La base est créée puis supprimée.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import {
  createDecipheriv,
  createECDH,
  generateKeyPairSync,
  hkdfSync,
  randomBytes,
  randomUUID,
  sign,
} from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { after, before, test } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { cert } from 'firebase-admin/app';
import { Messaging } from 'firebase-admin/messaging';
import { Redis } from 'ioredis';
import pg from 'pg';

const adminDb = new pg.Pool({ connectionString: process.env.DATABASE_URL });
const dbName = `test_${randomUUID().replaceAll('-', '')}`;
const secrets = mkdtempSync(join(tmpdir(), 'notify-'));
const mails = []; // requêtes reçues par le faux SendGrid
let repaired = false; // l'expéditeur est enfin accepté, pour les adresses « repare »
const pushes = []; // appels à Firebase
const checks = []; // envois à blanc, qui vérifient une clé déposée
const registered = []; // apps enregistrées dans les projets Firebase
let app, base, db, services;
// SendGrid garde la clé privée, le service reçoit la clé publique.
const webhookKeys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });

/** Faux SendGrid. L'adresse du destinataire décide de la réponse. */
const sendgrid = createServer(async (req, res) => {
  const mail = JSON.parse(await text(req));
  const to = mail.personalizations[0].to[0].email;
  mails.push({ ...mail, to, url: req.url, authorization: req.headers.authorization });
  const first = mails.filter((m) => m.to === to).length === 1;
  const refuse = (message, field) =>
    res.writeHead(403).end(JSON.stringify({ errors: [{ message, field }] }));

  if (to.startsWith('panne') && first) return res.writeHead(503).end('indisponible');
  if (to.startsWith('bloque') && first) {
    return refuse('You are temporarily blocked from sending emails', null);
  }
  if (to.startsWith('refuse')) return refuse('Unverified sender', 'from');
  if (to.startsWith('repare') && !repaired) return refuse('Unverified sender', 'from');
  if (to.startsWith('coupure') && (first || to.includes('fixe'))) return req.socket.destroy();
  res.writeHead(202).end();
});
const mailsTo = (to) => mails.filter((m) => m.to === to);

/** Faux Teams, faux Slack et autres outils. L'adresse décide de la réponse. */
const outside = []; // appels reçus : { path, body }
const world = createServer(async (req, res) => {
  const body = await text(req);
  outside.push({ path: req.url, body: body && JSON.parse(body) });
  res.writeHead(req.url.startsWith('/panne') ? 500 : 202).end('réponse du salon');
});
const worldUrl = (path) => `http://127.0.0.1:${world.address().port}${path}`;
const callsTo = (path) => outside.filter((call) => call.path === path).map((call) => call.body);

/** Attend qu'une condition soit vraie : les alertes partent un instant après leur cause. */
async function eventually(check, what = 'la condition attendue') {
  for (let i = 0; i < 80; i++) {
    const result = await check();
    if (result) return result;
    await sleep(100);
  }
  throw new Error(`Toujours pas : ${what}`);
}

/** Lance une commande de la CLI et renvoie la dernière ligne affichée. */
const cli = (...args) =>
  execFileSync(process.execPath, ['dist/cli.js', ...args], { encoding: 'utf8' })
    .trim()
    .split('\n')
    .at(-1);

async function request(method, path, { key, session, body } = {}) {
  const res = await fetch(base + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(key && { 'X-Api-Key': key }),
      ...(session && { Authorization: `Bearer ${session}` }),
    },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  return { status: res.status, body: text && JSON.parse(text) };
}

/** Attend que toutes les notifications d'un utilisateur soient traitées. */
async function settled(userId) {
  for (let i = 0; i < 150; i++) {
    const { rows } = await db.query(
      'SELECT channel, status, error FROM notifications WHERE user_id = $1',
      [userId],
    );
    if (rows.length && rows.every((r) => r.status !== 'queued')) {
      return Object.fromEntries(rows.map((r) => [r.channel, r]));
    }
    await sleep(100);
  }
  throw new Error(`Notifications de ${userId} toujours en attente`);
}

/** Le fichier .json que donne la console Firebase. */
function serviceAccount(project, name = 'test') {
  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  return {
    type: 'service_account',
    project_id: project,
    private_key_id: randomBytes(20).toString('hex'),
    client_email: `${name}@${project}.iam.gserviceaccount.com`,
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' }),
  };
}

/** Fausse API de gestion de Firebase. Le nom du projet décide de la réponse. */
async function management(url, { method, headers, body }) {
  const { pathname, searchParams } = new URL(url);
  const path = pathname.replace('/v1beta1/', '');
  const project = path.match(/^projects\/([\w-]+)/)?.[1];
  const reply = (status, json) => new Response(JSON.stringify(json), { status });
  const refuse = (message) => reply(403, { error: { code: 403, message } });

  if (project === 'sans-droit') return refuse('The caller does not have permission');
  if (project === 'sans-api') {
    return refuse('Firebase Management API has not been used in project 1 before or it is disabled.');
  }
  if (project === 'en-panne') throw new TypeError('fetch failed');
  if (project !== '-' && project) assert.equal(headers.Authorization, `Bearer jeton-${project}`);

  if (path.endsWith(':searchApps')) {
    // Une app par page, pour vérifier que toutes les pages sont lues.
    const page = Number(searchParams.get('pageToken'));
    const apps = registered.filter((a) => a.project === project);
    return reply(200, {
      apps: apps.slice(page, page + 1),
      ...(page + 1 < apps.length && { nextPageToken: String(page + 1) }),
    });
  }
  if (method === 'POST') {
    const { displayName, packageName, bundleId } = JSON.parse(body);
    const platform = path.match(/(web|android|ios)Apps$/)[1].toUpperCase();
    const appId = `1:${registered.length}:${platform.toLowerCase()}`;
    registered.push({ project, platform, appId, displayName, namespace: packageName ?? bundleId });
    return reply(200, { name: `operations/${registered.length - 1}` });
  }
  if (path.startsWith('operations/')) {
    const app = registered[path.split('/')[1]];
    app.polls = (app.polls ?? 0) + 1;
    return reply(200, app.polls < 2 ? { name: path } : { name: path, done: true, response: app });
  }
  const [, resource, appId] = path.match(/^projects\/-\/(\w+)\/(.+)\/config$/);
  const app = registered.find((a) => a.appId === appId);
  if (resource === 'webApps') {
    return reply(200, {
      apiKey: 'AIza-public',
      projectId: app.project,
      messagingSenderId: '1',
      appId,
      storageBucket: 'inutile',
    });
  }
  const file = `fichier de ${app.namespace}`;
  return reply(200, { configFileContents: Buffer.from(file).toString('base64') });
}

const saveKeyFile = (appId, project) =>
  writeFileSync(join(secrets, `${appId}.json`), JSON.stringify(serviceAccount(project)));

let session;
async function signIn() {
  const email = 'moi@exemple.fr';
  const password = cli('add-user', email);
  const { body } = await request('POST', '/admin/login', { body: { email, password } });
  session = body.token;
}
const admin = (method, path, body) => request(method, `/admin${path}`, { session, body });

const keys = {};
const send = (appId, body) =>
  request('POST', '/notify', {
    key: keys[appId],
    body: {
      event: 'order.shipped',
      idempotencyKey: randomUUID(),
      data: { num: 42, prénom: 'Léa' },
      ...body,
    },
  });
const addDevice = (appId, userId, fid) =>
  request('POST', '/devices', { key: keys[appId], body: { userId, fid } });

before(async () => {
  await adminDb.query(`CREATE DATABASE ${dbName}`);
  const dbUrl = new URL(process.env.DATABASE_URL);
  dbUrl.pathname = dbName;
  const redisUrl = new URL(process.env.REDIS_URL);
  redisUrl.pathname = '/15';
  await new Promise((resolve) => sendgrid.listen(0, '127.0.0.1', resolve));
  await new Promise((resolve) => world.listen(0, '127.0.0.1', resolve));
  Object.assign(process.env, {
    DATABASE_URL: dbUrl.href,
    REDIS_URL: redisUrl.href,
    FCM_DIR: secrets,
    ENCRYPTION_KEY: randomBytes(32).toString('base64'),
    DRY_RUN: 'false',
    // Les tests comptent sur ces valeurs, quelles que soient celles du .env
    TIMEZONE: 'Europe/Paris',
    CONTENT_RETENTION_DAYS: '30',
    SENDGRID_API_KEY: 'test',
    SENDGRID_WEBHOOK_KEY: webhookKeys.publicKey
      .export({ type: 'spki', format: 'der' })
      .toString('base64'),
    SENDGRID_API_URL: `http://127.0.0.1:${sendgrid.address().port}`,
  });
  const redis = new Redis(redisUrl.href);
  await redis.flushdb();
  redis.disconnect();

  // L'identifiant de l'appareil décide de la réponse : "ok", "mort", "lent"
  // (échoue une fois), "lent-mort" (échoue, puis n'existe plus), "apns" ou "revoque".
  Messaging.prototype.sendEach = async function (messages) {
    const ids = messages.map((m) => m.fid ?? m.token);
    const { projectId, clientEmail } = this.app.options.credential;
    pushes.push({ ids, messages, project: projectId, account: clientEmail });
    const fail = (code) => ({ success: false, error: { code: `messaging/${code}`, message: 'détail' } });
    return {
      responses: messages.map((message, i) => {
        const attempt = pushes.filter((p) => p.ids.includes(ids[i])).length;
        if (ids[i].startsWith('lent') && attempt === 1) return fail('internal-error');
        if (ids[i].includes('mort')) {
          return fail(
            message.fid ? 'installation-id-not-registered' : 'registration-token-not-registered',
          );
        }
        if (ids[i].startsWith('apns')) return fail('third-party-auth-error');
        if (ids[i].startsWith('revoque')) {
          const message = 'failed to fetch a valid token: "invalid_grant"';
          return { success: false, error: { code: 'messaging/unknown-error', message } };
        }
        return { success: true };
      }),
    };
  };

  // Le nom du projet décide de la réponse de Google à la vérification d'une clé.
  Messaging.prototype.send = async function (message, dryRun) {
    const { projectId } = this.app.options.credential;
    const fail = (code, text) => Object.assign(new Error(text), { code });
    if (message.fid) {
      pushes.push({ ids: [message.fid], messages: [message], project: projectId, dryRun });
      if (message.fid.startsWith('apns')) throw fail('messaging/third-party-auth-error', 'détail');
      if (message.fid.startsWith('mort')) throw fail('messaging/installation-id-not-registered');
      return 'projects/x/messages/1';
    }
    checks.push({ project: projectId, dryRun });
    if (projectId.startsWith('revoque')) {
      throw fail('messaging/unknown-error', 'failed to fetch a valid token: "invalid_grant"');
    }
    if (projectId.startsWith('eteint')) {
      throw fail(
        'messaging/mismatched-credential',
        'Firebase Cloud Messaging API has not been used in project 1 before or it is disabled.',
      );
    }
    if (projectId.startsWith('coupure')) throw fail('app/network-error', 'ECONNREFUSED');
    return 'projects/x/messages/1';
  };

  Object.getPrototypeOf(cert(serviceAccount('x'))).getAccessToken = async function () {
    const fail = (code, text) => Object.assign(new Error(text), { code });
    if (this.projectId === 'cle-morte') throw fail(400, 'invalid_grant: Invalid JWT Signature.');
    if (this.projectId === 'sans-reseau') throw fail('ENOTFOUND', 'getaddrinfo ENOTFOUND');
    return { access_token: `jeton-${this.projectId}`, expires_in: 3600 };
  };
  const realFetch = globalThis.fetch;
  globalThis.fetch = (url, init) => {
    if (String(url).startsWith('https://firebase.googleapis.com/')) return management(url, init);
    if (String(url).startsWith('https://fcm.googleapis.com/')) return pushService(url, init);
    return realFetch(url, init);
  };

  const { createApp } = await import('../dist/create-app.js');
  const { MaintenanceService } = await import('../dist/maintenance.service.js');
  const { NotifyService } = await import('../dist/notify.service.js');
  const { AlertDispatcher } = await import('../dist/alerts/dispatcher.service.js');
  const { AlertWatcher } = await import('../dist/alerts/watcher.service.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  services = {
    maintenance: app.get(MaintenanceService),
    notify: app.get(NotifyService),
    dispatcher: app.get(AlertDispatcher),
    watcher: app.get(AlertWatcher),
  };
  services.dispatcher.gap = 0; // sinon, une minute entre deux messages à la même personne
  services.watcher.onModuleDestroy(); // les tests choisissent quand il passe
  db = new pg.Pool({ connectionString: dbUrl.href });

  await signIn();
  for (const id of ['app1', 'app2']) {
    const { body } = await admin('POST', '/apps', {
      id,
      senderName: id,
      senderEmail: `no-reply@${id}.fr`,
    });
    keys[id] = body.key;
    await admin('PUT', `/apps/${id}/messages/order.shipped`, {
      email: { title: 'Colis {{num}}', body: '<p>{{prénom}}</p>' },
      push: { title: 'Colis {{num}}', body: 'En route' },
    });
    saveKeyFile(id, `${id}-prod`);
  }
});

after(async () => {
  await app?.close();
  sendgrid.close();
  world.close();
  await db?.end();
  // Les connexions mettent un instant à se fermer. Les couper de force ferait échouer
  // les tests une fois terminés.
  for (let i = 0; ; i++) {
    try {
      await adminDb.query(`DROP DATABASE IF EXISTS ${dbName}`);
      break;
    } catch (e) {
      if (i === 100) throw e;
      await sleep(100);
    }
  }
  await adminDb.end();
});

test("refuse une clé d'API inconnue et un événement sans template", async () => {
  const body = { userId: 'x', event: 'inconnu', idempotencyKey: 'x' };
  assert.equal((await request('POST', '/notify', { key: 'faux', body })).status, 401);
  assert.equal((await request('POST', '/notify', { key: keys.app1, body })).status, 422);
});

test("un appel rejoué n'envoie qu'une fois", async () => {
  await addDevice('app1', 'u1', 'ok-u1');
  const body = {
    userId: 'u1',
    email: 'u1@exemple.fr',
    idempotencyKey: 'commande42',
    data: { num: 42, prénom: '<b>Léa</b>' },
  };
  const first = await send('app1', body);
  assert.equal(first.status, 202);
  await send('app1', body);
  const result = await settled('u1');
  await send('app1', body);
  await sleep(300);

  assert.equal(result.email.status, 'sent');
  assert.equal(result.push.status, 'sent');
  assert.deepEqual(mailsTo('u1@exemple.fr'), [
    {
      to: 'u1@exemple.fr',
      url: '/v3/mail/send',
      authorization: 'Bearer test',
      personalizations: [{ to: [{ email: 'u1@exemple.fr' }] }],
      from: { email: 'no-reply@app1.fr', name: 'app1' },
      subject: 'Colis 42',
      content: [{ type: 'text/html', value: '<p>&lt;b&gt;Léa&lt;/b&gt;</p>' }],
      categories: ['app1'],
      custom_args: { notification_id: first.body.find((r) => r.channel === 'email').id },
    },
  ]);
  assert.equal(pushes.filter((p) => p.ids.includes('ok-u1')).length, 1);
});

test("réessaie après une panne, un blocage temporaire ou une coupure de SendGrid", async () => {
  for (const name of ['panne', 'bloque', 'coupure']) {
    await send('app1', { userId: name, email: `${name}@exemple.fr` });
  }
  for (const name of ['panne', 'bloque', 'coupure']) {
    assert.equal((await settled(name)).email.status, 'sent', name);
    assert.equal(mailsTo(`${name}@exemple.fr`).length, 2, name);
  }
});

test("sans confirmation de SendGrid, n'envoie pas plus de deux exemplaires", async () => {
  await send('app1', { userId: 'u10', email: 'coupure-fixe@exemple.fr' });
  const { email } = await settled('u10');
  assert.equal(email.status, 'failed');
  assert.match(email.error, /n'a pas confirmé l'envoi/);
  assert.equal(mailsTo('coupure-fixe@exemple.fr').length, 2);
});

test('ne renvoie pas un email parti si Postgres tombe juste après', async () => {
  const { notify } = services;
  const mark = notify.mark;
  notify.mark = async function (id, status, ...rest) {
    if (status !== 'sent') return mark.call(this, id, status, ...rest);
    notify.mark = mark;
    throw new Error('Postgres indisponible');
  };
  await send('app1', { userId: 'u11', email: 'u11@exemple.fr' });
  assert.equal((await settled('u11')).email.status, 'sent');
  assert.equal(mailsTo('u11@exemple.fr').length, 1);
});

test('patiente tant que SendGrid est injoignable', async (t) => {
  const url = process.env.SENDGRID_API_URL;
  t.after(() => (process.env.SENDGRID_API_URL = url));
  process.env.SENDGRID_API_URL = 'http://127.0.0.1:59999'; // rien n'écoute ici
  await send('app1', { userId: 'u12', email: 'u12@exemple.fr' });
  await sleep(500);
  const { rows } = await db.query(
    "SELECT status, error FROM notifications WHERE user_id = 'u12' AND channel = 'email'",
  );
  assert.deepEqual(rows, [
    { status: 'queued', error: 'SendGrid est injoignable (ECONNREFUSED)' },
  ]);
  process.env.SENDGRID_API_URL = url;
  assert.equal((await settled('u12')).email.status, 'sent');
});

test('une erreur définitive passe tout de suite en échec', async () => {
  await send('app1', { userId: 'u3', email: 'refuse@exemple.fr' });
  const { email, push } = await settled('u3');
  assert.equal(email.status, 'failed');
  assert.equal(email.error, 'SendGrid 403 : Unverified sender (from)');
  assert.equal(push.status, 'skipped');
  assert.equal(mailsTo('refuse@exemple.fr').length, 1);
});

test('le push ne réessaie que les appareils en échec et oublie ceux qui ont disparu', async () => {
  for (const fid of ['ok-u4', 'mort-u4', 'lent-u4']) await addDevice('app1', 'u4', fid);
  await send('app1', { userId: 'u4' });
  assert.equal((await settled('u4')).push.status, 'sent');
  const calls = pushes.filter((p) => p.ids.some((t) => t.endsWith('u4')));
  assert.deepEqual(calls.map((c) => c.ids.length), [3, 1]);
  assert.deepEqual(calls[1].ids, ['lent-u4']);
  const { rows } = await db.query("SELECT token FROM device_tokens WHERE user_id = 'u4'");
  assert.deepEqual(rows.map((r) => r.token).sort(), ['lent-u4', 'ok-u4']);
});

test("un push qui n'a servi aucun appareil n'est pas compté comme envoyé", async () => {
  await addDevice('app1', 'u5', 'lent-mort-u5');
  await addDevice('app1', 'u6', 'apns-u6');
  await send('app1', { userId: 'u5' });
  await send('app1', { userId: 'u6' });
  assert.equal((await settled('u5')).push.status, 'skipped');
  const { push } = await settled('u6');
  assert.equal(push.status, 'failed');
  assert.match(push.error, /clé APNs .* absente ou révoquée/);
});

test('une clé Firebase révoquée est signalée tout de suite, sans attendre les essais', async () => {
  await addDevice('app1', 'u9', 'revoque-u9');
  await send('app1', { userId: 'u9' });
  const { push } = await settled('u9');
  assert.equal(push.status, 'failed');
  assert.equal(push.error, 'compte de service Firebase révoqué ou supprimé');
});

test('accepte un FID ou un ancien token, chacun envoyé par son champ', async () => {
  const devices = (body) => request('POST', '/devices', { key: keys.app1, body });
  await devices({ userId: 'u8', fid: 'ok-fid-u8' });
  await devices({ userId: 'u8', token: 'ok-token-u8' });
  assert.equal((await devices({ userId: 'u8' })).status, 400);
  assert.equal((await devices({ userId: 'u8', fid: 'a', token: 'b' })).status, 400);
  await send('app1', { userId: 'u8' });
  await settled('u8');
  const { messages } = pushes.find((p) => p.ids.includes('ok-fid-u8'));
  assert.deepEqual(
    messages.map(({ fid, token }) => ({ fid, token })).sort((a) => (a.fid ? -1 : 1)),
    [
      { fid: 'ok-fid-u8', token: undefined },
      { fid: undefined, token: 'ok-token-u8' },
    ],
  );

  // À la déconnexion, l'appareil ne reçoit plus rien.
  await request('DELETE', '/devices', { key: keys.app1, body: { fid: 'ok-fid-u8' } });
  const { rows } = await db.query("SELECT token FROM device_tokens WHERE user_id = 'u8'");
  assert.deepEqual(rows, [{ token: 'ok-token-u8' }]);
});

test('chaque app a ses appareils et sa clé Firebase, remplaçable à chaud', async () => {
  await addDevice('app1', 'u7', 'ok-app1-u7');
  await addDevice('app2', 'u7', 'ok-app2-u7');
  await send('app2', { userId: 'u7' });
  await settled('u7');
  let calls = pushes.filter((p) => p.ids.some((t) => t.endsWith('u7')));
  assert.deepEqual(calls.map((c) => [c.project, c.ids]), [['app2-prod', ['ok-app2-u7']]]);

  saveKeyFile('app2', 'app2-nouveau');
  await send('app2', { userId: 'u7' });
  await sleep(500);
  calls = pushes.filter((p) => p.ids.some((t) => t.endsWith('u7')));
  assert.equal(calls.at(-1).project, 'app2-nouveau');
});

test('remet en file un message perdu par Redis et efface les vieux contenus', async () => {
  const insert = (userId, status, age) =>
    db.query(
      `INSERT INTO notifications
         (app_id, user_id, event, channel, idempotency_key, recipient, title, body, status, created_at)
       VALUES ('app1', $1, 'order.shipped', 'email', $1, $1 || '@exemple.fr', 'Objet', 'Corps', $2,
         now() - $3::interval)`,
      [userId, status, age],
    );
  await insert('perdu', 'queued', '5 minutes');
  await insert('vieux', 'sent', '31 days');
  await insert('recent', 'sent', '29 days');
  await services.maintenance.requeue();
  assert.equal((await settled('perdu')).email.status, 'sent');

  await services.maintenance.purge();
  const { rows } = await db.query(
    "SELECT user_id, recipient, body FROM notifications WHERE user_id IN ('vieux', 'recent') ORDER BY 1",
  );
  assert.deepEqual(rows, [
    { user_id: 'recent', recipient: 'recent@exemple.fr', body: 'Corps' },
    { user_id: 'vieux', recipient: null, body: '' },
  ]);
});

test('le dashboard demande une session valide', async () => {
  const email = 'autre@exemple.fr';
  const password = cli('add-user', email);
  const login = (body) => request('POST', '/admin/login', { body });

  assert.equal((await request('GET', '/admin/stats')).status, 401);
  assert.equal((await login({ email, password: 'faux' })).status, 401);
  const { status, body } = await login({ email: 'Autre@Exemple.fr', password });
  assert.equal(status, 200);

  const session = body.token;
  assert.partialDeepStrictEqual((await request('GET', '/admin/session', { session })).body, {
    email,
    admin: true, // un accès créé en ligne de commande peut tout faire
    createApps: true,
    timezone: 'Europe/Paris',
  });
  assert.equal((await request('GET', '/admin/stats', { session })).status, 200);
  assert.equal((await request('GET', '/admin/stats?period=12', { session })).status, 400);
  await request('POST', '/admin/logout', { session });
  assert.equal((await request('GET', '/admin/stats', { session })).status, 401);

  // Une clé d'API d'app ne donne accès ni au dashboard, ni à la gestion des apps.
  for (const path of ['/admin/stats', '/admin/apps', '/admin/apps/app1']) {
    assert.equal((await request('GET', path, { key: keys.app1 })).status, 401, path);
    assert.equal((await request('GET', path)).status, 401, path);
  }
});

test("crée une app, avec des erreurs lisibles quand la saisie est mauvaise", async () => {
  const sender = { senderName: 'Ma Boutique', senderEmail: 'no-reply@boutique.fr' };
  const { status, body } = await admin('POST', '/apps', { id: 'boutique', ...sender });
  assert.equal(status, 201);
  assert.match(body.key, /^ntf_[\w-]{43}$/);
  const twice = await admin('POST', '/apps', { id: 'boutique', ...sender });
  assert.equal(twice.status, 409);
  assert.equal(twice.body.message, "L'app « boutique » existe déjà.");

  const refused = await admin('POST', '/apps', { id: 'Ma Boutique', senderName: '', senderEmail: 'x' });
  assert.equal(refused.status, 400);
  assert.deepEqual(refused.body.message.map((m) => m.split(' ').slice(0, 2).join(' ')), [
    "L'identifiant accepte",
    "L'adresse de",
  ]);

  const { body: app } = await admin('GET', '/apps/boutique');
  assert.equal(app.senderName, 'Ma Boutique');
  assert.equal(app.senderEmail, 'no-reply@boutique.fr');
  assert.equal(app.keys.length, 1);
  assert.equal(app.keys[0].hint, body.key.slice(0, 9));
  // La clé complète n'est jamais renvoyée ensuite, ni gardée en clair.
  assert.ok(!JSON.stringify(app).includes(body.key));
  const { rows } = await db.query('SELECT * FROM api_keys');
  assert.ok(!JSON.stringify(rows).includes(body.key));

  await admin('PATCH', '/apps/boutique', { senderName: '', senderEmail: 'bonjour@boutique.fr' });
  const { body: changed } = await admin('GET', '/apps/boutique');
  assert.equal(changed.senderName, '');
  assert.equal(changed.senderEmail, 'bonjour@boutique.fr');

  assert.equal((await admin('DELETE', '/apps/boutique')).status, 204);
  assert.equal((await admin('GET', '/apps/boutique')).status, 404);
  assert.equal((await admin('PATCH', '/apps/boutique', sender)).status, 404);
});

test("remplace la clé d'une app sans coupure, puis révoque l'ancienne", async () => {
  const { key: first } = (
    await admin('POST', '/apps', { id: 'cles', senderName: '', senderEmail: 'a@cles.fr' })
  ).body;
  await admin('PUT', '/apps/cles/messages/ping', { email: { title: 'a', body: 'b' } });
  const call = async (key) =>
    (
      await request('POST', '/notify', {
        key,
        body: { userId: 'x', event: 'ping', idempotencyKey: randomUUID() },
      })
    ).status;
  const before = (await admin('GET', '/apps/cles')).body.keys;
  assert.equal(before[0].lastUsedAt, null);

  const { key: second } = (await admin('POST', '/apps/cles/keys', { name: 'Serveur 2' })).body;
  assert.equal(await call(first), 202);
  assert.equal(await call(second), 202);
  const { keys: both } = (await admin('GET', '/apps/cles')).body;
  assert.deepEqual(both.map((k) => k.name), ['Première clé', 'Serveur 2']);
  assert.ok(both.every((k) => k.lastUsedAt));

  // Une clé ne peut pas être révoquée depuis une autre app.
  await admin('DELETE', `/apps/app1/keys/${both[0].id}`);
  assert.equal(await call(first), 202);
  await admin('DELETE', `/apps/cles/keys/${both[0].id}`);
  assert.equal(await call(first), 401);
  assert.equal(await call(second), 202);

  assert.equal((await admin('POST', '/apps/cles/keys', { name: ' ' })).status, 400);
  assert.equal((await admin('POST', '/apps/inconnue/keys', { name: 'x' })).status, 404);
  await admin('DELETE', '/apps/cles');
  assert.equal(await call(second), 401);
});

test('un message garde seulement les canaux activés', async () => {
  const path = '/apps/app2/messages/order.paid';
  const email = { title: 'Merci {{prénom}}', body: '<p>Reçu</p>' };
  const push = { title: 'Merci', body: 'Reçu' };
  const saved = async () =>
    (await admin('GET', '/apps/app2')).body.messages.find((m) => m.event === 'order.paid');

  assert.equal((await admin('PUT', path, { email, push })).status, 204);
  assert.deepEqual(await saved(), { event: 'order.paid', email, push });
  await admin('PUT', path, { email: { ...email, title: 'Merci' }, push: null });
  assert.deepEqual(await saved(), {
    event: 'order.paid',
    email: { ...email, title: 'Merci' },
    push: null,
  });

  const error = async (body, url = path) => (await admin('PUT', url, body)).body.message;
  assert.match(await error({}), /au moins un canal/);
  assert.deepEqual(await error({ email: { title: '', body: '<p>x</p>' } }), [
    "L'objet de l'email est vide.",
  ]);
  assert.match((await error({ push }, '/apps/app2/messages/commande payée'))[0], /Le nom de l'événement/);
  assert.match(await error({ push }, '/apps/inconnue/messages/x'), /n'existe pas/);

  await admin('DELETE', path);
  assert.equal(await saved(), undefined);
});

test("l'envoi de test passe par le chemin normal et rapporte l'erreur", async () => {
  const run = async (body) =>
    (await admin('POST', '/apps/app1/messages/order.shipped/test', body)).body;
  await addDevice('app1', 'u13', 'ok-u13');
  assert.deepEqual(
    await run({ email: 'essai@exemple.fr', userId: 'u13', data: { num: 7, prénom: 'Léa' } }),
    {
      dryRun: false,
      results: [
        { channel: 'email', status: 'sent', error: null },
        { channel: 'push', status: 'sent', error: null },
      ],
    },
  );
  assert.equal(mailsTo('essai@exemple.fr')[0].subject, 'Colis 7');

  const failed = await run({ email: 'refuse-essai@exemple.fr' });
  assert.deepEqual(failed.results[0], {
    channel: 'email',
    status: 'failed',
    error: 'SendGrid 403 : Unverified sender (from)',
  });
  assert.equal((await run({ email: 'faux' })).message[0], "L'adresse email n'est pas valide.");
});

test("les clés créées avant l'administration continuent de fonctionner", async () => {
  // Rejoue la dernière migration sur une base qui date d'avant.
  const name = `${dbName}_avant`;
  await adminDb.query(`CREATE DATABASE ${name}`);
  const url = new URL(process.env.DATABASE_URL);
  url.pathname = name;
  const old = new pg.Pool({ connectionString: url.href });
  const sql = (file) => readFileSync(new URL(`../migrations/${file}`, import.meta.url), 'utf8');
  try {
    await old.query(sql('001_init.sql'));
    await old.query("INSERT INTO apps VALUES ('ancienne', 'empreinte', 'a@b.fr')");
    await old.query(sql('004_api_keys.sql'));
    const { rows } = await old.query('SELECT app_id, name, key_hash FROM api_keys');
    assert.deepEqual(rows, [
      { app_id: 'ancienne', name: "Clé d'origine", key_hash: 'empreinte' },
    ]);
  } finally {
    await old.end();
    await adminDb.query(`DROP DATABASE ${name}`);
  }
});

test('bloque les essais de mot de passe après 10 tentatives, même en parallèle', async () => {
  const body = { email: 'cible@exemple.fr', password: 'faux' };
  const results = await Promise.all(
    Array.from({ length: 14 }, () => request('POST', '/admin/login', { body })),
  );
  const count = (status) => results.filter((r) => r.status === status).length;
  assert.ok(count(401) <= 10, `${count(401)} essais acceptés`);
  assert.ok(count(429) >= 4);
});

/** Envoie des événements comme le fait SendGrid, signés avec sa clé privée. */
async function webhook(events, { key = webhookKeys.privateKey, alter = (body) => body } = {}) {
  const timestamp = String(Math.floor(Date.now() / 1000));
  const body = JSON.stringify(events, null, 1); // la signature porte sur les octets exacts
  const res = await fetch(`${base}/webhooks/sendgrid`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Twilio-Email-Event-Webhook-Timestamp': timestamp,
      'X-Twilio-Email-Event-Webhook-Signature': sign(
        'sha256',
        Buffer.from(timestamp + body),
        key,
      ).toString('base64'),
    },
    body: alter(body),
  });
  return res.status;
}
const emailOf = async (userId) =>
  (await db.query("SELECT * FROM notifications WHERE user_id = $1 AND channel = 'email'", [userId]))
    .rows[0];

test('suit un email après son départ grâce au webhook de SendGrid', async () => {
  await send('app1', { userId: 'suivi1', email: 'suivi1@exemple.fr' });
  await send('app1', { userId: 'suivi2', email: 'suivi2@exemple.fr' });
  await settled('suivi1');
  await settled('suivi2');
  const [one, two] = [await emailOf('suivi1'), await emailOf('suivi2')];
  // SendGrid renvoie cet identifiant à la racine de chaque événement.
  assert.deepEqual(mailsTo('suivi1@exemple.fr')[0].custom_args, { notification_id: one.id });

  const at = 1_800_000_000;
  const event = (id, type, extra) => ({
    event: type,
    timestamp: at,
    notification_id: id,
    email: 'x@exemple.fr',
    ...extra,
  });
  const events = [
    event(one.id, 'delivered'),
    event(one.id, 'open', { timestamp: at + 60, sg_machine_open: true }),
    event(one.id, 'open', { timestamp: at + 90, sg_machine_open: false }),
    event(one.id, 'click', { timestamp: at + 95 }),
    event(two.id, 'bounce', { bounce_classification: 'Invalid Address', type: 'bounce' }),
    event(randomUUID(), 'delivered'), // une notification inconnue
    event(undefined, 'delivered'), // un email envoyé par un autre outil
    event('pas-un-uuid', 'delivered'),
    event(one.id, 'processed'),
  ];
  assert.equal(await webhook(events), 204);
  assert.equal(await webhook(events.map((e) => ({ ...e, timestamp: at + 500 }))), 204);

  const tracked = await emailOf('suivi1');
  const seconds = (date) => date && date.getTime() / 1000 - at;
  assert.deepEqual(
    ['delivered_at', 'opened_at', 'clicked_at', 'rejected_at'].map((c) => seconds(tracked[c])),
    [0, 90, 95, null],
  );
  const rejected = await emailOf('suivi2');
  assert.equal(rejected.reject_reason, 'Invalid Address');
  assert.equal(rejected.delivered_at, null);
  assert.equal(rejected.status, 'sent');

  // Sans la bonne signature, rien n'est lu.
  const forged = generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey;
  assert.equal(await webhook(events, { key: forged }), 401);
  assert.equal(await webhook(events, { alter: (body) => `${body} ` }), 401);
  assert.equal((await request('POST', '/webhooks/sendgrid', { body: events })).status, 401);
});

test("un email livré n'est pas renvoyé, même si SendGrid n'avait pas confirmé l'envoi", async () => {
  await send('app1', { userId: 'suivi3', email: 'coupure-fixe-suivi@exemple.fr' });
  for (let i = 0; i < 50 && !(await emailOf('suivi3'))?.error; i++) await sleep(100);
  const { id, status } = await emailOf('suivi3');
  assert.equal(status, 'queued');
  await webhook([{ event: 'delivered', timestamp: 1_800_000_000, notification_id: id }]);
  await sleep(6_000); // le nouvel essai aurait lieu au bout de 5 s
  const after = await emailOf('suivi3');
  assert.deepEqual([after.status, after.error], ['sent', null]);
  assert.equal(mailsTo('coupure-fixe-suivi@exemple.fr').length, 1);
});

test('le webhook reste fermé sans clé et refuse une clé illisible', async () => {
  const { TrackingService } = await import('../dist/tracking.service.js');
  const { SENDGRID_WEBHOOK_KEY } = process.env;
  try {
    delete process.env.SENDGRID_WEBHOOK_KEY;
    assert.equal(new TrackingService(db).enabled, false);
    process.env.SENDGRID_WEBHOOK_KEY = 'nimporte-quoi';
    assert.throws(() => new TrackingService(db), /SENDGRID_WEBHOOK_KEY/);
  } finally {
    process.env.SENDGRID_WEBHOOK_KEY = SENDGRID_WEBHOOK_KEY;
  }
});

test('les KPI correspondent à la base', async () => {
  const { body: all } = await admin('GET', '/stats?period=7');
  const { body: one } = await admin('GET', '/stats?period=7&app=app1');
  assert.ok(all.apps.length > 1);
  assert.deepEqual(one.apps.map((a) => a.id), ['app1']);
  assert.equal(all.apps.find((a) => a.id === 'app2').firebaseProject, 'app2-nouveau');

  for (const [stats, app] of [[all, null], [one, 'app1']]) {
    // Recalcul sans passer par le code du service.
    const { rows } = await db.query(
      `SELECT app_id, user_id, channel, status, attempts, delivered_at, rejected_at,
         extract(epoch FROM sent_at - created_at)::float8 AS delay
       FROM notifications
       WHERE ($1::text IS NULL OR app_id = $1) AND created_at >= $2 AND created_at < $3`,
      [app, stats.period.from, stats.period.to],
    );
    const count = (test) => rows.filter(test).length;
    const { totals } = stats;
    assert.equal(totals.email, count((r) => r.status === 'sent' && r.channel === 'email'));
    assert.equal(totals.push, count((r) => r.status === 'sent' && r.channel === 'push'));
    assert.equal(totals.failed, count((r) => r.status === 'failed'));
    assert.equal(totals.skipped, count((r) => r.status === 'skipped'));
    assert.equal(totals.retried, count((r) => r.status === 'sent' && r.attempts > 1));
    assert.equal(totals.delivered, count((r) => r.delivered_at && !r.rejected_at));
    assert.equal(totals.rejected, count((r) => r.rejected_at));
    const sent = rows.filter((r) => r.status === 'sent');
    assert.equal(totals.users, new Set(sent.map((r) => `${r.app_id} ${r.user_id}`)).size);
    const delays = sent.map((r) => r.delay).sort((a, b) => a - b);
    const middle = (delays.length - 1) / 2;
    const median = (delays[Math.floor(middle)] + delays[Math.ceil(middle)]) / 2;
    assert.ok(Math.abs(totals.median - median) < 1e-6);
    assert.equal(stats.delays.reduce((a, b) => a + b), sent.length);
    assert.ok(totals.retried > 0 && totals.failed > 0 && totals.skipped > 0);

    // Le graphique, les événements et les causes racontent la même chose que les totaux.
    const total = (list, key) => list.reduce((sum, item) => sum + item[key], 0);
    const points = stats.apps.flatMap((a) => a.series);
    assert.equal(total(points, 'email'), totals.email);
    assert.equal(total(points, 'push'), totals.push);
    assert.equal(total(points, 'failed'), totals.failed);
    assert.equal(total(stats.events, 'sent'), sent.length);
    assert.equal(total(stats.hours, 'count'), sent.length);
    const causes = Object.groupBy(stats.causes, (c) => c.kind);
    assert.equal(total(causes.failed, 'count'), totals.failed);
    assert.equal(total(causes.rejected, 'count'), totals.rejected);
    assert.equal(stats.queue.waiting, count((r) => r.status === 'queued'));
  }
});

test('découpe les périodes dans le fuseau du dashboard et compare à durée égale', async () => {
  const id = 'periodes';
  await admin('POST', '/apps', { id, senderName: '', senderEmail: 'a@periodes.fr' });
  // Des instants connus, exprimés en heure de Paris.
  const at = (sql) =>
    db.query(
      `INSERT INTO notifications
         (app_id, user_id, event, channel, idempotency_key, title, body, status, created_at, sent_at)
       SELECT '${id}', 'u', 'e', 'email', gen_random_uuid()::text, '', '', 'sent', at, at
       FROM (SELECT ${sql} AS at) AS t`,
    );
  const local = "(now() AT TIME ZONE 'Europe/Paris')";
  const midnight = `${local}::date::timestamp AT TIME ZONE 'Europe/Paris'`;
  const stats = async (query) => {
    const { status, body } = await admin('GET', `/stats?app=${id}&${query}`);
    assert.equal(status, 200, query);
    return { ...body, sent: body.totals?.email ?? 0, before: body.previous?.email ?? 0 };
  };

  await at('now()');
  await at(`${midnight} - interval '1 second'`); // hier, une seconde avant minuit
  await at(`${midnight} - interval '1 day'`); // hier à minuit
  await at("now() - interval '61 minutes'");
  await at(`(${local} - interval '7 days') AT TIME ZONE 'Europe/Paris' - interval '1 minute'`);
  await at("timestamptz '2026-03-28 23:30:00+00'"); // le 29 mars à Paris, jour du passage à l'heure d'été
  await at("timestamptz '2026-03-29 21:59:59+00'"); // le 29 mars à 23:59:59
  await at("timestamptz '2026-03-29 22:00:00+00'"); // déjà le 30

  const live = await stats('period=live');
  assert.deepEqual([live.sent, live.before], [1, 1]);
  assert.equal(live.period.bucket, 'minute');
  assert.equal(live.apps[0].series.length, 60);
  assert.equal(live.apps[0].series.at(-1).email, 1);

  const today = await stats('period=today');
  assert.equal(today.apps[0].series.length, 24);
  assert.match(today.apps[0].series[0].at, /T00:00$/);
  // Hier à minuit compte dans la comparaison. 23:59:59 n'y est que si la journée est finie.
  assert.equal(today.before, 1);

  const week = await stats('period=7');
  assert.equal(week.apps[0].series.length, 7);
  assert.equal(week.sent, 4);
  assert.equal(week.before, 1);

  const change = await stats('from=2026-03-29&to=2026-03-29');
  assert.deepEqual([change.sent, change.period.bucket], [2, 'hour']);
  assert.equal((await stats('from=2026-03-29&to=2026-03-30')).sent, 3);
  assert.equal((await stats('from=2026-01-01&to=2026-12-31')).period.bucket, 'week');

  const refused = async (query) => (await admin('GET', `/stats?${query}`)).status;
  assert.equal(await refused('from=2026-02-31&to=2026-03-01'), 400);
  assert.equal(await refused('from=2026-03-02&to=2026-03-01'), 400);
  assert.equal(await refused('from=2026-03-02'), 400);
  assert.equal(await refused('from=2024-01-01&to=2026-01-01'), 400);
  assert.equal(await refused('period=12'), 400);
  await admin('DELETE', `/apps/${id}`);
});

test('le journal se filtre, se parcourt et ne montre pas le contenu des messages', async () => {
  const log = async (query) => (await admin('GET', `/notifications?period=7&${query}`)).body;
  const byUser = await log('search=suivi1');
  assert.deepEqual(byUser.rows.map((r) => r.channel).sort(), ['email', 'push']);
  assert.deepEqual((await log('search=SUIVI1@exemple.fr')).rows.map((r) => r.channel), ['email']);
  assert.equal((await log('state=rejected')).rows[0].rejectReason, 'Invalid Address');
  assert.ok((await log('state=failed&channel=push')).rows.every((r) => r.error));
  assert.ok((await log('app=app2')).rows.every((r) => r.app === 'app2'));
  assert.ok(!('title' in byUser.rows[0]) && !('body' in byUser.rows[0]) && !('data' in byUser.rows[0]));

  await db.query(
    `INSERT INTO notifications
       (app_id, user_id, event, channel, idempotency_key, title, body, status, created_at)
     SELECT 'app1', 'pages', 'liste', 'push', 'liste' || n, '', '', 'sent', now() - interval '1 minute'
     FROM generate_series(1, 120) AS n`,
  );
  const seen = [];
  let page = await log('event=liste');
  for (;;) {
    seen.push(...page.rows.map((r) => r.id));
    if (!page.next) break;
    page = await log(`event=liste&before=${page.next}`);
  }
  assert.equal(seen.length, 120);
  assert.equal(new Set(seen).size, 120);
  assert.equal((await request('GET', '/admin/notifications', { key: keys.app1 })).status, 401);
});

/** Une app sans clé Firebase, avec un message push. */
async function pushApp(id) {
  const { body } = await admin('POST', '/apps', {
    id,
    senderName: id,
    senderEmail: `no-reply@${id}.fr`,
  });
  keys[id] = body.key;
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
  const illisible = /ENCRYPTION_KEY manque ou a changé/;
  await assert.rejects(new FcmService(db).messaging('app1'), illisible);
  await db.query("DELETE FROM firebase_keys WHERE app_id = 'app1'");

  const { ENCRYPTION_KEY } = process.env;
  try {
    process.env.ENCRYPTION_KEY = randomBytes(32).toString('base64');
    await assert.rejects(new FcmService(db).messaging('cles'), illisible);
    delete process.env.ENCRYPTION_KEY;
    const closed = new FcmService(db);
    assert.equal(closed.canSave, false);
    await assert.rejects(closed.messaging('cles'), illisible);
    await assert.rejects(closed.save('cles', {}, 'moi', false), /ENCRYPTION_KEY/);
    process.env.ENCRYPTION_KEY = 'trop-courte';
    assert.throws(() => new FcmService(db), /32 octets/);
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

// --- Personnes, rôles et droits -------------------------------------------------------

const PASSWORD = 'un mot de passe assez long';
const on = (app, ...rights) => ({
  app,
  read: rights.includes('read'),
  write: rights.includes('write'),
  delete: rights.includes('delete'),
});
/** Crée un rôle et renvoie son identifiant. */
async function role(name, permissions, isAdmin = false) {
  const { status, body } = await admin('POST', '/roles', { name, admin: isAdmin, permissions });
  assert.equal(status, 201, JSON.stringify(body));
  return body.id;
}
/** Invite une personne, choisit son mot de passe, et renvoie de quoi appeler l'API en son nom. */
async function joinAs(email, ...roles) {
  const { body: invitation } = await admin('POST', '/users', { email, roles });
  const { status, body } = await request('POST', '/admin/invitation/accept', {
    body: { token: invitation.token, password: PASSWORD },
  });
  assert.equal(status, 200, JSON.stringify(body));
  return as(body.token);
}
const as = (token) => (method, path, body) =>
  request(method, `/admin${path}`, { session: token, body });
const statuses = async (...calls) => (await Promise.all(calls)).map((r) => r.status);

test("aucune route de l'administration n'est ouverte à une personne sans rôle", async () => {
  const nobody = await role('Rien', []);
  const call = await joinAs('personne@exemple.fr', nobody);
  // Ouvertes à toute personne connectée, qui n'y trouve que ce que ses droits montrent.
  const open = [
    'POST /admin/login',
    'POST /admin/invitation',
    'POST /admin/invitation/accept',
    'POST /admin/logout',
    'GET /admin/session',
    'PUT /admin/account/password',
    'GET /admin/stats',
    'GET /admin/notifications',
    'GET /admin/apps',
    'GET /admin/alerts',
    'GET /admin/alerts/:alertId',
    'POST /admin/alerts/:alertId/acknowledge',
    'POST /admin/alerts/:alertId/resolve',
    'GET /admin/account/devices',
    'POST /admin/account/devices',
    'DELETE /admin/account/devices/:deviceId',
  ];
  const routes = app
    .getHttpAdapter()
    .getInstance()
    .router.stack.filter((layer) => layer.route?.path.startsWith('/admin'))
    .flatMap(({ route }) =>
      Object.keys(route.methods).map((method) => `${method.toUpperCase()} ${route.path}`),
    );
  assert.ok(routes.length > 25, `${routes.length} routes trouvées`);
  assert.deepEqual(open.filter((route) => !routes.includes(route)), []);

  for (const route of routes.filter((r) => !open.includes(r))) {
    const [method, path] = route.split(' ');
    const url = path.replace(':id', 'app1').replace(/:\w+/g, randomUUID());
    const body = method === 'GET' ? undefined : {};
    assert.equal((await call(method, url.replace('/admin', ''), body)).status, 403, route);
    assert.equal((await request(method, url, { body })).status, 401, route);
  }

  assert.deepEqual((await call('GET', '/apps')).body, []);
  assert.deepEqual((await call('GET', '/stats')).body.apps, []);
  assert.equal((await call('GET', '/stats')).body.totals, null);
  assert.deepEqual((await call('GET', '/notifications')).body.rows, []);
});

test('un rôle limite ce que la personne voit et fait, app par app', async () => {
  const reader = await joinAs('lecture@exemple.fr', await role('Lecture app1', [on('app1', 'read')]));
  assert.partialDeepStrictEqual((await reader('GET', '/session')).body, {
    email: 'lecture@exemple.fr',
    admin: false,
    createApps: false,
  });
  const none = { write: false, delete: false };
  assert.deepEqual((await reader('GET', '/apps')).body, [{ id: 'app1', paused: false, rights: none }]);
  const { body: stats } = await reader('GET', '/stats');
  assert.deepEqual(stats.apps.map((a) => a.id), ['app1']);
  for (const list of [stats.events, stats.causes, stats.users, stats.recent]) {
    assert.ok(list.length > 0);
    assert.ok(list.every((row) => row.app === 'app1'));
  }
  const only1 = (await admin('GET', '/stats?app=app1')).body;
  assert.deepEqual([stats.totals, stats.devices], [only1.totals, only1.devices]);
  const { body: log } = await reader('GET', '/notifications');
  assert.ok(log.rows.length > 0 && log.rows.every((row) => row.app === 'app1'));

  const { body: details } = await reader('GET', '/apps/app1');
  assert.deepEqual(details.rights, none);
  const message = { email: { title: 'x', body: 'y' } };
  const sender = { senderName: '', senderEmail: 'a@b.fr' };
  const refused = await reader('PUT', '/apps/app1/messages/x', message);
  assert.equal(refused.status, 403);
  assert.equal(refused.body.message, 'Vos droits sur l\'app « app1 » ne permettent pas de la modifier.');
  assert.deepEqual(
    await statuses(
      reader('GET', '/apps/app2'),
      reader('GET', '/stats?app=app2'),
      reader('GET', '/notifications?app=app2'),
      reader('PATCH', '/apps/app1', sender),
      reader('POST', '/apps/app1/keys', { name: 'x' }),
      reader('DELETE', '/apps/app1/messages/order.shipped'),
      reader('DELETE', '/apps/app1'),
      reader('POST', '/apps', { id: 'pirate', ...sender }),
    ),
    Array(8).fill(403),
  );

  // Modifier donne aussi le droit de lire, mais pas celui de supprimer.
  const writer = await joinAs('edition@exemple.fr', await role('Édition app1', [on('app1', 'write')]));
  assert.deepEqual((await writer('GET', '/apps/app1')).body.rights, { write: true, delete: false });
  assert.deepEqual(
    await statuses(
      writer('PUT', '/apps/app1/messages/essai.droits', message),
      writer('DELETE', '/apps/app1/messages/essai.droits'),
      writer('PUT', '/apps/app2/messages/essai.droits', message),
      writer('POST', '/apps', { id: 'pirate', ...sender }),
    ),
    [204, 403, 403, 403],
  );

  // Les rôles s'ajoutent, et « toutes les apps » couvre aussi les prochaines.
  const cleaner = await joinAs(
    'menage@exemple.fr',
    await role('Lecture partout', [on(null, 'read')]),
    await role('Ménage app1', [on('app1', 'delete')]),
  );
  await admin('POST', '/apps', { id: 'app-suivante', ...sender });
  assert.deepEqual(
    await statuses(
      cleaner('GET', '/apps/app-suivante'),
      cleaner('DELETE', '/apps/app-suivante'),
      cleaner('DELETE', '/apps/app1/messages/essai.droits'),
      cleaner('PUT', '/apps/app1/messages/essai.droits', message),
    ),
    [200, 403, 204, 403],
  );
  await admin('DELETE', '/apps/app-suivante');

  // Pour ajouter une app, il faut pouvoir modifier toutes les apps, sans être administrateur.
  const chief = await joinAs('chef@exemple.fr', await role('Toutes les apps', [on(null, 'write')]));
  assert.equal((await chief('GET', '/session')).body.createApps, true);
  assert.deepEqual(
    await statuses(chief('POST', '/apps', { id: 'app-du-chef', ...sender }), chief('GET', '/users')),
    [201, 403],
  );
  await admin('DELETE', '/apps/app-du-chef');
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

test("l'invitation sert une fois, et personne d'autre ne connaît le mot de passe", async () => {
  const email = 'nouveau@exemple.fr';
  const reader = await role('Pour les invités', [on('app1', 'read')]);
  const noRole = await admin('POST', '/users', { email, roles: [] });
  assert.deepEqual([noRole.status, noRole.body.message], [400, ['Choisissez au moins un rôle.']]);

  const invited = await admin('POST', '/users', { email: ' Nouveau@Exemple.fr ', roles: [reader] });
  assert.equal(invited.status, 201);
  const { token } = invited.body;
  const { rows } = await db.query('SELECT * FROM invitations WHERE email = $1', [email]);
  assert.ok(!JSON.stringify(rows).includes(token), 'le lien ne doit pas être lisible en base');
  assert.equal((await admin('POST', '/users', { email, roles: [reader] })).status, 409);
  const listed = async () => (await admin('GET', '/users')).body.find((u) => u.email === email);
  assert.partialDeepStrictEqual(await listed(), { active: false, roles: [reader], lastLoginAt: null });

  const accept = (password, link = token) =>
    request('POST', '/admin/invitation/accept', { body: { token: link, password } });
  const whose = (link) => request('POST', '/admin/invitation', { body: { token: link } });
  assert.deepEqual((await whose(token)).body, { email });
  const short = await accept('trop court');
  assert.deepEqual(
    [short.status, short.body.message],
    [400, ['Choisissez un mot de passe de 12 caractères au moins.']],
  );
  // Tant que le mot de passe n'est pas choisi, aucun ne marche.
  const login = (password) => request('POST', '/admin/login', { body: { email, password } });
  assert.equal((await login('')).status, 401);

  // Deux clics au même instant : un seul des deux choisit le mot de passe.
  const both = await Promise.all([accept(PASSWORD), accept('un autre mot de passe')]);
  assert.deepEqual(both.map((r) => r.status).sort(), [200, 404]);
  assert.equal((await whose(token)).status, 404);
  assert.equal((await listed()).active, true);
  assert.equal((await listed()).invitedUntil, null);
  assert.ok((await listed()).lastLoginAt);

  const late = await admin('POST', '/users', { email: 'retard@exemple.fr', roles: [reader] });
  await db.query("UPDATE invitations SET expires_at = now() - interval '1 second'");
  assert.deepEqual(
    [(await whose(late.body.token)).status, (await accept(PASSWORD, late.body.token)).status],
    [404, 404],
  );
});

test("un nouveau lien coupe l'ancien mot de passe et les sessions ouvertes", async () => {
  const email = 'oubli@exemple.fr';
  const call = await joinAs(email, await role('Oubli', [on('app1', 'read')]));
  assert.equal((await call('GET', '/apps')).status, 200);
  const { body } = await admin('POST', `/users/${email}/reset`);
  assert.equal((await call('GET', '/apps')).status, 401);
  const login = (password) => request('POST', '/admin/login', { body: { email, password } });
  assert.equal((await login(PASSWORD)).status, 401);

  const password = 'encore un autre mot de passe';
  await request('POST', '/admin/invitation/accept', { body: { token: body.token, password } });
  assert.equal((await login(password)).status, 200);
  assert.equal((await admin('POST', '/users/inconnu@exemple.fr/reset')).status, 404);
  assert.equal((await admin('POST', '/users/moi@exemple.fr/reset')).status, 409);
});

test('changer son mot de passe déconnecte les autres appareils, pas celui-ci', async () => {
  const email = 'mobile@exemple.fr';
  const here = await joinAs(email, await role('Mobile', [on('app1', 'read')]));
  const login = (password) => request('POST', '/admin/login', { body: { email, password } });
  const there = as((await login(PASSWORD)).body.token);

  const change = (current, password) => here('PUT', '/account/password', { current, password });
  const wrong = await change('pas le bon', 'le nouveau mot de passe');
  assert.deepEqual([wrong.status, wrong.body.message], [400, "Le mot de passe actuel n'est pas le bon."]);
  assert.equal((await there('GET', '/session')).status, 200);
  assert.equal((await change(PASSWORD, 'court')).status, 400);
  assert.equal((await change(PASSWORD, 'le nouveau mot de passe')).status, 204);
  assert.deepEqual(await statuses(here('GET', '/session'), there('GET', '/session')), [200, 401]);
  assert.deepEqual(
    await statuses(login(PASSWORD), login('le nouveau mot de passe')),
    [401, 200],
  );
});

test('un droit retiré cesse aussitôt, et les rôles se corrigent', async () => {
  const id = await role('Temporaire', [on('app1', 'read')]);
  const call = await joinAs('stagiaire@exemple.fr', id);
  assert.equal((await call('GET', '/apps/app1')).status, 200);

  const update = (name, permissions) =>
    admin('PUT', `/roles/${id}`, { name, admin: false, permissions });
  // Une app en double ou inconnue ne gêne pas : les droits se cumulent, l'inconnue est ignorée.
  const messy = [on('app2', 'read'), on('app2', 'write'), on('disparue', 'read'), on('app1')];
  assert.equal((await update(' Temporaire bis ', messy)).status, 204);
  const { body: roles } = await admin('GET', '/roles');
  assert.deepEqual(roles.find((r) => r.id === id), {
    id,
    name: 'Temporaire bis',
    admin: false,
    permissions: [on('app2', 'read', 'write')],
    users: ['stagiaire@exemple.fr'],
  });
  assert.deepEqual(await statuses(call('GET', '/apps/app1'), call('GET', '/apps/app2')), [403, 200]);

  const other = await role('Pris', [on('app1', 'read')]);
  assert.equal((await update('PRIS', [])).status, 409);
  assert.equal((await update(' ', [])).status, 400);
  assert.equal((await admin('DELETE', `/roles/${id}`)).status, 204);
  assert.deepEqual((await call('GET', '/apps')).body, []);
  assert.equal((await admin('DELETE', `/roles/${id}`)).status, 404);

  const give = (email, roles) => admin('PUT', `/users/${email}/roles`, { roles });
  assert.equal((await give('stagiaire@exemple.fr', [other])).status, 204);
  assert.deepEqual((await call('GET', '/apps')).body.map((a) => a.id), ['app1']);
  assert.equal((await give('stagiaire@exemple.fr', [])).status, 204);
  assert.deepEqual((await call('GET', '/apps')).body, []);
  assert.equal((await give('inconnu@exemple.fr', [other])).status, 404);

  await admin('DELETE', '/users/stagiaire@exemple.fr');
  assert.equal((await call('GET', '/apps')).status, 401);
});

test('il reste toujours un administrateur', async () => {
  const { body: roles } = await admin('GET', '/roles');
  const administrator = roles.find((r) => r.admin);
  const simple = await role('Simple', [on('app1', 'read')]);
  const lose = (call, email) => [
    call('PUT', `/users/${email}/roles`, { roles: [simple] }),
    call('DELETE', `/users/${email}`),
    call('DELETE', `/roles/${administrator.id}`),
    call('PUT', `/roles/${administrator.id}`, { name: 'Déchu', admin: false, permissions: [] }),
  ];
  assert.deepEqual(await statuses(...lose(admin, 'moi@exemple.fr')), [409, 409, 409, 409]);
  assert.equal((await admin('GET', '/users')).status, 200);

  // Deux administrateurs se retirent l'un l'autre au même instant : l'un des deux reste.
  const pair = ['duo1@exemple.fr', 'duo2@exemple.fr'];
  const calls = [await joinAs(pair[0], administrator.id), await joinAs(pair[1], administrator.id)];
  const results = await statuses(
    calls[0]('DELETE', `/users/${pair[1]}`),
    calls[1]('DELETE', `/users/${pair[0]}`),
  );
  assert.equal(results.filter((status) => status === 204).length, 1, results.join(' '));
  const left = (await admin('GET', '/users')).body.filter((u) => pair.includes(u.email));
  assert.equal(left.length, 1);
});

test("l'historique dit qui a fait quoi, même après la suppression", async () => {
  const sender = { senderName: 'Éphémère', senderEmail: 'a@b.fr' };
  const { body: created } = await admin('POST', '/apps', { id: 'ephemere', ...sender });
  await admin('PATCH', '/apps/ephemere', sender);
  const { body: app } = await admin('GET', '/apps/ephemere');
  await admin('DELETE', `/apps/ephemere/keys/${app.keys[0].id}`);
  await admin('DELETE', `/apps/ephemere/keys/${app.keys[0].id}`); // déjà fait : rien à noter
  await admin('DELETE', '/apps/ephemere');

  const { body } = await admin('GET', '/history?app=ephemere');
  assert.deepEqual(
    body.rows.map(({ email, action, app, target }) => ({ email, action, app, target })),
    [
      { action: 'app.delete', target: null },
      { action: 'key.revoke', target: 'Première clé' },
      { action: 'app.sender', target: 'Éphémère <a@b.fr>' },
      { action: 'app.create', target: null },
    ].map((entry) => ({ email: 'moi@exemple.fr', app: 'ephemere', ...entry })),
  );
  assert.ok(!JSON.stringify((await admin('GET', '/history')).body).includes(created.key));

  const first = (await admin('GET', '/history')).body;
  assert.equal(first.rows.length, 50);
  const second = (await admin('GET', `/history?before=${first.next}`)).body;
  assert.ok(BigInt(second.rows[0].id) < BigInt(first.rows.at(-1).id));
  const mine = (await admin('GET', '/history?email=mobile@exemple.fr')).body.rows;
  assert.deepEqual(mine.map((h) => h.action), ['account.password']);
  const roles = (await admin('GET', '/history')).body.rows.filter((h) => h.action.startsWith('role'));
  assert.ok(roles.some((h) => h.detail === 'app1 : lire'));
});

// --- Alertes ----------------------------------------------------------------------------

/** Un navigateur abonné aux push : ses clés, et de quoi lire ce qu'il reçoit. */
const browsers = new Map();
function browser(path) {
  const ecdh = createECDH('prime256v1');
  const p256dh = ecdh.generateKeys();
  const auth = randomBytes(16);
  const endpoint = `https://fcm.googleapis.com/fcm/send/${path}`;
  browsers.set(endpoint, { ecdh, p256dh, auth, received: [] });
  return {
    subscription: { endpoint, p256dh: p256dh.toString('base64url'), auth: auth.toString('base64url') },
    received: browsers.get(endpoint).received,
  };
}

/** Le service de push du navigateur. Déchiffre comme lui, d'après la RFC 8291. */
async function pushService(url, { headers, body, redirect }) {
  assert.equal(redirect, 'manual', "suivre une redirection sortirait des adresses permises");
  const path = String(url).split('/').at(-1);
  if (path.startsWith('parti')) return new Response('', { status: 410 });
  if (path.startsWith('panne')) return new Response('indisponible', { status: 503 });
  assert.match(headers.Authorization, /^vapid t=[\w-]+\.[\w-]+\.[\w-]+, k=[\w-]+$/);
  const { ecdh, p256dh, auth, received } = browsers.get(String(url));
  const bytes = Buffer.from(body);
  const salt = bytes.subarray(0, 16);
  const sender = bytes.subarray(21, 21 + bytes[20]);
  const sealed = bytes.subarray(21 + bytes[20]);
  const derive = (key, salt, info, length) =>
    Buffer.from(hkdfSync('sha256', key, salt, Buffer.concat(info), length));
  const secret = derive(ecdh.computeSecret(sender), auth, [Buffer.from('WebPush: info\0'), p256dh, sender], 32);
  const key = derive(secret, salt, [Buffer.from('Content-Encoding: aes128gcm\0')], 16);
  const nonce = derive(secret, salt, [Buffer.from('Content-Encoding: nonce\0')], 12);
  const decipher = createDecipheriv('aes-128-gcm', key, nonce).setAuthTag(sealed.subarray(-16));
  const clear = Buffer.concat([decipher.update(sealed.subarray(0, -16)), decipher.final()]);
  received.push(JSON.parse(clear.subarray(0, clear.lastIndexOf(2)).toString()));
  return new Response('', { status: 201 });
}

const report = (appId, body) => request('POST', '/alerts', { key: keys[appId], body });
const openAlerts = async (call = admin) => (await call('GET', '/alerts')).body.rows;
const clearAlerts = () => db.query('DELETE FROM alerts');
const alertMails = (to) =>
  mailsTo(to).filter((m) => m.categories[0] === 'alertes').map((m) => m.subject);
/** Laisse passer deux tours complets, pour vérifier que rien ne part. */
const settle = async () => {
  for (let i = 0; i < 2; i++) {
    await sleep(100);
    await services.dispatcher.run();
  }
};
const rule = (more) => ({
  name: 'Règle',
  active: true,
  level: 'warn',
  everywhere: true,
  service: false,
  apps: [],
  afterMinutes: 0,
  repeatMinutes: null,
  roles: [],
  users: [],
  byEmail: false,
  byPush: false,
  channels: [],
  ...more,
});
async function addRule(more) {
  const { status, body } = await admin('POST', '/alerting/rules', rule(more));
  assert.equal(status, 201, JSON.stringify(body));
  return body.id;
}
const removeRules = async () => {
  for (const { id } of (await admin('GET', '/alerting')).body.rules) {
    assert.equal((await admin('DELETE', `/alerting/rules/${id}`)).status, 204);
  }
};

test("une app signale un problème, et ses répétitions n'en font qu'une alerte", async () => {
  await clearAlerts();
  const problem = { level: 'warn', key: 'paiement', title: 'Paiement lent', detail: '4 s' };
  assert.equal((await report('app1', problem)).status, 202);
  await report('app1', { ...problem, level: 'error', title: 'Paiement en panne' });
  await report('app1', { ...problem, title: 'Paiement encore lent' });
  await report('app2', problem); // la même clé, mais une autre app

  const alerts = await openAlerts();
  assert.deepEqual(
    alerts.map(({ app, level, title, count }) => [app, level, title, count]),
    [
      ['app1', 'error', 'Paiement encore lent', 3], // le plus haut niveau atteint
      ['app2', 'warn', 'Paiement lent', 1],
    ],
  );
  const settle = (appId, key) => request('POST', '/alerts/resolve', { key: keys[appId], body: { key } });
  assert.equal((await settle('app2', 'paiement')).status, 204);
  assert.equal((await settle('app2', 'inconnue')).status, 204);
  assert.deepEqual((await openAlerts()).map((a) => a.app), ['app1']);
  await report('app2', problem);
  const ids = (await admin('GET', '/alerts?state=resolved')).body.rows.map((a) => a.id);
  assert.ok(!(await openAlerts()).some((a) => ids.includes(a.id)), 'un nouveau problème, une nouvelle alerte');

  // Une app ne remplace pas une alerte du service en reprenant sa clé.
  await db.query(`INSERT INTO alerts (app_id, key, reported, level, title, detail)
    VALUES ('app1', 'limit', false, 'critical', 'Envois suspendus', '')`);
  await report('app1', { level: 'log', key: 'limit', title: 'Tout va bien' });
  await settle('app1', 'limit');
  const [kept] = (await openAlerts()).filter((a) => a.key === 'limit');
  assert.deepEqual([kept.title, kept.reported], ['Envois suspendus', false]);

  for (const [body, message] of [
    [{ title: 'x' }, 'level vaut log, warn, error, critical'],
    [{ level: 'error', title: ' ' }, 'title est vide'],
    [{ level: 'fatal', title: 'x' }, 'level vaut log, warn, error, critical'],
  ]) {
    const refused = await report('app1', body);
    assert.deepEqual([refused.status, refused.body.message], [400, [message]]);
  }
  assert.equal((await request('POST', '/alerts', { key: 'faux', body: problem })).status, 401);
});

test("une app qui signale tout et n'importe quoi ne noie pas les autres alertes", async () => {
  await clearAlerts();
  for (let i = 0; i < 105; i++) await report('app1', { level: 'warn', title: `Commande ${i} ratée` });
  await report('app1', { level: 'error', title: 'Commande 3 ratée' }); // déjà ouverte
  const alerts = await openAlerts();
  assert.equal(alerts.length, 101);
  const rest = alerts.find((a) => a.key === 'trop-d-alertes');
  assert.equal(rest.count, 5);
  assert.match(rest.detail, /La dernière : Commande 104 ratée/);
  assert.equal(alerts[0].title, 'Commande 3 ratée');
});

test("chacun voit les alertes des apps qu'il peut lire, et les traite s'il peut les modifier", async () => {
  await clearAlerts();
  await report('app1', { level: 'error', title: 'Dans app1' });
  await report('app2', { level: 'log', title: 'Dans app2' });
  await db.query(`INSERT INTO alerts (key, reported, level, title, detail)
    VALUES ('redis', false, 'critical', 'Redis ne répond pas', '')`);

  const reader = await joinAs('veilleur@exemple.fr', await role('Veille app1', [on('app1', 'read')]));
  const writer = await joinAs('agent@exemple.fr', await role('Agent app1', [on('app1', 'write')]));
  const everywhere = await joinAs('tout@exemple.fr', await role('Tout voir', [on(null, 'read')]));
  const titles = async (call) => (await openAlerts(call)).map((a) => a.title);
  assert.deepEqual(await titles(reader), ['Dans app1']);
  assert.deepEqual(await titles(everywhere), ['Redis ne répond pas', 'Dans app1', 'Dans app2']);
  const waiting = async (call) => (await call('GET', '/session')).body.waitingAlerts;
  assert.equal(await waiting(everywhere), 2); // une simple info n'attend personne
  assert.equal(await waiting(reader), 1);

  const [redis, mine, other] = await openAlerts();
  assert.deepEqual((await openAlerts(reader)).map((a) => a.canChange), [false]);
  assert.deepEqual((await openAlerts(writer)).map((a) => a.canChange), [true]);
  const act = (call, alert, action) => call('POST', `/alerts/${alert.id}/${action}`);
  assert.deepEqual(
    await statuses(
      reader('GET', `/alerts/${mine.id}`),
      reader('GET', `/alerts/${other.id}`),
      writer('GET', `/alerts/${redis.id}`),
      act(reader, mine, 'acknowledge'),
      act(everywhere, redis, 'resolve'),
      act(writer, other, 'resolve'),
      act(writer, mine, 'acknowledge'),
    ),
    [200, 404, 404, 403, 403, 404, 204],
  );
  assert.equal((await openAlerts(reader))[0].acknowledgedBy, 'agent@exemple.fr');
  assert.equal(await waiting(reader), 0);

  // Plus grave que ce qui avait été pris en charge : quelqu'un doit la reprendre.
  await report('app1', { level: 'critical', title: 'Dans app1' });
  assert.equal((await openAlerts(reader))[0].acknowledgedBy, null);
  assert.equal((await act(writer, mine, 'resolve')).status, 204);
  assert.deepEqual(await titles(reader), []);
  const [done] = (await reader('GET', '/alerts?state=resolved&app=app1')).body.rows;
  assert.deepEqual([done.title, done.resolvedBy], ['Dans app1', 'agent@exemple.fr']);
});

test('une alerte prévient les bonnes personnes, une seule fois, puis dit quand c’est fini', async () => {
  await clearAlerts();
  const { body: before } = await admin('GET', '/alerting');
  assert.deepEqual(
    before.rules.map(({ name, level, everywhere, byEmail }) => ({ name, level, everywhere, byEmail })),
    [{ name: 'Erreurs, pour les administrateurs', level: 'error', everywhere: true, byEmail: true }],
  );

  // Sans expéditeur, aucun email d'alerte ne part.
  await report('app1', { level: 'error', title: 'Trop tôt' });
  await settle();
  assert.deepEqual(alertMails('moi@exemple.fr'), []);
  await clearAlerts();
  const settings = { senderName: 'Alertes', senderEmail: 'alertes@exemple.fr', dashboardUrl: 'https://notif.exemple.fr/' };
  assert.equal((await admin('PUT', '/alerting/settings', settings)).status, 204);

  const support = await role('Support', [on('app1', 'read')]);
  await joinAs('support@exemple.fr', support);
  await joinAs('ailleurs@exemple.fr', await role('Ailleurs', [on('app2', 'read')]));
  await addRule({
    name: 'Support app1',
    everywhere: false,
    apps: ['app1', 'app2'],
    roles: [support],
    users: ['support@exemple.fr', 'ailleurs@exemple.fr'], // déjà visée par son rôle
    byEmail: true,
  });

  await report('app1', { level: 'warn', key: 'stock', title: 'Stock bas', detail: '3 <restants>' });
  const [mail] = await eventually(() => {
    const found = mailsTo('support@exemple.fr');
    return found.length && found;
  }, "l'email du support");
  assert.equal(mail.subject, '[Avertissement] app1 : Stock bas');
  assert.deepEqual(mail.from, { email: 'alertes@exemple.fr', name: 'Alertes' });
  assert.deepEqual(mail.content.map((c) => c.type), ['text/plain', 'text/html']);
  assert.match(mail.content[1].value, /3 &lt;restants&gt;/);
  const [alert] = await openAlerts();
  assert.match(mail.content[1].value, new RegExp(`https://notif.exemple.fr/alerts/${alert.id}`));

  await report('app1', { level: 'warn', key: 'stock', title: 'Stock bas' });
  await settle();
  assert.equal(alertMails('support@exemple.fr').length, 1, 'une répétition ne dérange pas');
  // Elle n'a pas le droit de lire app1 : la règle ne le lui montre pas.
  assert.deepEqual(alertMails('ailleurs@exemple.fr'), []);
  assert.deepEqual(alertMails('moi@exemple.fr'), [], 'un avertissement est sous le seuil des administrateurs');

  await report('app1', { level: 'critical', key: 'stock', title: 'Stock vide' });
  await eventually(() => alertMails('moi@exemple.fr').length, "l'email des administrateurs");
  await eventually(() => alertMails('support@exemple.fr').length === 2, "l'aggravation");
  assert.deepEqual(alertMails('moi@exemple.fr'), ['[Critique] app1 : Stock vide']);
  assert.equal(alertMails('support@exemple.fr')[1], '[Aggravée, critique] app1 : Stock vide');

  await admin('POST', `/alerts/${alert.id}/resolve`);
  await eventually(() => alertMails('support@exemple.fr').length === 3, 'la fin');
  assert.equal(alertMails('support@exemple.fr')[2], '[Résolue] app1 : Stock vide');
  await settle();
  assert.equal(alertMails('moi@exemple.fr').length, 1, 'qui ferme une alerte le sait déjà');

  const { body: details } = await admin('GET', `/alerts/${alert.id}`);
  const known = ['moi@exemple.fr', 'support@exemple.fr', 'ailleurs@exemple.fr'];
  assert.deepEqual(
    details.deliveries
      .filter((d) => known.includes(d.target))
      .map((d) => [d.kind, d.via, d.target, Boolean(d.sentAt)])
      .sort(),
    [
      ['opened', 'email', 'moi@exemple.fr', true],
      ['opened', 'email', 'support@exemple.fr', true],
      ['raised', 'email', 'support@exemple.fr', true],
      ['resolved', 'email', 'support@exemple.fr', true],
    ],
  );
});

test("une personne dont l'accès est retiré n'apprend plus rien", async () => {
  await clearAlerts();
  await removeRules();
  const support = await role('Support de passage', [on('app1', 'read')]);
  await joinAs('passage@exemple.fr', support);
  await addRule({ name: 'Passage', roles: [support], users: ['moi@exemple.fr'], byEmail: true });
  const start = alertMails('moi@exemple.fr').length;
  await report('app1', { level: 'error', key: 'court', title: 'Souci court' });
  await eventually(() => alertMails('passage@exemple.fr').length, "l'email");
  assert.equal((await admin('DELETE', '/users/passage@exemple.fr')).status, 204);
  await request('POST', '/alerts/resolve', { key: keys.app1, body: { key: 'court' } });
  await eventually(() => alertMails('moi@exemple.fr').length === start + 2, 'la fin, pour qui reste');
  await settle();
  assert.equal(alertMails('passage@exemple.fr').length, 1);
});

test("une règle peut attendre, puis relancer tant que personne ne s'en occupe", async () => {
  await clearAlerts();
  await removeRules();
  await addRule({ name: 'Astreinte', afterMinutes: 15, repeatMinutes: 30, users: ['moi@exemple.fr'], byEmail: true });
  const start = alertMails('moi@exemple.fr').length;
  const sent = () => alertMails('moi@exemple.fr').slice(start);

  await report('app1', { level: 'error', title: 'Import en panne' });
  await settle();
  assert.deepEqual(sent(), []);
  await db.query("UPDATE alerts SET opened_at = now() - interval '16 minutes'");
  await settle();
  assert.deepEqual(sent(), ['[Erreur] app1 : Import en panne']);

  const later = (minutes) =>
    db.query('UPDATE alert_notices SET sent_at = sent_at - make_interval(mins => $1)', [minutes]);
  await later(29);
  await settle();
  assert.equal(sent().length, 1);
  await later(1);
  await settle();
  await later(30);
  await settle();
  assert.deepEqual(sent().slice(1), Array(2).fill('[Toujours en cours, erreur] app1 : Import en panne'));

  const [alert] = await openAlerts();
  await admin('POST', `/alerts/${alert.id}/acknowledge`);
  await later(60);
  await settle();
  assert.equal(sent().length, 3, "quelqu'un s'en occupe : plus de relance");

  // Prise en charge avant la fin du délai : la règle n'a plus à prévenir.
  await clearAlerts();
  await report('app1', { level: 'error', title: 'Vite réglé' });
  await admin('POST', `/alerts/${(await openAlerts())[0].id}/acknowledge`);
  await db.query("UPDATE alerts SET opened_at = now() - interval '1 hour'");
  await settle();
  assert.equal(sent().length, 3);
});

test('Teams, Slack et les autres outils reçoivent leur format, et leur adresse reste secrète', async () => {
  await clearAlerts();
  await removeRules();
  const add = async (name, kind, path) =>
    (await admin('POST', '/alerting/channels', { name, kind, url: worldUrl(path) })).body.id;
  const channels = [
    await add('Astreinte', 'teams', '/teams/secret-1'),
    await add('Dev', 'slack', '/slack/secret-2'),
    await add('Suivi', 'webhook', '/outil/secret-3'),
    await add('En panne', 'slack', '/panne/secret-4'),
  ];
  const everything = JSON.stringify((await admin('GET', '/alerting')).body);
  const { rows: stored } = await db.query('SELECT * FROM alert_channels');
  assert.ok(!/secret-\d/.test(everything), "l'adresse ne ressort pas de l'API");
  assert.ok(!stored.some((c) => c.url.includes('secret')), "l'adresse est chiffrée en base");
  assert.equal(stored[0].host, `127.0.0.1:${world.address().port}`);

  assert.equal((await admin('POST', `/alerting/channels/${channels[0]}/test`)).status, 204);
  assert.match(JSON.stringify(callsTo('/teams/secret-1')), /Ceci est un essai/);
  const failed = await admin('POST', `/alerting/channels/${channels[3]}/test`);
  assert.equal(failed.status, 400);
  assert.match(failed.body.message, /^L'essai n'est pas parti : 127\.0\.0\.1:\d+ a répondu 500 réponse du salon\.$/);

  await addRule({ name: 'Partout', channels });
  await report('app1', { level: 'error', title: 'Panne A' });
  await report('app2', { level: 'critical', title: 'Panne B' });
  await eventually(() => callsTo('/outil/secret-3').length, 'le webhook');
  await eventually(() => callsTo('/teams/secret-1').length === 2 && callsTo('/slack/secret-2').length, 'les salons');

  // Deux alertes au même instant ne font qu'un message.
  assert.deepEqual(callsTo('/outil/secret-3')[0].alerts.map((a) => a.title), ['Panne B', 'Panne A']);
  assert.equal(callsTo('/slack/secret-2').length, 1);
  assert.match(callsTo('/slack/secret-2')[0].text, /^\*Critique, app2\*\n<https:\/\/notif\.exemple\.fr\/alerts\//);
  const card = callsTo('/teams/secret-1')[1].attachments[0].content;
  assert.deepEqual([card.type, card.body.length], ['AdaptiveCard', 2]);

  // Le salon en panne n'empêche pas les autres. Il sera réessayé, et l'erreur se voit.
  const [critical] = await openAlerts();
  const { body } = await eventually(async () => {
    const alert = await admin('GET', `/alerts/${critical.id}`);
    return alert.body.deliveries.some((d) => d.error) && alert;
  }, "l'erreur du salon en panne");
  const broken = body.deliveries.find((d) => d.target === 'En panne');
  assert.match(broken.error, /a répondu 500/);
  assert.equal(broken.sentAt, null);
  const before = callsTo('/panne/secret-4').length;
  await settle();
  assert.equal(callsTo('/panne/secret-4').length, before, 'pas avant 30 secondes');
  await db.query('UPDATE alert_deliveries SET due_at = now() WHERE sent_at IS NULL');
  await settle();
  assert.equal(callsTo('/panne/secret-4').length, before + 1);
  const listed = (await admin('GET', '/alerting')).body.channels;
  assert.match(listed.find((c) => c.name === 'En panne').lastError, /500/);
  assert.equal(listed.find((c) => c.name === 'Dev').lastError, null);

  const wrong = await admin('POST', '/alerting/channels', { name: 'x', kind: 'teams', url: 'ftp://x' });
  assert.deepEqual(
    [wrong.status, wrong.body.message],
    [400, ["Cette adresse n'est pas valide. Elle commence par https://."]],
  );
  for (const id of channels) await admin('DELETE', `/alerting/channels/${id}`);
});

test("les alertes arrivent par push dans le navigateur, sans passer par Firebase", async () => {
  await clearAlerts();
  await removeRules();
  const { body: empty } = await admin('GET', '/account/devices');
  assert.match(empty.publicKey, /^[\w-]{87}$/);
  assert.deepEqual(empty.devices, []);
  assert.equal((await admin('GET', '/account/devices')).body.publicKey, empty.publicKey);
  const { rows } = await db.query('SELECT push_private_key FROM settings');
  assert.ok(rows[0].push_private_key.length > 32, 'la clé privée est chiffrée');

  const laptop = browser('portable');
  const add = (name, subscription) => admin('POST', '/account/devices', { name, ...subscription });
  const created = await add('Chrome sur Mac', laptop.subscription);
  assert.equal(created.status, 201);
  const { body: listed } = await admin('GET', '/account/devices');
  assert.deepEqual(listed.devices.map(({ id, name }) => [id, name]), [[created.body.id, 'Chrome sur Mac']]);
  assert.deepEqual(laptop.received, [
    { title: 'Alertes activées', body: 'Les alertes arriveront ici.', tag: 'bienvenue', path: '/alerts' },
  ]);

  // L'adresse vient du navigateur : elle ne doit pas faire appeler n'importe quoi par l'API.
  for (const endpoint of ['http://169.254.169.254/latest', 'https://interne.exemple.fr/x', 'https://evil-googleapis.com/x']) {
    const refused = await add('x', { ...laptop.subscription, endpoint });
    assert.deepEqual(
      [refused.status, refused.body.message],
      [400, 'Le service de push de ce navigateur est inconnu.'],
    );
  }
  const down = await add('x', browser('panne').subscription);
  assert.equal(down.body.message, "Le push d'essai n'est pas parti : fcm.googleapis.com a répondu 503 indisponible.");

  await addRule({ name: 'Push', users: ['moi@exemple.fr'], byPush: true });
  await report('app1', { level: 'critical', title: 'Panne du site', detail: 'Erreur 500' });
  await eventually(() => laptop.received.length === 2, 'le push');
  const [alert] = await openAlerts();
  assert.deepEqual(laptop.received[1], {
    title: 'Critique, app1',
    body: 'Panne du site\nErreur 500',
    tag: alert.id,
    path: `/alerts/${alert.id}`,
  });

  // Un navigateur désabonné est oublié, sans empêcher les autres de recevoir.
  const { rows: added } = await db.query(
    `INSERT INTO alert_devices (email, name, endpoint, p256dh, auth)
     SELECT email, 'Ancien', 'https://fcm.googleapis.com/fcm/send/parti', p256dh, auth FROM alert_devices
     RETURNING id`,
  );
  await report('app2', { level: 'critical', title: 'Autre panne' });
  await eventually(() => laptop.received.length === 3, 'le push suivant');
  const devices = async () => (await admin('GET', '/account/devices')).body.devices;
  await eventually(async () => (await devices()).every((d) => d.id !== added[0].id), "l'oubli");

  const [mine] = await devices();
  const someone = await joinAs('curieuse@exemple.fr', await role('Curieuse', [on('app1', 'read')]));
  await someone('DELETE', `/account/devices/${mine.id}`);
  assert.equal((await devices()).length, 1, "on ne retire que ses propres navigateurs");
  await admin('DELETE', `/account/devices/${mine.id}`);
  assert.deepEqual(await devices(), []);
});

test('une règle qui ne préviendrait personne est refusée, avec une explication', async () => {
  const refuse = async (more, message) => {
    const { status, body } = await admin('POST', '/alerting/rules', rule(more));
    assert.deepEqual([status, [body.message].flat()], [400, [message]]);
  };
  const me = { users: ['moi@exemple.fr'], byEmail: true };
  await refuse({ ...me, name: ' ' }, 'Donnez un nom à la règle.');
  await refuse({ ...me, everywhere: false }, 'Choisissez les apps que cette règle surveille.');
  await refuse({}, 'Choisissez qui prévenir : des personnes, ou un salon.');
  await refuse({ ...me, byEmail: false }, 'Choisissez comment prévenir ces personnes : email ou push.');
  assert.equal((await admin('POST', '/alerting/rules', rule({ ...me, afterMinutes: 7 }))).status, 400);

  await removeRules();
  const id = await addRule({ ...me, name: 'Première version' });
  // Une personne partie ou une app supprimée entre-temps est simplement ignorée.
  const next = { ...me, name: 'Seconde version', everywhere: false, service: true, apps: ['app2', 'disparue'] };
  assert.equal((await admin('PUT', `/alerting/rules/${id}`, rule({ ...next, repeatMinutes: 60 }))).status, 204);
  const [saved] = (await admin('GET', '/alerting')).body.rules;
  assert.deepEqual(saved, { id, ...rule({ ...next, apps: ['app2'], repeatMinutes: 60 }) });
  assert.equal((await admin('PUT', `/alerting/rules/${randomUUID()}`, rule(me))).status, 404);
  assert.equal((await admin('DELETE', `/alerting/rules/${randomUUID()}`)).status, 404);

  // L'essai par email ne va qu'à la personne qui le demande.
  const start = alertMails('moi@exemple.fr').length;
  assert.equal((await admin('POST', '/alerting/settings/test')).status, 204);
  assert.deepEqual(alertMails('moi@exemple.fr').slice(start), ['[Info] Service de notifications : Ceci est un essai']);
});

/** Des envois passés, écrits directement en base. */
const past = (appId, status, count, { channel = 'email', minutes = 1, ...more } = {}) =>
  db.query(
    `INSERT INTO notifications (app_id, user_id, event, channel, idempotency_key, title, body, status,
       error, created_at, sent_at, delivered_at, rejected_at, complained_at)
     SELECT $1, 'u' || n, 'e', $2, gen_random_uuid(), '', '', $3, $4, at,
       CASE WHEN $3 = 'sent' THEN at END, CASE WHEN $6 = 'delivered' THEN at END,
       CASE WHEN $6 = 'rejected' THEN at END, CASE WHEN $7 THEN at END
     FROM (SELECT n, now() - make_interval(secs => $5 * 60 + n) AS at FROM generate_series(1, $8) n) t`,
    [appId, channel, status, more.error ?? null, minutes, more.fate ?? null, more.complained ?? false, count],
  );
const problems = async () =>
  (await openAlerts()).map(({ app, key, level }) => [app, key, level]);

test('le service repère lui-même les pannes, puis constate leur fin', async () => {
  await clearAlerts();
  await removeRules();
  await db.query("UPDATE notifications SET created_at = created_at - interval '2 days', sent_at = sent_at - interval '2 days'");
  const { check } = services.watcher;
  const watch = check.bind(services.watcher);
  await watch();
  assert.deepEqual(await problems(), []);

  // Quatre échecs de suite peuvent venir de quatre mauvaises adresses, cinq non.
  await past('app1', 'failed', 4, { error: 'SendGrid 400 : x' });
  await watch();
  assert.deepEqual(await problems(), []);
  await past('app1', 'failed', 1, { error: 'SendGrid 400 : x' });
  await past('app2', 'sent', 40, { channel: 'push' });
  await past('app2', 'failed', 6, { channel: 'push', minutes: 5, error: 'détail (messaging/invalid-argument)' });
  await watch();
  assert.deepEqual(await problems(), [
    ['app1', 'failures:email', 'critical'],
    ['app2', 'failures:push', 'error'],
  ]);
  const [dead, rate] = await openAlerts();
  assert.equal(dead.title, 'Plus aucun email ne part');
  assert.equal(dead.detail, 'Les 5 derniers ont échoué. Cause : SendGrid 400 : x');
  assert.match(rate.detail, /^6 échecs sur 46 envois en 15 minutes\. Cause la plus fréquente : détail/);
  await watch();
  assert.equal((await openAlerts())[0].count, 1, 'revoir le même problème ne le compte pas deux fois');

  // Dix minutes sans le revoir, et l'alerte se ferme. Pas avant, pour ne pas clignoter.
  await db.query("UPDATE notifications SET created_at = created_at - interval '20 minutes' WHERE app_id = 'app1'");
  await past('app1', 'sent', 1, { minutes: 0 });
  await db.query("UPDATE alerts SET last_at = now() - interval '9 minutes' WHERE app_id = 'app1'");
  await watch();
  assert.equal((await problems()).length, 2);
  await db.query("UPDATE alerts SET last_at = now() - interval '11 minutes' WHERE app_id = 'app1'");
  await watch();
  assert.deepEqual(await problems(), [['app2', 'failures:push', 'error']]);
  const [closed] = (await admin('GET', '/alerts?state=resolved')).body.rows;
  assert.deepEqual([closed.key, closed.resolvedBy], ['failures:email', null]);
});

test('un réglage refusé alerte dès le premier message, et se ferme quand un autre part', async () => {
  await clearAlerts();
  await db.query("DELETE FROM notifications WHERE created_at > now() - interval '1 day'");
  await send('app1', { userId: 'refus1', email: 'refuse-alerte@exemple.fr' });
  await settled('refus1');
  await eventually(async () => (await problems()).length, "l'alerte");
  assert.deepEqual(await problems(), [['app1', 'refused:email', 'error']]);
  const [alert] = await openAlerts();
  assert.match(alert.detail, /Unverified sender \(from\)\. Vérifiez l'adresse de l'expéditeur/);

  await services.watcher.check();
  assert.equal((await problems()).length, 1, 'rien ne prouve encore que ce soit réglé');
  // L'échec en série a la même cause : une seule alerte suffit.
  await past('app1', 'failed', 5, { error: 'SendGrid 403 : Unverified sender (from)' });
  await services.watcher.check();
  assert.deepEqual(await problems(), [['app1', 'refused:email', 'error']]);

  await send('app1', { userId: 'repart1', email: 'repart@exemple.fr' });
  await settled('repart1');
  await services.watcher.check();
  assert.ok(!(await problems()).some(([, key]) => key === 'refused:email'));
});

test('la file arrêtée, les rejets et les plaintes se voient aussi', async () => {
  await clearAlerts();
  await db.query("DELETE FROM notifications WHERE created_at > now() - interval '1 day'");
  await past('app1', 'queued', 3, { minutes: 6 });
  await services.watcher.check();
  assert.deepEqual(await problems(), [[null, 'waiting', 'critical']]);
  assert.match((await openAlerts())[0].detail, /^3 messages attendent, le plus ancien depuis 6 minutes\. Rien n'est parti/);

  // Des messages partent encore : c'est un retard, pas un arrêt.
  await clearAlerts();
  await past('app2', 'sent', 1);
  await services.watcher.check();
  assert.deepEqual(await problems(), []);
  await past('app1', 'queued', 1, { minutes: 20 });
  await services.watcher.check();
  assert.deepEqual(await problems(), [[null, 'waiting', 'warn']]);

  await db.query("DELETE FROM notifications WHERE created_at > now() - interval '1 day'");
  await clearAlerts();
  await past('app1', 'sent', 180, { fate: 'delivered', minutes: 60 });
  await past('app1', 'sent', 12, { fate: 'rejected', minutes: 60 });
  await past('app2', 'sent', 50, { fate: 'delivered', minutes: 60 });
  await past('app2', 'sent', 3, { fate: 'delivered', complained: true, minutes: 60 });
  await services.watcher.check();
  assert.deepEqual((await problems()).sort(), [['app1', 'bounces', 'warn'], ['app2', 'complaints', 'warn']]);
  const bounces = (await openAlerts()).find((a) => a.key === 'bounces');
  assert.match(bounces.detail, /^12 sur 192 en 24 heures \(6,3 %\)/);
  await db.query("DELETE FROM notifications WHERE created_at > now() - interval '1 day'");
});

test("une demande d'envoi refusée se voit, puisque l'app ne regarde pas toujours la réponse", async () => {
  await clearAlerts();
  await send('app1', { userId: 'x', event: 'order.refunded' });
  await send('app1', { userId: 'x', event: 'order.refunded' });
  await send('app2', { userId: 'x', email: 'pas une adresse' });
  await eventually(async () => (await openAlerts()).length === 2, 'les deux alertes');
  const [unknown, refused] = await openAlerts();
  assert.deepEqual(
    [unknown.app, unknown.key, unknown.level, unknown.title],
    ['app1', 'unknown-event', 'error', "Aucun message n'est écrit pour l'événement « order.refunded »"],
  );
  assert.deepEqual([refused.app, refused.key, refused.level], ['app2', 'refused:call', 'warn']);
  assert.match(refused.detail, /Réponse donnée à l'app : email must be an email\.$/);
  // Une clé inconnue ne désigne aucune app.
  await request('POST', '/notify', { key: 'faux', body: {} });
  assert.equal((await openAlerts()).length, 2);

  // Écrire le message règle le problème.
  const message = (title) => ({ email: { title, body: '<p>x</p>' } });
  await admin('PUT', '/apps/app1/messages/order.refunded', message('Remboursement {{num}}'));
  assert.deepEqual((await openAlerts()).map((a) => a.app), ['app2']);

  // Accepté cette fois, mais avec un blanc à la place du numéro.
  const refund = (data) => send('app1', { userId: 'x', email: 'x@exemple.fr', event: 'order.refunded', data });
  await refund({ num: 42 });
  assert.equal((await openAlerts()).length, 1);
  await refund({ numero: 42 });
  const blanks = (await openAlerts()).find((a) => a.key === 'blanks');
  assert.match(blanks.detail, /^« order\.refunded » utilise « num », que l'app ne donne pas dans data\./);
  await admin('PUT', '/apps/app1/messages/order.refunded', message('Remboursement'));
  assert.deepEqual((await openAlerts()).map((a) => a.app), ['app2']);
  await admin('DELETE', '/apps/app1/messages/order.refunded');

  // L'autre se ferme faute de nouvelles, sans qu'on sache si l'app est corrigée.
  await db.query("UPDATE alerts SET last_at = now() - interval '25 hours'");
  await services.watcher.check();
  assert.deepEqual(await openAlerts(), []);
  const { rows } = (await admin('GET', '/alerts?state=resolved')).body;
  assert.deepEqual(
    rows.map((a) => [a.key, a.forgotten]).sort(),
    [['blanks', false], ['refused:call', true], ['unknown-event', false]],
  );
});

test('une app qui se tait à une heure où elle parle toujours se remarque', async () => {
  await clearAlerts();
  const weeks = (n) => ({ minutes: n * 7 * 24 * 60 + 60 });
  await db.query("DELETE FROM notifications WHERE app_id = 'app2'");
  await past('app2', 'sent', 30, weeks(1));
  await past('app2', 'sent', 30, weeks(2));
  await past('app2', 'sent', 19, weeks(3));
  await services.watcher.check();
  assert.deepEqual(await problems(), [], 'trop peu la troisième semaine pour en faire une habitude');
  await past('app2', 'sent', 1, weeks(3));
  await services.watcher.check();
  assert.deepEqual(await problems(), [['app2', 'silence', 'warn']]);
  assert.match((await openAlerts())[0].detail, /^Rien depuis 7 jours, alors qu'elle en demande chaque semaine/);

  // La nuit, elle se tait toujours : ce n'est pas pour autant réglé.
  await db.query("DELETE FROM notifications WHERE app_id = 'app2' AND created_at < now() - interval '20 days'");
  await db.query("UPDATE alerts SET last_at = now() - interval '10 hours'");
  await services.watcher.check();
  assert.equal((await problems()).length, 1);
  await send('app2', { userId: 'reveil', email: 'reveil@exemple.fr' });
  await services.watcher.check();
  assert.deepEqual(await problems(), []);
  await settled('reveil');
  await db.query("DELETE FROM notifications WHERE app_id = 'app2'");
});

test("une alerte sans nouvelles se ferme sans déranger, les plus graves attendent une semaine", async () => {
  await clearAlerts();
  await removeRules();
  await addRule({ name: 'Tout', users: ['moi@exemple.fr'], byEmail: true });
  await report('app1', { level: 'warn', title: 'Petit souci' });
  await report('app1', { level: 'error', title: 'Gros souci' });
  const count = () => alertMails('moi@exemple.fr').length;
  const start = count();
  await eventually(() => count() > start, 'les emails');
  await settle();
  const sent = count();
  const age = (days) => db.query('UPDATE alerts SET last_at = now() - make_interval(days => $1)', [days]);
  await age(2);
  await services.watcher.check();
  assert.deepEqual((await openAlerts()).map((a) => a.title), ['Gros souci']);
  await age(8);
  await services.watcher.check();
  assert.deepEqual(await openAlerts(), []);
  await settle();
  assert.equal(count(), sent);
});

test("un signe de vie part chaque minute, sauf quand le service est en panne", async () => {
  process.env.HEARTBEAT_URL = worldUrl('/battement');
  await clearAlerts();
  await services.watcher.check();
  assert.equal(callsTo('/battement').length, 1);
  await db.query("UPDATE notifications SET sent_at = sent_at - interval '1 hour'");
  await past('app1', 'queued', 1, { minutes: 6 });
  await services.watcher.check();
  assert.equal(callsTo('/battement').length, 1);
  await db.query("DELETE FROM notifications WHERE status = 'queued'");
  await clearAlerts();

  // Une recherche en erreur n'arrête pas les autres, mais ne passe pas pour une bonne santé.
  const { rejections } = services.watcher;
  services.watcher.rejections = async () => {
    throw new Error('trop long');
  };
  await db.query("DELETE FROM notifications WHERE created_at > now() - interval '1 day'");
  await past('app1', 'failed', 5, { error: 'x' });
  await services.watcher.check();
  services.watcher.rejections = rejections;
  assert.deepEqual(await problems(), [['app1', 'failures:email', 'critical']]);
  assert.equal(callsTo('/battement').length, 1);
  delete process.env.HEARTBEAT_URL;
  await db.query("DELETE FROM notifications WHERE created_at > now() - interval '1 day'");
  await clearAlerts();
});

// --- Garder la main sur les envois ------------------------------------------------------

/** Envoie un email seul, sans push. */
const sendMail = (appId, userId, more = {}) =>
  send(appId, { userId, email: `${userId}@exemple.fr`, event: 'mail', ...more });
/** Met les files en pause le temps de préparer un test, puis les relance. */
async function whileStopped(work) {
  const { getQueueToken } = await import('@nestjs/bullmq');
  const queues = ['email', 'push'].map((name) => app.get(getQueueToken(name)));
  await Promise.all(queues.map((q) => q.pause()));
  try {
    return await work(...queues);
  } finally {
    await Promise.all(queues.map((q) => q.resume()));
  }
}
const stateOf = async (userId) =>
  (await db.query('SELECT * FROM notifications WHERE user_id = $1 ORDER BY channel', [userId])).rows;

test("un envoi en masse ne retarde pas les autres apps", async () => {
  await clearAlerts();
  await removeRules();
  for (const id of ['app1', 'app2']) {
    await admin('PUT', `/apps/${id}/messages/mail`, { email: { title: 'Bonjour', body: '<p>x</p>' } });
  }
  const start = mails.length;
  await whileStopped(async () => {
    for (let i = 0; i < 200; i++) await sendMail('app1', `masse${i}`);
    await sendMail('app2', 'pressee');
  });
  await settled('pressee');
  const position = mails.slice(start).findIndex((m) => m.to === 'pressee@exemple.fr');
  assert.ok(position >= 0 && position < 40, `servie en position ${position} sur 201`);
  await eventually(() => mails.length === start + 201, 'tous les envois');
});

test('une app suspendue garde ses messages, qui partent à la reprise', async () => {
  assert.equal((await admin('POST', '/apps/app1/pause')).status, 204);
  const { status, body } = await sendMail('app1', 'patiente');
  assert.deepEqual([status, body[0].status], [202, 'queued']);
  const { body: details } = await admin('GET', '/apps/app1');
  assert.deepEqual([details.pausedBy, details.waiting], ['moi@exemple.fr', 1]);
  assert.deepEqual(
    (await admin('GET', '/apps')).body.filter((a) => a.paused).map((a) => a.id),
    ['app1'],
  );
  await services.maintenance.requeue();
  await sleep(400);
  assert.deepEqual(mailsTo('patiente@exemple.fr'), []);
  // Les autres apps ne sont pas touchées.
  await sendMail('app2', 'voisine');
  assert.equal((await settled('voisine')).email.status, 'sent');

  assert.equal((await admin('POST', '/apps/app1/resume')).status, 204);
  assert.equal((await settled('patiente')).email.status, 'sent');
  assert.equal(mailsTo('patiente@exemple.fr').length, 1);
});

test("les messages d'une app suspendue peuvent être abandonnés, pas les autres", async () => {
  const early = await admin('POST', '/apps/app1/discard');
  assert.deepEqual(
    [early.status, early.body.message],
    [409, "Suspendez d'abord les envois de cette app."],
  );
  await admin('POST', '/apps/app1/pause');
  await sendMail('app1', 'oublie1');
  await sendMail('app1', 'oublie2');
  assert.deepEqual((await admin('POST', '/apps/app1/discard')).body, { count: 2 });
  await admin('POST', '/apps/app1/resume');
  await sleep(300);
  const [row] = await stateOf('oublie1');
  assert.deepEqual([row.status, row.error], ['canceled', 'Abandonné par moi@exemple.fr']);
  // Un essai déjà en cours ne le remet pas en file en échouant.
  await services.notify.mark(row.id, 'queued', 1, 'SendGrid 503');
  assert.equal((await stateOf('oublie1'))[0].status, 'canceled');
  const { body: log } = await admin('GET', '/notifications?app=app1&state=canceled&period=today');
  assert.deepEqual(log.rows.map((r) => r.userId).sort(), ['oublie1', 'oublie2']);
  assert.deepEqual(mailsTo('oublie1@exemple.fr'), []);
});

test("au-delà de sa limite, une app est suspendue sans rien perdre, et une alerte part", async () => {
  await clearAlerts();
  for (const limit of [0, 1.5, 'x']) {
    assert.equal((await admin('PUT', '/apps/app2/limit', { limit })).status, 400);
  }
  await db.query("UPDATE notifications SET created_at = created_at - interval '2 hours' WHERE app_id = 'app2'");
  await admin('PUT', '/apps/app2/limit', { limit: 3 });
  for (let i = 0; i < 3; i++) await sendMail('app2', `limite${i}`);
  assert.deepEqual(await problems(), []);
  const answers = [];
  for (let i = 3; i < 6; i++) answers.push((await sendMail('app2', `limite${i}`)).status);
  assert.deepEqual(answers, [202, 202, 202], "l'app n'y voit que du feu");
  assert.deepEqual(await problems(), [['app2', 'limit', 'critical']]);
  const { body } = await admin('GET', '/apps/app2');
  assert.ok(body.pausedAt);
  assert.equal(body.pausedBy, null);
  assert.equal(body.hourlyLimit, 3);

  await admin('POST', '/apps/app2/resume');
  assert.equal((await settled('limite5')).email.status, 'sent');
  assert.deepEqual(await problems(), []);
  // Le compte repart de zéro : sinon, l'app serait suspendue de nouveau aussitôt.
  for (let i = 6; i < 9; i++) await sendMail('app2', `limite${i}`);
  assert.equal((await admin('GET', '/apps/app2')).body.pausedAt, null);
  await sendMail('app2', 'limite9');
  assert.ok((await admin('GET', '/apps/app2')).body.pausedAt);
  await admin('PUT', '/apps/app2/limit', { limit: null });
  await admin('POST', '/apps/app2/resume');
  assert.equal((await settled('limite9')).email.status, 'sent');
});

test('une app suspendue qui s’emballe finit par être refusée', async () => {
  await admin('POST', '/apps/app1/pause');
  await past('app1', 'queued', 100_000);
  const refused = await sendMail('app1', 'de-trop');
  assert.equal(refused.status, 429);
  assert.match(refused.body.message, /suspendus, et trop de messages attendent déjà/);
  assert.equal((await admin('POST', '/apps/app1/discard')).body.count, 100_000);
  assert.equal((await sendMail('app1', 'de-nouveau')).status, 202);
  await db.query("DELETE FROM notifications WHERE error LIKE 'Abandonné%'");
  await admin('POST', '/apps/app1/resume');
});

test('les échecs se renvoient une fois la cause corrigée, un par un ou tous ensemble', async () => {
  await clearAlerts();
  for (const n of [1, 2, 3]) await sendMail('app1', `repare${n}`);
  await send('app1', { userId: 'repare4', email: 'repare4@exemple.fr' }); // order.shipped
  for (const n of [1, 2, 3, 4]) assert.equal((await settled(`repare${n}`)).email.status, 'failed');
  await db.query(
    "UPDATE notifications SET created_at = now() - interval '3 hours' WHERE user_id = 'repare1'",
  );
  const { body: log } = await admin('GET', '/notifications?app=app1&state=failed&period=7');
  const failed = log.rows.filter((r) => r.userId.startsWith('repare') && r.channel === 'email');
  assert.deepEqual(failed.map((r) => r.resendable), Array(4).fill(true));

  // Toujours refusé : il échoue de nouveau, au lieu d'être oublié par la file.
  const [first] = await stateOf('repare1');
  const resend = async (body) => (await admin('POST', '/apps/app1/resend', body)).body;
  assert.deepEqual(await resend({ id: first.id }), { count: 1 });
  assert.equal((await settled('repare1')).email.status, 'failed');
  assert.equal(mailsTo('repare1@exemple.fr').length, 2);

  repaired = true;
  assert.deepEqual(await resend({ id: first.id }), { count: 1 });
  assert.equal((await settled('repare1')).email.status, 'sent');
  const [sent] = await stateOf('repare1');
  assert.deepEqual([sent.attempts, sent.error], [1, null]);
  // Trois heures d'attente fausseraient le délai d'envoi affiché.
  const { body: stats } = await admin('GET', '/stats?app=app1&period=today');
  assert.ok(stats.totals.p95 < 60, `95 % en ${stats.totals.p95} s`);
  assert.deepEqual(await resend({ id: first.id }), { count: 0 }); // déjà parti

  // Un contenu effacé ou périmé ne repart pas.
  await db.query("UPDATE notifications SET body = '' WHERE user_id = 'repare2'");
  await db.query("UPDATE notifications SET expires_at = now() WHERE user_id = 'repare3'");
  await sendMail('app1', 'repare5'); // part du premier coup
  assert.deepEqual(await resend({ period: 'today', event: 'mail', search: 'repare3' }), { count: 0 });
  assert.deepEqual(await resend({ period: 'today', channel: 'email', search: 'repare4@exemple.fr' }), {
    count: 1,
  });
  assert.equal((await settled('repare4')).email.status, 'sent');
  assert.equal((await settled('repare2')).email.status, 'failed');

  // Une app ne peut pas relancer les messages d'une autre.
  await db.query("UPDATE notifications SET body = 'x', status = 'failed' WHERE user_id = 'repare2'");
  const [other] = await stateOf('repare2');
  assert.deepEqual((await admin('POST', '/apps/app2/resend', { id: other.id })).body, { count: 0 });
});

test('un message périmé ne part plus, et le push garde sa durée de vie', async () => {
  await whileStopped(async () => {
    await sendMail('app1', 'tardif', { ttl: 1 });
    await sleep(1_100);
  });
  const { email } = await settled('tardif');
  assert.deepEqual([email.status, email.error], ['canceled', 'Périmé avant de pouvoir partir']);
  assert.deepEqual(mailsTo('tardif@exemple.fr'), []);

  await addDevice('app1', 'rappel', 'ok-rappel');
  await send('app1', { userId: 'rappel', ttl: 600 });
  await settled('rappel');
  const [message] = pushes.findLast((p) => p.ids.includes('ok-rappel')).messages;
  assert.ok(message.android.ttl > 590_000 && message.android.ttl <= 600_000);
  assert.ok(Number(message.webpush.headers.TTL) <= 600);
  assert.ok(Number(message.apns.headers['apns-expiration']) * 1_000 > Date.now());
  assert.equal((await send('app1', { userId: 'x', ttl: 0 })).status, 400);
});

test("oublier un utilisateur efface tout ce qui mène à lui, sans fausser les statistiques", async () => {
  await addDevice('app1', 'partant', 'ok-partant');
  await addDevice('app2', 'partant', 'ok-partant2');
  await send('app1', { userId: 'partant', email: 'partant@exemple.fr', idempotencyKey: 'bienvenue:partant' });
  await settled('partant');
  const today = async () => (await admin('GET', '/stats?app=app1&period=today')).body.totals;
  const before = await today();

  const forget = () => request('DELETE', '/users', { key: keys.app1, body: { userId: 'partant' } });
  await whileStopped(async () => {
    await sendMail('app1', 'partant'); // encore en file au moment où il part
    assert.equal((await forget()).status, 204);
  });
  await sleep(500);
  assert.equal(mailsTo('partant@exemple.fr').length, 1);
  const { rows } = await db.query(
    "SELECT n.* FROM notifications n WHERE app_id = 'app1' AND to_jsonb(n)::text ILIKE '%partant%'",
  );
  assert.deepEqual(rows, []);
  const { rows: devices } = await db.query("SELECT app_id FROM device_tokens WHERE user_id = 'partant'");
  assert.deepEqual(devices, [{ app_id: 'app2' }], "l'autre app garde les siens");
  const after = await today();
  assert.deepEqual([after.email, after.push, after.users], [before.email, before.push, before.users]);
  assert.equal((await forget()).status, 204); // le refaire ne gêne pas
});

test('après une perte de Redis, tous les messages repartent, même par milliers', async () => {
  await whileStopped(async (queue) => {
    await past('app2', 'queued', 2_500, { minutes: 5 });
    assert.equal(await services.notify.known('email'), 0);
    await services.maintenance.requeue();
    assert.equal(await services.notify.known('email'), 2_500);
    const jobs = await queue.getJobs(['prioritized', 'waiting'], 0, 3_000);
    assert.ok(Math.max(...jobs.map((j) => j.opts.priority)) > 100, 'chacun à son rang');
    // Rien n'est perdu : un second passage n'a rien à faire.
    let calls = 0;
    const { enqueueWaiting } = services.notify;
    services.notify.enqueueWaiting = async () => calls++;
    await services.maintenance.requeue();
    services.notify.enqueueWaiting = enqueueWaiting;
    assert.equal(calls, 0);
    // Un seul perdu, pendant que d'autres viennent d'arriver.
    await queue.drain();
    await db.query("DELETE FROM notifications WHERE app_id = 'app2' AND status = 'queued'");
    await past('app2', 'queued', 1, { minutes: 5 });
    for (let i = 0; i < 5; i++) await sendMail('app2', `recent${i}`);
    assert.equal(await services.notify.known('email'), 5);
    await services.maintenance.requeue();
    assert.equal(await services.notify.known('email'), 6);
    await queue.drain();
    await db.query("DELETE FROM notifications WHERE app_id = 'app2' AND status = 'queued'");
  });
});

test("une suspension oubliée et un volume inhabituel se signalent", async () => {
  await clearAlerts();
  await db.query("DELETE FROM notifications WHERE created_at > now() - interval '1 day'");
  await admin('POST', '/apps/app1/pause');
  await sendMail('app1', 'qui-attend');
  await services.watcher.check();
  assert.deepEqual(await problems(), []);
  await db.query("UPDATE apps SET paused_at = now() - interval '3 hours' WHERE id = 'app1'");
  await services.watcher.check();
  assert.deepEqual(await problems(), [['app1', 'paused', 'warn']]);
  assert.match((await openAlerts())[0].detail, /^1 message attend\. La suspension dure depuis 3 heures\.$/);
  await admin('POST', '/apps/app1/resume');
  assert.deepEqual(await problems(), []);
  await settled('qui-attend');
  // Demandé il y a trois heures, mais libre de partir depuis un instant : pas un retard.
  await past('app1', 'queued', 1, { minutes: 180 });
  await services.watcher.check();
  assert.deepEqual(await problems(), []);
  await db.query("DELETE FROM notifications WHERE status = 'queued'");

  // Trois fois l'heure la plus chargée du mois, et pas avant.
  await db.query("DELETE FROM notifications WHERE app_id = 'app2'");
  await past('app2', 'sent', 200);
  await db.query(`UPDATE notifications SET created_at = date_trunc('hour', now()) - interval '71 hours'
    WHERE app_id = 'app2'`);
  await past('app2', 'sent', 550);
  await services.watcher.check();
  assert.deepEqual(await problems(), []);
  await past('app2', 'sent', 60);
  await services.watcher.check();
  assert.deepEqual(await problems(), [['app2', 'volume', 'warn']]);
  assert.match((await openAlerts())[0].detail, /^610 en une heure, contre 200 au plus/);
  await clearAlerts();

  // Le même message, trente fois de suite à la même personne.
  await db.query("DELETE FROM notifications WHERE app_id = 'app2'");
  await past('app2', 'sent', 40);
  await services.watcher.check();
  assert.deepEqual(await problems(), []);
  await db.query("UPDATE notifications SET user_id = 'harcelee' WHERE app_id = 'app2'");
  await services.watcher.check();
  assert.deepEqual(await problems(), [['app2', 'repeats', 'warn']]);
  const [repeats] = await openAlerts();
  assert.match(repeats.detail, /^« e » a été demandé 40 fois pour elle en une heure/);
  assert.doesNotMatch(JSON.stringify(repeats), /harcelee/);
  await db.query("DELETE FROM notifications WHERE app_id = 'app2'");
  await clearAlerts();
});

test('suspendre, limiter ou renvoyer demande de pouvoir modifier l’app', async () => {
  const reader = await joinAs('passive@exemple.fr', await role('Passive', [on('app1', 'read')]));
  assert.deepEqual(
    await statuses(
      reader('POST', '/apps/app1/pause'),
      reader('POST', '/apps/app1/resume'),
      reader('POST', '/apps/app1/discard'),
      reader('PUT', '/apps/app1/limit', { limit: 1 }),
      reader('POST', '/apps/app1/resend', {}),
    ),
    Array(5).fill(403),
  );
});

test('chaque action du dashboard laisse une trace', async () => {
  const { ACTIONS } = await import('../dist/admin/history.service.js');
  const { rows } = await db.query('SELECT DISTINCT action FROM history');
  const seen = rows.map((r) => r.action);
  assert.deepEqual(ACTIONS.filter((action) => !seen.includes(action)), []);
});
