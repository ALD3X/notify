import { after } from 'node:test';
import { fakeProvider } from '../provider.mjs';
import { admin, request, start } from '../service.mjs';

export const provider = await fakeProvider();
start(13);
after(() => provider.close());

export const redirectUri = 'http://localhost:3101/login/sso/callback';
export const begin = async () => (await request('POST', '/admin/sso/start', { body: { redirectUri } })).body;
/** Où le fournisseur renvoie le navigateur. */
export const visit = async (url) => (await fetch(url, { redirect: 'manual' })).headers.get('location');
export const finish = (callback, flow) => request('POST', '/admin/sso/finish', { body: { callback, flow } });
/** Tout le parcours d'une personne, telle que le fournisseur la décrit. */
export async function signIn(person) {
  provider.person = person;
  const { url, flow } = await begin();
  return finish(await visit(url), flow);
}
export const lea = { sub: 'lea-1', email: 'Lea@dvgroup.fr' };
export const code = ({ status, body }) => [status, body.code];
/** Le rôle donné aux personnes de ces tests, créé en chemin. */
export const shared = {};

export const settings = { issuer: provider.url, clientId: 'notify', secret: 'secret', name: 'DVGroup' };
/** Un essai complet, par un administrateur, avec ce compte chez le fournisseur. */
export async function trial(person, call = admin) {
  provider.person = person;
  const started = await call('POST', '/sso/trial/start', { redirectUri });
  if (started.status !== 200) return started;
  const { url, flow } = started.body;
  return call('POST', '/sso/trial/finish', { callback: await visit(url), flow });
}
export const mine = { sub: 'moi', email: 'moi@exemple.fr' };
export const sso = async () => (await admin('GET', '/sso')).body;
export const options = async () => (await request('GET', '/admin/login')).body;

export const alert = async (state) =>
  (await admin('GET', `/alerts?state=${state}`)).body.rows.find((a) => a.key === 'sso');
