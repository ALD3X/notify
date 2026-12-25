import assert from 'node:assert/strict';
import { test } from 'node:test';
import { admin, db, joinAs, request, role, services } from '../service.mjs';
import {
  alert,
  code,
  mine,
  options,
  provider,
  redirectUri,
  settings,
  sso,
  trial,
} from './setup.mjs';

test('des réglages faux sont refusés au dépôt, et rien ne change', async () => {
  assert.deepEqual(await options(), { sso: null, passwords: true });
  assert.equal((await request('POST', '/admin/sso/start', { body: { redirectUri } })).status, 404);
  assert.equal((await admin('POST', '/sso/trial/start', { redirectUri })).status, 409);
  for (const [change, expected] of [
    [{ issuer: 'http://127.0.0.1:1' }, /injoignable, ou son adresse est fausse/],
    [{ issuer: 'http://sso.exemple.fr' }, /commence par https/],
    [{ issuer: 'https://login.microsoftonline.com/common/v2.0' }, /l'annuaire de votre entreprise/],
    [{ secret: 'faux' }, /refuse cet identifiant ou ce secret.*invalid_client/],
    [{ secret: undefined }, /Collez le secret/],
    [{ expiresOn: '2020-01-01' }, /déjà passée/],
  ]) {
    const { status, body } = await admin('PUT', '/sso', { ...settings, ...change });
    assert.equal(status, 400, JSON.stringify(change));
    assert.match(String(body.message), expected);
  }
  const { live, draft } = await sso();
  assert.deepEqual([live, draft], [null, null]);
});

test("personne ne voit la connexion avant qu'un essai réussisse", async () => {
  assert.equal((await admin('PUT', '/sso', settings)).status, 204);
  const { draft, live, ...rest } = await sso();
  assert.equal(live, null);
  assert.deepEqual([draft.issuer, draft.clientId, draft.name], [provider.url, 'notify', 'DVGroup']);
  assert.deepEqual(rest, { canSave: true, me: { linked: false, password: true }, withoutPassword: 0, groups: [] });
  assert.ok(!JSON.stringify(draft).includes('secret'));
  const { rows } = await db.query('SELECT secret FROM sso');
  assert.ok(!rows[0].secret.includes('secret'), 'chiffré');
  assert.equal((await options()).sso, null);

  assert.deepEqual(code(await trial({ ...mine, email_verified: false })), [403, 'outside']);
  provider.secret = 'nouveau';
  assert.deepEqual(code(await trial(mine)), [403, 'secret']);
  provider.secret = 'secret';
  assert.equal(await alert('open'), undefined, 'un essai raté ne dérange personne');
  assert.equal((await options()).sso, null);

  // Le compte d'une autre personne prouve que la connexion marche, sans rien lui ouvrir.
  assert.deepEqual((await trial({ sub: 'x', email: 'x@dvgroup.fr' })).body, { mine: false });
  assert.deepEqual(await options(), { sso: 'DVGroup', passwords: true });
  assert.equal((await admin('PUT', '/sso/required', { required: true })).status, 409);
  assert.deepEqual((await trial(mine)).body, { mine: true });
  assert.equal((await sso()).me.linked, true);
});

test('seul un administrateur touche à ces réglages', async () => {
  const reader = await joinAs('lecteur@exemple.fr', await role('Lecteur', [{ app: null, read: true, write: true, delete: true }]));
  for (const [method, path, body] of [
    ['GET', '/sso'],
    ['PUT', '/sso', settings],
    ['DELETE', '/sso'],
    ['POST', '/sso/trial/start', { redirectUri }],
    ['PUT', '/sso/required', { required: false }],
  ]) {
    assert.equal((await reader(method, path, body)).status, 403, `${method} ${path}`);
  }
  await admin('DELETE', '/users/lecteur@exemple.fr');
});

test('si le fournisseur ne répond plus, une alerte le dit et le mot de passe marche toujours', async () => {
  // Une autre valeur chiffrée fait relire les réglages, comme sur un serveur qui démarre.
  const { rows } = await db.query("SELECT secret, issuer FROM sso WHERE state = 'live'");
  const resealed = services.secrets.box.seal('secret', 'compte entreprise');
  await db.query("UPDATE sso SET issuer = 'http://127.0.0.1:1', secret = $1", [resealed]);
  assert.deepEqual(code(await request('POST', '/admin/sso/start', { body: { redirectUri } })), [503, 'down']);
  assert.match((await alert('open')).detail, /injoignable ou mal réglé.*« Connexion »/);
  assert.equal((await request('POST', '/admin/login', { body: { email: 'moi@exemple.fr', password: 'x' } })).status, 401);
  await db.query('UPDATE sso SET issuer = $1, secret = $2', [rows[0].issuer, rows[0].secret]);
});
