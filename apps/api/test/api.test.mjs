// Teste le service complet avec de vrais Postgres et Redis.
// Seuls SendGrid et Firebase sont simulés. La base est créée puis supprimée.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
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
  if (to.startsWith('coupure') && (first || to.includes('fixe'))) return req.socket.destroy();
  res.writeHead(202).end();
});
const mailsTo = (to) => mails.filter((m) => m.to === to);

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
    body: { event: 'order.shipped', idempotencyKey: randomUUID(), ...body },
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
  globalThis.fetch = (url, init) =>
    String(url).startsWith('https://firebase.googleapis.com/')
      ? management(url, init)
      : realFetch(url, init);

  const { createApp } = await import('../dist/create-app.js');
  const { MaintenanceService } = await import('../dist/maintenance.service.js');
  const { NotifyService } = await import('../dist/notify.service.js');
  app = await createApp();
  await app.listen(0, '127.0.0.1');
  base = await app.getUrl();
  services = { maintenance: app.get(MaintenanceService), notify: app.get(NotifyService) };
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
  assert.deepEqual((await request('GET', '/admin/session', { session })).body, {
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
  assert.deepEqual((await reader('GET', '/session')).body, {
    email: 'lecture@exemple.fr',
    admin: false,
    createApps: false,
    timezone: 'Europe/Paris',
  });
  const none = { write: false, delete: false };
  assert.deepEqual((await reader('GET', '/apps')).body, [{ id: 'app1', rights: none }]);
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

test('chaque action du dashboard laisse une trace', async () => {
  const { ACTIONS } = await import('../dist/admin/history.service.js');
  const { rows } = await db.query('SELECT DISTINCT action FROM history');
  const seen = rows.map((r) => r.action);
  assert.deepEqual(ACTIONS.filter((action) => !seen.includes(action)), []);
});
