// La connexion au dashboard avec le compte de l'entreprise, chez un faux fournisseur.
import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { after, test } from 'node:test';
import { fakeProvider } from './provider.mjs';
import { admin, as, db, PASSWORD, request, role, start } from './service.mjs';

const provider = await fakeProvider();
Object.assign(process.env, {
  OIDC_ISSUER: provider.url,
  OIDC_CLIENT_ID: 'notify',
  OIDC_CLIENT_SECRET: 'secret',
  OIDC_NAME: 'DVGroup',
});
start(13);
after(() => provider.close());

const redirectUri = 'http://localhost:3101/login/sso/callback';
const begin = async () => (await request('POST', '/admin/sso/start', { body: { redirectUri } })).body;
/** Où le fournisseur renvoie le navigateur. */
const visit = async (url) => (await fetch(url, { redirect: 'manual' })).headers.get('location');
const finish = (callback, flow) => request('POST', '/admin/sso/finish', { body: { callback, flow } });
/** Tout le parcours d'une personne, telle que le fournisseur la décrit. */
async function signIn(person) {
  provider.person = person;
  const { url, flow } = await begin();
  return finish(await visit(url), flow);
}
const lea = { sub: 'lea-1', email: 'Lea@dvgroup.fr' };
const code = ({ status, body }) => [status, body.code];
let support;

const alert = async (state) =>
  (await admin('GET', `/alerts?state=${state}`)).body.rows.find((a) => a.key === 'sso');

test('si le fournisseur ne répond pas, le mot de passe marche toujours', async () => {
  process.env.OIDC_ISSUER = 'http://127.0.0.1:1';
  assert.deepEqual(code(await request('POST', '/admin/sso/start', { body: { redirectUri } })), [503, 'down']);
  assert.match((await alert('open')).detail, /OIDC_ISSUER est injoignable/);
  process.env.OIDC_ISSUER = provider.url;
  assert.deepEqual((await request('GET', '/admin/login')).body, { sso: 'DVGroup', passwords: true });
  assert.equal((await admin('GET', '/session')).status, 200);
});

test('avoir un compte dans l’entreprise ne suffit pas, il faut avoir été invité', async () => {
  assert.deepEqual(code(await signIn(lea)), [403, 'unknown']);
  const { body: users } = await admin('GET', '/users');
  assert.deepEqual(users.map((u) => u.email), ['moi@exemple.fr']);
});

test('une personne invitée entre sans mot de passe, et son lien ne sert plus', async () => {
  support = await role('Support', [{ app: 'app1', read: true, write: false, delete: false }]);
  const { body: invitation } = await admin('POST', '/users', { email: 'lea@dvgroup.fr', roles: [support] });
  const { status, body } = await signIn(lea);
  assert.deepEqual([status, body.maxAge], [200, 86_400]);
  const session = (await as(body.token)('GET', '/session')).body;
  assert.deepEqual(
    [session.email, session.admin, session.password, session.passwords, session.sso],
    ['lea@dvgroup.fr', false, false, true, 'DVGroup'],
  );
  assert.deepEqual((await as(body.token)('GET', '/apps')).body.map((a) => a.id), ['app1']);
  const { rows } = await db.query("SELECT expires_at - now() AS left FROM sessions WHERE email = 'lea@dvgroup.fr'");
  assert.ok(rows[0].left.hours <= 24 && !rows[0].left.days);

  const accept = { token: invitation.token, password: PASSWORD };
  assert.equal((await request('POST', '/admin/invitation/accept', { body: accept })).status, 404);
  const user = (await admin('GET', '/users')).body.find((u) => u.email === 'lea@dvgroup.fr');
  assert.deepEqual([user.active, user.sso, user.invitedUntil], [true, true, null]);
});

test("ensuite, c'est son identifiant qui compte, pas son adresse", async () => {
  // Mariée, elle a changé d'adresse dans l'entreprise. C'est toujours elle.
  assert.equal((await signIn({ ...lea, email: 'lea.martin@dvgroup.fr' })).status, 200);
  // Quelqu'un d'autre a repris l'ancienne.
  const other = { sub: 'lea-2', email: 'lea@dvgroup.fr' };
  assert.deepEqual(code(await signIn(other)), [403, 'taken']);
  // Un administrateur tranche.
  await admin('POST', '/users/lea@dvgroup.fr/reset');
  assert.equal((await signIn(other)).status, 200);
  assert.deepEqual(code(await signIn(lea)), [403, 'taken']);
});

test('un retour falsifié, rejoué ou venu d’un autre départ est refusé', async () => {
  provider.person = { ...lea, sub: 'lea-2' };
  const [one, two] = [await begin(), await begin()];
  assert.match(one.url, /code_challenge_method=S256/);
  const callback = await visit(one.url);
  assert.deepEqual(code(await finish(callback, two.flow)), [403, 'failed'], 'un autre navigateur');
  assert.deepEqual(code(await finish(`${callback}x`, one.flow)), [403, 'failed'], 'autre state');
  assert.equal((await finish(callback, one.flow)).status, 200);
  assert.deepEqual(code(await finish(callback, one.flow)), [403, 'failed'], 'une seconde fois');
  assert.deepEqual(code(await finish('x', two.flow)), [403, 'failed']);
  assert.deepEqual(
    code(await finish(`${redirectUri}?error=access_denied&state=${two.flow.state}`, two.flow)),
    [403, 'canceled'],
  );

  // Un jeton signé par un autre, périmé, ou destiné à une autre app
  const trusted = provider.signer;
  provider.signer = generateKeyPairSync('rsa', { modulusLength: 2048 }).privateKey;
  assert.deepEqual(code(await signIn(provider.person)), [403, 'failed']);
  provider.signer = trusted;
  for (const claims of [{ exp: 1 }, { aud: 'autre' }, { nonce: 'autre' }, { iss: 'https://pirate.fr' }]) {
    provider.claims = claims;
    assert.deepEqual(code(await signIn(provider.person)), [403, 'failed'], JSON.stringify(claims));
  }
  provider.claims = {};
});

test("une clé expirée chez le fournisseur ouvre une alerte, qu'une connexion réussie ferme", async () => {
  assert.equal(await alert('open'), undefined, 'celle du début est fermée');
  provider.person = { ...lea, sub: 'lea-2' };
  provider.secret = 'nouveau';
  assert.deepEqual(code(await signIn(provider.person)), [503, 'down']);
  assert.match((await alert('open')).detail, /refuse OIDC_CLIENT_SECRET.*invalid_client, clé expirée/);
  provider.secret = 'secret';
  assert.equal((await signIn(provider.person)).status, 200);
  assert.equal(await alert('open'), undefined);
  assert.equal((await alert('resolved')).resolvedBy, null);
});

test('une adresse que le fournisseur ne garantit pas est refusée', async () => {
  await admin('POST', '/users', { email: 'max@dvgroup.fr', roles: [support] });
  const max = { sub: 'max', email: 'max@dvgroup.fr' };
  assert.deepEqual(code(await signIn({ ...max, email_verified: false })), [403, 'outside']);
  assert.deepEqual(code(await signIn({ ...max, email: undefined })), [403, 'outside']);
  assert.equal((await signIn({ ...max, email_verified: true })).status, 200);
});

test("l'entreprise peut imposer son compte : plus aucun mot de passe n'ouvre", async () => {
  const { body: invitation } = await admin('POST', '/users', { email: 'zoe@dvgroup.fr', roles: [support] });
  process.env.OIDC_ONLY = 'true';
  try {
    assert.equal((await request('GET', '/admin/login')).body.passwords, false);
    const login = await request('POST', '/admin/login', { body: { email: 'moi@exemple.fr', password: 'x' } });
    assert.equal(login.status, 403);
    const accept = { token: invitation.token, password: PASSWORD };
    assert.equal((await request('POST', '/admin/invitation/accept', { body: accept })).status, 403);
    assert.equal((await signIn({ sub: 'zoe', email: 'zoe@dvgroup.fr' })).status, 200);
    assert.equal((await admin('GET', '/session')).status, 200, 'une session ouverte le reste');
  } finally {
    delete process.env.OIDC_ONLY;
  }
});

test("un accès retiré l'est aussi pour le compte de l'entreprise", async () => {
  const { body } = await signIn({ sub: 'zoe', email: 'zoe@dvgroup.fr' });
  await admin('DELETE', '/users/zoe@dvgroup.fr');
  assert.equal((await as(body.token)('GET', '/session')).status, 401);
  assert.deepEqual(code(await signIn({ sub: 'zoe', email: 'zoe@dvgroup.fr' })), [403, 'unknown']);
});
