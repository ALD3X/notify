// Une fausse boutique, pour voir ce qu'une app envoie au service et ce qu'il répond.
// Node lance ce fichier tel quel, sans installation : node server.ts
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { json } from 'node:stream/consumers';
import { getInbox, markRead } from '../../client/notify.ts';
import { actions } from './actions.ts';
import { type Form, userId } from './calls.ts';

const PORT = 3102;
const DASHBOARD_URL = process.env.DASHBOARD_URL ?? 'http://localhost:3101';
const ASSETS: Record<string, string> = {
  '/shop.css': 'text/css',
  '/shop.js': 'text/javascript',
  '/bell.js': 'text/javascript',
  '/element.js': 'text/javascript',
  '/browser-push.js': 'text/javascript',
  '/firebase-messaging-sw.js': 'text/javascript',
};

/** La cloche du client connecté. Comme dans une vraie app, la page ne dit pas qui il est. */
async function bell(method?: string) {
  if (method === 'POST') await markRead(userId);
  return getInbox(userId).catch(() => null);
}

/** Ce que la page affiche après un clic. */
async function perform(action: string, form: Form) {
  let code = '';
  try {
    const { code: shown, run } = actions[action](form);
    code = shown;
    return { code, result: (await run()) ?? 'OK' };
  } catch (e) {
    let error = (e as Error).message;
    if (error.startsWith('notify 401') && action !== 'badKey') {
      error += "\nLe service ne connaît pas la clé de cette boutique. Pour la créer :";
      error += '\ndocker compose exec api node dist/cli.js demo';
    }
    return { code, error };
  }
}

const file = (name: string) => readFileSync(new URL(name, import.meta.url), 'utf8');

/** Les pages où mènent les push et les emails de la boutique. */
function shopPage(path = '') {
  const [, numero] = path.match(/^\/commandes\/(\d+)$/) ?? [];
  const title = numero ? `Commande ${numero}` : path === '/panier' ? 'Votre panier' : undefined;
  return title && file('./page.html').replaceAll('%TITLE%', title);
}

createServer(async (req, res) => {
  const reply = (status: number, type: string, body: string) =>
    res.writeHead(status, { 'Content-Type': `${type}; charset=utf-8` }).end(body);

  if (req.method === 'GET' && req.url === '/') {
    const page = file('./index.html').replaceAll('%DASHBOARD_URL%', DASHBOARD_URL);
    return reply(200, 'text/html', page);
  }
  const type = req.method === 'GET' && ASSETS[req.url ?? ''];
  if (type) return reply(200, type, file(`.${req.url}`));
  if (req.url === '/inbox') {
    return reply(200, 'application/json', JSON.stringify(await bell(req.method)));
  }
  const page = req.method === 'GET' && shopPage(req.url);
  if (page) return reply(200, 'text/html', page);
  const action = req.url?.slice(1) ?? '';
  if (req.method !== 'POST' || !Object.hasOwn(actions, action)) {
    return reply(404, 'text/plain', 'Introuvable');
  }
  const { email, from, fid } = (await json(req)) as Form;
  const answer = await perform(action, { email: email || undefined, from: from || undefined, fid });
  reply(200, 'application/json', JSON.stringify(answer));
}).listen(PORT, () => console.log(`Boutique de démo : http://localhost:${PORT}`));
