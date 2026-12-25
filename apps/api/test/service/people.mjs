import assert from 'node:assert/strict';
import { cli, request } from './calls.mjs';

export let session;
export async function signIn() {
  const email = 'moi@exemple.fr';
  const password = cli('add-user', email);
  const { body } = await request('POST', '/admin/login', { body: { email, password } });
  session = body.token;
}
export const admin = (method, path, body) => request(method, `/admin${path}`, { session, body });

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
