import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import { fakeProvider } from '../provider.mjs';
import { admin, cli, PASSWORD, request } from '../service.mjs';
import {
  begin,
  code,
  finish,
  mine,
  options,
  provider,
  redirectUri,
  settings,
  signIn,
  sso,
  shared,
  trial,
  visit,
} from './setup.mjs';

test('une adresse que le fournisseur ne garantit pas est refusée', async () => {
  await admin('POST', '/users', { email: 'max@dvgroup.fr', roles: [shared.support] });
  const max = { sub: 'max', email: 'max@dvgroup.fr' };
  assert.deepEqual(code(await signIn({ ...max, email_verified: false })), [403, 'outside']);
  assert.deepEqual(code(await signIn({ ...max, email: undefined })), [403, 'outside']);
  assert.equal((await signIn({ ...max, email_verified: true })).status, 200);
});

test("l'entreprise peut imposer son compte : plus aucun mot de passe n'ouvre", async () => {
  const { body: invitation } = await admin('POST', '/users', { email: 'zoe@dvgroup.fr', roles: [shared.support] });
  assert.equal((await admin('PUT', '/sso/required', { required: true })).status, 204);
  try {
    assert.equal((await options()).passwords, false);
    const login = await request('POST', '/admin/login', { body: { email: 'moi@exemple.fr', password: 'x' } });
    assert.equal(login.status, 403);
    const accept = { token: invitation.token, password: PASSWORD };
    assert.equal((await request('POST', '/admin/invitation/accept', { body: accept })).status, 403);
    assert.equal((await signIn({ sub: 'zoe', email: 'zoe@dvgroup.fr' })).status, 200);
    assert.equal((await admin('GET', '/session')).status, 200, 'une session ouverte le reste');

    // Changer d'inscription : il faut être sûr de pouvoir revenir avec.
    assert.equal((await admin('PUT', '/sso', { ...settings, secret: 'secret' })).status, 204);
    assert.deepEqual(code(await trial({ sub: 'x', email: 'x@dvgroup.fr' })), [403, 'other']);
    assert.ok((await sso()).draft, 'toujours en attente');
    assert.deepEqual((await trial(mine)).body, { mine: true });
    assert.equal((await options()).passwords, false, 'toujours imposé');
  } finally {
    assert.match(cli('allow-passwords'), /marchent de nouveau/);
  }
  assert.equal((await options()).passwords, true);
});

test('renouveler le secret garde les comptes reliés, changer de fournisseur les relie de nouveau', async () => {
  const linked = async () =>
    (await admin('GET', '/users')).body.filter((u) => u.sso).map((u) => u.email).sort();
  const before = await linked();
  assert.ok(before.length > 2);
  provider.secret = 'nouveau';
  await admin('PUT', '/sso', { ...settings, secret: 'nouveau' });
  assert.equal((await trial(mine)).status, 200);
  assert.deepEqual(await linked(), before);

  // La date seule : rien à essayer.
  const { secret: _, ...same } = settings;
  assert.equal((await admin('PUT', '/sso', { ...same, expiresOn: '2099-01-31' })).status, 204);
  const { live, draft } = await sso();
  assert.deepEqual([live.expiresOn, draft], ['2099-01-31', null]);

  // Le même annuaire, vu par une autre inscription : d'autres identifiants.
  const other = await fakeProvider({ clientId: 'autre' });
  after(() => other.close());
  await admin('PUT', '/sso', { ...settings, issuer: other.url, clientId: 'autre' });
  assert.equal((await options()).sso, 'DVGroup');
  other.person = { sub: 'moi-2', email: 'moi@exemple.fr' };
  const { url, flow } = (await admin('POST', '/sso/trial/start', { redirectUri })).body;
  assert.ok(url.startsWith(other.url));
  // Une connexion ordinaire passe toujours par l'ancien.
  assert.ok((await begin()).url.startsWith(provider.url));
  const { body } = await admin('POST', '/sso/trial/finish', { callback: await visit(url), flow });
  assert.deepEqual(body, { mine: true });
  assert.deepEqual(await linked(), ['moi@exemple.fr']);
  const lost = (await admin('GET', '/users')).body.find((u) => u.email === 'lea@dvgroup.fr');
  assert.equal(lost.active, true, 'déjà venue');
  other.person = { sub: 'lea-9', email: 'lea@dvgroup.fr' };
  const back = await begin();
  assert.equal((await finish(await visit(back.url), back.flow)).status, 200);

  await admin('PUT', '/sso', settings).then(({ status }) => assert.equal(status, 400)); // ancien secret
  await admin('PUT', '/sso', { ...settings, secret: 'nouveau' });
  assert.equal((await admin('DELETE', '/sso/draft')).status, 204);
  assert.equal((await sso()).draft, null);
  await admin('PUT', '/sso', { ...settings, secret: 'nouveau' });
  assert.equal((await trial(mine)).status, 200);
  await signIn({ sub: 'zoe', email: 'zoe@dvgroup.fr' });
});
