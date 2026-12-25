// Le service complet, avec de vrais Postgres et Redis. Seuls SendGrid et Firebase sont simulés.
// Chaque fichier de tests a sa base, créée puis supprimée : ils tournent en même temps.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { generateKeyPairSync, randomBytes, randomUUID, sign } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { text } from 'node:stream/consumers';
import { after, before } from 'node:test';
import { setTimeout as sleep } from 'node:timers/promises';
import { getQueueToken } from '@nestjs/bullmq';
import { cert } from 'firebase-admin/app';
import { Messaging } from 'firebase-admin/messaging';
import { Redis } from 'ioredis';
import pg from 'pg';

export const adminDb = new pg.Pool({ connectionString: process.env.DATABASE_URL });
export const dbName = `test_${randomUUID().replaceAll('-', '')}`;
export const secrets = mkdtempSync(join(tmpdir(), 'notify-'));
export const mails = []; // requêtes reçues par le faux SendGrid
/**
 * repaired : SendGrid accepte enfin l'expéditeur, pour les adresses « repare ».
 * down : il est en panne, pour tout le monde.
 */
export const fakes = { repaired: false, down: false };
export const pushes = []; // appels à Firebase
export const checks = []; // envois à blanc, qui vérifient une clé déposée
export const registered = []; // apps enregistrées dans les projets Firebase
export let app, base, db, services;
// SendGrid garde la clé privée, le service reçoit la clé publique.
export const webhookKeys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });

/** Faux SendGrid. L'adresse du destinataire décide de la réponse. */
const sendgrid = createServer(async (req, res) => {
  const mail = JSON.parse(await text(req));
  const to = mail.personalizations[0].to[0].email;
  mails.push({ ...mail, to, url: req.url, authorization: req.headers.authorization });
  const first = mails.filter((m) => m.to === to).length === 1;
  if (fakes.down) return res.writeHead(503).end('en panne');
  const refuse = (message, field) =>
    res.writeHead(403).end(JSON.stringify({ errors: [{ message, field }] }));

  if (to.startsWith('panne') && first) return res.writeHead(503).end('indisponible');
  if (to.startsWith('bloque') && first) {
    return refuse('You are temporarily blocked from sending emails', null);
  }
  if (to.startsWith('refuse')) return refuse('Unverified sender', 'from');
  if (to.startsWith('repare') && !fakes.repaired) return refuse('Unverified sender', 'from');
  if (to.startsWith('coupure') && (first || to.includes('fixe'))) return req.socket.destroy();
  res.writeHead(202).end();
});
export const mailsTo = (to) => mails.filter((m) => m.to === to);

/** Faux Teams, faux Slack et autres outils. L'adresse décide de la réponse. */
const outside = []; // appels reçus : { path, body }
const world = createServer(async (req, res) => {
  const body = await text(req);
  outside.push({ path: req.url, body: body && JSON.parse(body) });
  res.writeHead(req.url.startsWith('/panne') ? 500 : 202).end('réponse du salon');
});
export const worldUrl = (path) => `http://127.0.0.1:${world.address().port}${path}`;
export const callsTo = (path) => outside.filter((call) => call.path === path).map((call) => call.body);

/** Attend qu'une condition soit vraie : les alertes partent un instant après leur cause. */
export async function eventually(check, what = 'la condition attendue') {
  for (let i = 0; i < 80; i++) {
    const result = await check();
    if (result) return result;
    await sleep(100);
  }
  throw new Error(`Toujours pas : ${what}`);
}

/** Lance une commande de la CLI et renvoie la dernière ligne affichée. */
export const cli = (...args) =>
  execFileSync(process.execPath, ['dist/cli.js', ...args], { encoding: 'utf8' })
    .trim()
    .split('\n')
    .at(-1);

export async function request(method, path, { key, session, body } = {}) {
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
export async function settled(userId) {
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
export function serviceAccount(project, name = 'test') {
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

export const saveKeyFile = (appId, project) =>
  writeFileSync(join(secrets, `${appId}.json`), JSON.stringify(serviceAccount(project)));

export let session;
export async function signIn() {
  const email = 'moi@exemple.fr';
  const password = cli('add-user', email);
  const { body } = await request('POST', '/admin/login', { body: { email, password } });
  session = body.token;
}
export const admin = (method, path, body) => request(method, `/admin${path}`, { session, body });

export const keys = {};
export const send = (appId, body) =>
  request('POST', '/notify', {
    key: keys[appId],
    body: {
      event: 'order.shipped',
      idempotencyKey: randomUUID(),
      data: { num: 42, prénom: 'Léa' },
      ...body,
    },
  });
export const addDevice = (appId, userId, fid) =>
  request('POST', '/devices', { key: keys[appId], body: { userId, fid } });

export const PASSWORD = 'un mot de passe assez long';
export const on = (app, ...rights) => ({
  app,
  read: rights.includes('read'),
  write: rights.includes('write'),
  delete: rights.includes('delete'),
});
/** Crée un rôle et renvoie son identifiant. */
export async function role(name, permissions, isAdmin = false) {
  const { status, body } = await admin('POST', '/roles', { name, admin: isAdmin, permissions });
  assert.equal(status, 201, JSON.stringify(body));
  return body.id;
}
/** Invite une personne, choisit son mot de passe, et renvoie de quoi appeler l'API en son nom. */
export async function joinAs(email, ...roles) {
  const { body: invitation } = await admin('POST', '/users', { email, roles });
  const { status, body } = await request('POST', '/admin/invitation/accept', {
    body: { token: invitation.token, password: PASSWORD },
  });
  assert.equal(status, 200, JSON.stringify(body));
  return as(body.token);
}
export const as = (token) => (method, path, body) =>
  request(method, `/admin${path}`, { session: token, body });
export const statuses = async (...calls) => (await Promise.all(calls)).map((r) => r.status);

/** Envoie des événements comme le fait SendGrid, signés avec sa clé privée. */
export async function webhook(events, { key = webhookKeys.privateKey, alter = (body) => body } = {}) {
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
export const emailOf = async (userId) =>
  (await db.query("SELECT * FROM notifications WHERE user_id = $1 AND channel = 'email'", [userId]))
    .rows[0];

export const openAlerts = async (call = admin) => (await call('GET', '/alerts')).body.rows;
export const clearAlerts = () => db.query('DELETE FROM alerts');
export const removeRules = async () => {
  for (const { id } of (await admin('GET', '/alerting')).body.rules) {
    assert.equal((await admin('DELETE', `/alerting/rules/${id}`)).status, 204);
  }
};

/** Des envois passés, écrits directement en base. */
export const past = (appId, status, count, { channel = 'email', minutes = 1, ...more } = {}) =>
  db.query(
    `INSERT INTO notifications (app_id, user_id, event, channel, idempotency_key, title, body, status,
       error, created_at, sent_at, delivered_at, rejected_at, complained_at)
     SELECT $1, 'u' || n, 'e', $2, gen_random_uuid(), '', '', $3, $4, at,
       CASE WHEN $3 = 'sent' THEN at END, CASE WHEN $6 = 'delivered' THEN at END,
       CASE WHEN $6 = 'rejected' THEN at END, CASE WHEN $7 THEN at END
     FROM (SELECT n, now() - make_interval(secs => $5 * 60 + n) AS at FROM generate_series(1, $8) n) t`,
    [appId, channel, status, more.error ?? null, minutes, more.fate ?? null, more.complained ?? false, count],
  );
export const problems = async () =>
  (await openAlerts()).map(({ app, key, level }) => [app, key, level]);
/** Attend cette alerte : elle s'enregistre juste après la réponse à l'app, pas avant. */
export const raised = (key) =>
  eventually(async () => (await openAlerts()).find((alert) => alert.key === key), `l'alerte ${key}`);

/** Des sites simulés par un test, par début d'adresse : (url, init) => Response. */
export const websites = {};

/** Ce que les tests appellent directement : son fichier et sa classe. */
const SERVICES = {
  maintenance: ['maintenance.service', 'MaintenanceService'],
  rekeying: ['rekey.service', 'RekeyService'],
  queues: ['notify/queue.service', 'QueueService'],
  requeues: ['notify/requeue.service', 'RequeueService'],
  statuses: ['notify/status.service', 'StatusService'],
  turns: ['microsoft/turns.service', 'MailboxTurns'],
  secrets: ['admin/sso/links.service', 'SsoLinks'],
  metrics: ['metrics.service', 'MetricsService'],
  dispatcher: ['alerts/dispatcher.service', 'AlertDispatcher'],
  delivery: ['alerts/delivery.service', 'AlertDelivery'],
  watcher: ['alerts/watcher.service', 'AlertWatcher'],
  mailChecks: ['alerts/watch/mail.service', 'MailChecks'],
  trackingChecks: ['alerts/watch/tracking.service', 'TrackingChecks'],
};

/** Démarre le service avant les tests du fichier. redisDb : une base Redis à lui, de 1 à 15. */
export function start(redisDb) {
  before(async () => {
    await adminDb.query(`CREATE DATABASE ${dbName}`);
    const dbUrl = new URL(process.env.DATABASE_URL);
    dbUrl.pathname = dbName;
    const redisUrl = new URL(process.env.REDIS_URL);
    redisUrl.pathname = `/${redisDb}`;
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
      PUBLIC_URL: 'https://notif.exemple.fr/',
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
      const fake = Object.keys(websites).find((origin) => String(url).startsWith(origin));
      return fake ? websites[fake](url, init) : realFetch(url, init);
    };

    const { createApp } = await import('../dist/create-app.js');
    app = await createApp();
    await app.listen(0, '127.0.0.1');
    base = await app.getUrl();
    services = {};
    for (const [name, [path, type]] of Object.entries(SERVICES)) {
      services[name] = app.get((await import(`../dist/${path}.js`))[type]);
    }
    for (const queue of ['email', 'push']) {
      // Le premier nouvel essai vient au bout de 5 s. Ici, d'une seconde.
      app.get(getQueueToken(queue)).defaultJobOptions.backoff.delay = 1_000;
    }
    services.delivery.gap = 0; // sinon, une minute entre deux messages à la même personne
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
      // Les tests tournent à n'importe quelle heure.
      await admin('PUT', `/apps/${id}/hours`, { from: null, to: null });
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
}
