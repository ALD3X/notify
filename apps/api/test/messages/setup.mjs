import assert from 'node:assert/strict';
import { admin, db, keys, request, send, start } from '../service.mjs';

start(14);

export const mail = (userId, more = {}) =>
  send('app1', { userId, email: `${userId}@exemple.fr`, event: 'mail', ...more });
export const stateOf = async (userId) =>
  (await db.query('SELECT * FROM notifications WHERE user_id = $1', [userId])).rows[0];
export const write = (event, message) => admin('PUT', `/apps/app1/messages/${event}`, message);

// --- Horaires et envois programmés ------------------------------------------------------

export const EMAIL = { title: 'Bonjour', body: '<p>x</p>' };
export const always = () => admin('PUT', '/apps/app1/hours', { from: null, to: null });
/** Des horaires où il est trop tôt ou trop tard, quelle que soit l'heure du test. */
export async function closed() {
  const { rows } = await db.query(
    "SELECT extract(hour FROM now() AT TIME ZONE 'Europe/Paris') < 12 AS morning",
  );
  const hours = rows[0].morning ? { from: '20:00', to: '21:00' } : { from: '01:00', to: '02:00' };
  assert.equal((await admin('PUT', '/apps/app1/hours', hours)).status, 204);
  return hours;
}

// --- Habillage des emails ---------------------------------------------------------------

/** Une image PNG réduite à son en-tête, le seul que le service lit. */
export function png(width, height) {
  const file = Buffer.alloc(24);
  Buffer.from('89504e470d0a1a0a', 'hex').copy(file);
  file.writeUInt32BE(width, 16);
  file.writeUInt32BE(height, 20);
  return file.toString('base64');
}
export const STYLE = { color: '#AA272B', footer: 'DVGroup', siteUrl: 'https://boutique.fr/', replyTo: 'aide@boutique.fr' };
export const dress = (style) => admin('PUT', '/apps/app1/style', { ...STYLE, ...style });
export const TEXT = { title: 'Colis {{num}}', body: 'Bonjour **{{nom}}**', format: 'text', button: 'Suivre' };

// --- Préférences des personnes ----------------------------------------------------------

export const PROMO = { email: { title: 'Promo', body: 'Moins cher', format: 'text' }, push: { title: 'Promo', body: 'x' }, label: ' Promotions ' };
export const app1 = (method, path, body) => request(method, path, { key: keys.app1, body });
export const choose = (userId, channel, accepted, event = 'promo') =>
  app1('PUT', '/preferences', { userId, event, channel, accepted });

// --- Cloche -----------------------------------------------------------------------------

export const BELL = { title: 'Colis {{num}}', body: '<b>{{num}}</b> en route' };
export const inbox = async (userId, before) =>
  (await app1('GET', `/inbox?userId=${userId}${before ? `&before=${before}` : ''}`)).body;
export const ring = (userId, more = {}) =>
  send('app1', { userId, event: 'cloche', data: { num: 1 }, ...more });
