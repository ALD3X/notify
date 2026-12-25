import { randomBytes } from 'node:crypto';
import { admin, keys, pushes, request, start } from '../service.mjs';

start(12);

/** Une app sans clé Firebase, avec un message push. */
export async function pushApp(id) {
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
export const saveKey = (app, file, extra) =>
  admin('PUT', `/apps/${app}/firebase`, {
    json: typeof file === 'string' ? file : JSON.stringify(file),
    ...extra,
  });
export const firebaseOf = async (app) => (await admin('GET', `/apps/${app}`)).body.firebase;
export const lastPush = (userId) =>
  pushes.filter((p) => p.ids.some((id) => id.endsWith(`-${userId}`))).at(-1);

export const setUp = (app, step, body) =>
  admin(step === 'test' ? 'POST' : 'PUT', `/apps/${app}/firebase/${step}`, body);
export const webPushConfig = (app) => request('GET', '/devices/config', { key: keys[app] });
export const webPushKey = Buffer.concat([Buffer.from([4]), randomBytes(64)]).toString('base64url');
