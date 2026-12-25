import assert from 'node:assert/strict';
import { generateKeyPairSync } from 'node:crypto';
import { test } from 'node:test';
import { admin, as, db, PASSWORD, request, role } from '../service.mjs';
import {
  alert,
  begin,
  code,
  finish,
  lea,
  provider,
  redirectUri,
  signIn,
  shared,
  visit,
} from './setup.mjs';

test('avoir un compte dans l’entreprise ne suffit pas, il faut avoir été invité', async () => {
  assert.deepEqual(code(await signIn(lea)), [403, 'unknown']);
  const { body: users } = await admin('GET', '/users');
  assert.deepEqual(users.map((u) => u.email), ['moi@exemple.fr']);
});

test('une personne invitée entre sans mot de passe, et son lien ne sert plus', async () => {
  shared.support = await role('Support', [{ app: 'app1', read: true, write: false, delete: false }]);
  const { body: invitation } = await admin('POST', '/users', { email: 'lea@dvgroup.fr', roles: [shared.support] });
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
  assert.match((await alert('open')).detail, /refuse le secret client.*invalid_client, clé expirée/);
  provider.secret = 'secret';
  assert.equal((await signIn(provider.person)).status, 200);
  assert.equal(await alert('open'), undefined);
  assert.equal((await alert('resolved')).resolvedBy, null);
});
