import assert from 'node:assert/strict';
import { createDecipheriv, createECDH, hkdfSync, randomBytes } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { admin, keys, mailsTo, request, services, start, websites } from '../service.mjs';

start(11);

/** Un navigateur abonné aux push : ses clés, et de quoi lire ce qu'il reçoit. */
const browsers = new Map();
export function browser(path) {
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
websites['https://fcm.googleapis.com/'] = async function pushService(url, { headers, body, redirect }) {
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
};

export const report = (appId, body) => request('POST', '/alerts', { key: keys[appId], body });
export const alertMails = (to) =>
  mailsTo(to).filter((m) => m.categories[0] === 'alertes').map((m) => m.subject);
/** Laisse passer deux tours complets, pour vérifier que rien ne part. */
export const settle = async () => {
  for (let i = 0; i < 2; i++) {
    await sleep(100);
    await services.dispatcher.run();
  }
};
export const rule = (more) => ({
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
export async function addRule(more) {
  const { status, body } = await admin('POST', '/alerting/rules', rule(more));
  assert.equal(status, 201, JSON.stringify(body));
  return body.id;
}
