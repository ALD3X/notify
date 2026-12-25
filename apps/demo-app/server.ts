// Une fausse boutique, pour voir ce qu'une app envoie au service et ce qu'il répond.
// Node lance ce fichier tel quel, sans installation : node server.ts
import { readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { json } from 'node:stream/consumers';
import {
  type AlertInput,
  cancelNotification,
  getInbox,
  getPreferences,
  markRead,
  type NotifyInput,
  notify,
  raiseAlert,
  registerDevice,
  resolveAlert,
  unregisterDevice,
  webPushConfig,
} from '../../client/notify.ts';

const PORT = 3102;
const DASHBOARD_URL = process.env.DASHBOARD_URL ?? 'http://localhost:3101';
const userId = 'client-demo';
let phone = { fid: 'telephone-demo' }; // un faux téléphone, ou le navigateur s'il s'inscrit

let order = Date.now() % 1_000_000; // un numéro neuf à chaque lancement
let last: NotifyInput | undefined;
let reminder: string | undefined; // l'idempotencyKey du dernier rappel programmé

/** Le code qu'une vraie app écrirait, et l'appel qu'il déclenche. */
interface Call {
  code: string;
  run: () => Promise<unknown>;
}

const call = (input: NotifyInput): Call => ({
  code: `notify(${JSON.stringify(input, null, 2)})`,
  run: () => notify(input),
});

function send(input: NotifyInput): Call {
  last = input;
  return call(input);
}

/** Beaucoup de commandes au même instant, comme pendant une vente privée. */
const RUSH = 200;
async function rush(email?: string) {
  const buy = () =>
    notify({
      userId,
      email,
      event: 'order.paid',
      idempotencyKey: `order${++order}:paid`,
      data: { numero: order, prenom: 'Camille', montant: '49,90 €' },
    });
  for (let sent = 0; sent < RUSH; sent += 20) await Promise.all(Array.from({ length: 20 }, buy));
  return `${RUSH} emails acceptés`;
}

const trouble: AlertInput = {
  level: 'critical',
  key: 'paiement',
  title: 'Les paiements échouent',
  detail: 'La banque ne répond plus.',
};

interface Form {
  email?: string;
  /** La personne de l'équipe qui écrit au client. */
  from?: string;
  fid?: string;
}

/** Un élément par bouton de la page. Chaque envoi concerne une nouvelle commande. */
const actions: Record<string, (form: Form) => Call> = {
  paid: ({ email }) =>
    send({
      userId,
      email,
      event: 'order.paid',
      idempotencyKey: `order${++order}:paid`,
      data: { numero: order, prenom: 'Camille', montant: '49,90 €' },
    }),
  shipped: ({ email }) =>
    send({
      userId,
      email,
      event: 'order.shipped',
      idempotencyKey: `order${++order}:shipped`,
      data: { numero: order, prenom: 'Camille' },
    }),
  // La page donne l'adresse d'où écrire, pour en essayer plusieurs. Une vraie app la lit dans la
  // session de la personne connectée : sinon, chacun pourrait écrire au nom d'un autre.
  invoice: ({ email, from }) =>
    send({
      userId,
      email,
      from,
      event: 'invoice.sent',
      idempotencyKey: `order${++order}:invoice`,
      data: { numero: order, prenom: 'Camille' },
    }),
  cart: () =>
    send({
      userId,
      event: 'cart.reminder',
      idempotencyKey: `cart${++order}:reminder`,
      data: { articles: 3 },
    }),
  remind: () => {
    reminder = `cart${++order}:reminder`;
    return call({
      userId,
      event: 'cart.reminder',
      idempotencyKey: reminder,
      data: { articles: 3 },
      sendAt: new Date(Date.now() + 60_000),
    });
  },
  forget: () => {
    if (!reminder) throw new Error("Aucun rappel programmé pour l'instant.");
    const key = reminder;
    return {
      code: `cancelNotification('${key}')`,
      run: async () => ((await cancelNotification(key)) ? 'Rappel annulé' : 'Trop tard, il est parti'),
    };
  },
  rush: ({ email }) => ({
    code: 'for (const commande of commandes) {\n  notify({ event: \'order.paid\', … })\n}',
    run: () => rush(email),
  }),
  replay: () => {
    if (!last) throw new Error("Rien à rejouer pour l'instant : simulez d'abord un envoi.");
    return call(last);
  },
  login: () => ({
    code: `registerDevice('${userId}', ${JSON.stringify(phone)})`,
    run: () => registerDevice(userId, phone),
  }),
  logout: () => ({
    code: `unregisterDevice(${JSON.stringify(phone)})`,
    run: () => unregisterDevice(phone),
  }),
  preferences: () => ({
    code: `getPreferences('${userId}')`,
    run: async () => {
      const { url } = await getPreferences(userId);
      return url ?? "Le service n'a pas d'adresse publique : définissez PUBLIC_URL.";
    },
  }),
  /** Ce qu'il faut au navigateur pour s'inscrire chez Firebase. */
  config: () => ({ code: 'webPushConfig()', run: webPushConfig }),
  /** Le navigateur a reçu son identifiant de Firebase : il remplace le faux téléphone. */
  browser: ({ fid }) => {
    if (!fid) throw new Error("Firebase n'a pas donné d'identifiant à ce navigateur.");
    const previous = phone;
    phone = { fid };
    return {
      code: `registerDevice('${userId}', ${JSON.stringify(phone)})`,
      run: async () => {
        if (previous.fid !== fid) await unregisterDevice(previous);
        await registerDevice(userId, phone);
      },
    };
  },
  trouble: () => ({
    code: `raiseAlert(${JSON.stringify(trouble, null, 2)})`,
    run: () => raiseAlert(trouble),
  }),
  fixed: () => ({
    code: `resolveAlert('${trouble.key}')`,
    run: () => resolveAlert(trouble.key!),
  }),
  unknown: ({ email }) =>
    call({ userId, email, event: 'inconnu', idempotencyKey: `order${order}:inconnu` }),
  badKey: () => ({
    code: "fetch(`${NOTIFY_URL}/notify`, { headers: { 'X-Api-Key': 'mauvaise-cle' }, … })",
    run: async () => {
      const res = await fetch(`${process.env.NOTIFY_URL}/notify`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'X-Api-Key': 'mauvaise-cle' },
        body: '{}',
      });
      throw new Error(`notify ${res.status} : ${await res.text()}`);
    },
  }),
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
  if (req.method === 'GET' && req.url === '/firebase-messaging-sw.js') {
    return reply(200, 'text/javascript', file('./firebase-messaging-sw.js'));
  }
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
