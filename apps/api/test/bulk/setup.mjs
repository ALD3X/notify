import { after } from 'node:test';
import { fakeMicrosoft } from '../microsoft.mjs';
import { db, keys, request, send, services, settled, start } from '../service.mjs';

export const microsoft = await fakeMicrosoft();
Object.assign(process.env, { MICROSOFT_LOGIN_URL: microsoft.url, MICROSOFT_GRAPH_URL: microsoft.url });
start(6);
after(() => microsoft.close());

export const b64 = (text) => Buffer.from(text).toString('base64');
export const pdf = (size = 9) => ({ filename: 'devis-é 12.pdf', content: b64('%PDF-1.7 '.padEnd(size, 'x')) });
export const batch = (body, key = keys.app1) => request('POST', '/notify/batch', { key, body: { event: 'order.shipped', ...body } });

export const comment = (userId, texte, more = {}) =>
  send('app1', { userId, email: `${userId}@exemple.fr`, event: 'commentaire', data: { texte, projet: 'Site', num: texte }, ...more });
export const sends = async (userId, channel) =>
  (await db.query('SELECT * FROM notifications WHERE user_id = $1 AND channel = $2 ORDER BY created_at, id', [userId, channel])).rows;
/** Le délai est passé : le groupe part. */
export const release = async (userId) => {
  const { rows } = await db.query(
    "UPDATE notifications SET due_at = now() WHERE user_id = $1 AND status = 'queued' RETURNING id, channel, due_at AS \"dueAt\"",
    [userId],
  );
  await services.queues.relaunch(rows);
  await settled(userId);
};
