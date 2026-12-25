// Démarre le service complet pour les tests du navigateur : l'API, le dashboard, et des doublures
// de SendGrid, de Microsoft 365 et du fournisseur d'identité. Rien ne sort de cette machine.
import { execFileSync, spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { cpSync } from 'node:fs';
import { createServer } from 'node:http';
import { text } from 'node:stream/consumers';
import { setTimeout as sleep } from 'node:timers/promises';
import { fileURLToPath } from 'node:url';
import pg from 'pg';
import { fakeMicrosoft } from '../apps/api/test/microsoft.mjs';
import { fakeProvider } from '../apps/api/test/provider.mjs';
import { API, DASHBOARD, type Mail, type State, STATE } from './settings.ts';

const at = (path: string) => fileURLToPath(new URL(`../${path}`, import.meta.url));
const portOf = (url: string) => new URL(url).port;

const { DATABASE_URL, REDIS_URL } = process.env;
if (!DATABASE_URL || !REDIS_URL) throw new Error('Il faut DATABASE_URL et REDIS_URL');
const database = new URL(DATABASE_URL);
const db = new pg.Client({ connectionString: database.href });
await db.connect();
await db.query('DROP DATABASE IF EXISTS e2e WITH (FORCE)');
await db.query('CREATE DATABASE e2e');
await db.end();
database.pathname = '/e2e';
const redis = new URL(REDIS_URL);
redis.pathname = '/9';

const provider = await fakeProvider();
provider.person = { sub: 'zoe', email: 'zoe@exemple.fr' };
const microsoft = await fakeMicrosoft();

// Rien d'autre ne vient de l'extérieur : un .env peut contenir de vraies clés.
const { PATH, SystemRoot } = process.env;
const api = {
  PATH,
  SystemRoot,
  PORT: portOf(API),
  DATABASE_URL: database.href,
  REDIS_URL: redis.href,
  ENCRYPTION_KEY: randomBytes(32).toString('base64'),
  PUBLIC_URL: DASHBOARD,
  DRY_RUN: 'false', // les emails partent vraiment, vers la doublure
  SENDGRID_API_KEY: 'test',
  SENDGRID_API_URL: STATE,
  MICROSOFT_LOGIN_URL: microsoft.url,
  MICROSOFT_GRAPH_URL: microsoft.url,
};
const run = (cwd: string, file: string, env: NodeJS.ProcessEnv) =>
  spawn(process.execPath, [file], { cwd: at(cwd), env, stdio: 'inherit' }).on('exit', (code) => {
    throw new Error(`${file} s'est arrêté (${code})`);
  });
const cli = (command: string[], env: NodeJS.ProcessEnv = api) =>
  execFileSync(process.execPath, ['dist/cli.js', ...command], { cwd: at('apps/api'), env })
    .toString()
    .trim();
async function ready(url: string) {
  while (!(await fetch(url).catch(() => null))?.ok) await sleep(200);
}

run('apps/api', 'dist/main.js', api);
await ready(`${API}/health/ready`);
cli(['demo'], { ...api, DRY_RUN: 'true' });

// Les fichiers que le Dockerfile ajoute de la même façon
const built = 'apps/web/.next/standalone/apps/web';
cpSync(at('apps/web/.next/static'), at(`${built}/.next/static`), { recursive: true });
cpSync(at('apps/web/public'), at(`${built}/public`), { recursive: true });
run(built, 'server.js', {
  PATH,
  SystemRoot,
  PORT: portOf(DASHBOARD),
  HOSTNAME: 'localhost',
  API_URL: API,
  NOTIFY_URL: API,
});
await ready(`${DASHBOARD}/login`);

// Imposée par défaut aux administrateurs : ces tests se connectent sans téléphone.
const settings = new pg.Client({ connectionString: database.href });
await settings.connect();
await settings.query("UPDATE settings SET two_factor = 'optional'");
await settings.end();

const email = 'admin@exemple.fr';
const password = cli(['add-user', email]).split('\n').at(-1)!;
const state: State = { email, password, mails: [], provider: provider.url };

// En dernier : Playwright commence quand cette adresse répond.
createServer(async (req, res) => {
  if (req.method === 'POST') {
    const { personalizations, from, subject, content } = JSON.parse(await text(req));
    const [plain, html] = content.map((part: { value: string }) => part.value);
    const to = personalizations[0].to[0].email;
    state.mails.push({ by: 'sendgrid', from: from.email, to, subject, text: plain, html });
    return res.writeHead(202).end();
  }
  const byMicrosoft = microsoft.mails.map((mail: Mail) => ({ ...mail, by: 'microsoft' }));
  const mails = [...state.mails, ...byMicrosoft];
  res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify({ ...state, mails }));
}).listen(portOf(STATE));
